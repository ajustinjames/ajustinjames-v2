// The planner grid: one column per hour of the home city's day, one row per
// city, and the scoring used to pick a meeting time.
import {
	addDays,
	type DateKey,
	dateKeyAt,
	HOUR,
	MINUTE,
	startOfDay,
	zonedParts,
	zonedTimeToInstant,
} from "./zones.ts";

export type Period = "working" | "morning" | "evening" | "night";
export type Status = "working" | "early" | "evening" | "asleep";

export const WORK_START = 9 * 60;
export const WORK_END = 17 * 60;
const MORNING_START = 7 * 60;
const EVENING_END = 22 * 60;

export const DURATIONS = [30, 60, 90, 120] as const;
export type Duration = (typeof DURATIONS)[number];

export function isDuration(value: number): value is Duration {
	return (DURATIONS as readonly number[]).includes(value);
}

/** The period for a local minute of the day (0–1439). */
export function periodAt(minuteOfDay: number): Period {
	if (minuteOfDay >= WORK_START && minuteOfDay < WORK_END) return "working";
	if (minuteOfDay >= MORNING_START && minuteOfDay < WORK_START)
		return "morning";
	if (minuteOfDay >= WORK_END && minuteOfDay < EVENING_END) return "evening";
	return "night";
}

export interface DayColumns {
	date: DateKey;
	/** First instant of the home day. */
	start: number;
	/** Hour columns in the home day: 24, or 23 / 25 on daylight-saving days. */
	count: number;
	step: number;
	end: number;
}

/** The hour columns for `date` on the home city's clock. */
export function dayColumns(date: DateKey, homeZone: string): DayColumns {
	const start = startOfDay(date, homeZone);
	const end = startOfDay(addDays(date, 1), homeZone);
	// Use half-hour slots on days with a fractional-hour transition.
	const step = (end - start) % HOUR === 0 ? HOUR : 30 * MINUTE;
	return {
		date,
		start,
		end,
		step,
		count: Math.max(1, Math.ceil((end - start) / step)),
	};
}

export function columnStart(day: DayColumns, column: number): number {
	return day.start + column * day.step;
}

/**
 * The column whose start is closest to `hour:minute` on the home clock, so a
 * chosen time keeps its wall-clock reading when the date changes.
 */
export function columnForTime(
	day: DayColumns,
	zone: string,
	hour: number,
	minute: number,
): number {
	const instant = zonedTimeToInstant(day.date, hour, minute, zone);
	return Math.max(
		0,
		Math.min(day.count - 1, Math.round((instant - day.start) / day.step)),
	);
}

export interface Cell {
	instant: number;
	hour: number;
	minute: number;
	weekday: number;
	date: DateKey;
	/** Colored by the local time in the middle of the hour. */
	period: Period;
	/** The local date changes in this cell, so it shows the day name. */
	newDay: boolean;
}

export function cellAt(instant: number, zone: string, span = HOUR): Cell {
	const p = zonedParts(instant, zone);
	const mid = zonedParts(instant + span / 2, zone);
	return {
		instant,
		hour: p.hour,
		minute: p.minute,
		weekday: p.weekday,
		date: dateKeyAt(instant, zone),
		period: periodAt(mid.hour * 60 + mid.minute),
		newDay: p.hour === 0,
	};
}

export function rowCells(day: DayColumns, zone: string): Cell[] {
	return Array.from({ length: day.count }, (_, column) =>
		cellAt(columnStart(day, column), zone, day.step),
	);
}

/** How many of `zones` are in working hours in each column. */
export function overlapCounts(day: DayColumns, zones: string[]): number[] {
	const rows = zones.map((zone) => rowCells(day, zone));
	return Array.from(
		{ length: day.count },
		(_, column) =>
			rows.filter((row) => row[column].period === "working").length,
	);
}

/** Columns with the highest count, or none when nobody is working all day. */
export function bestColumns(counts: number[]): number[] {
	const max = Math.max(0, ...counts);
	if (max === 0) return [];
	return counts.flatMap((count, column) => (count === max ? [column] : []));
}

/** Status of one city for a meeting that starts at `instant`. */
export function meetingStatus(
	instant: number,
	duration: number,
	zone: string,
): Status {
	const p = zonedParts(instant, zone);
	const start = p.hour * 60 + p.minute;
	if (start >= WORK_START && start + duration <= WORK_END) return "working";
	switch (periodAt(start)) {
		case "morning":
			return "early";
		case "working":
		case "evening":
			return "evening";
		default:
			return "asleep";
	}
}

export interface Score {
	working: number;
	asleep: number;
	total: number;
}

export function scoreMeeting(
	instant: number,
	duration: number,
	zones: string[],
): Score {
	const statuses = zones.map((zone) => meetingStatus(instant, duration, zone));
	return {
		working: statuses.filter((status) => status === "working").length,
		asleep: statuses.filter((status) => status === "asleep").length,
		total: zones.length,
	};
}

/** The last column a meeting of `duration` can start in and still end that day. */
export function lastStartColumn(day: DayColumns, duration: number): number {
	return Math.max(
		0,
		Math.floor((day.end - day.start - duration * MINUTE) / day.step),
	);
}

export function clampStart(
	day: DayColumns,
	column: number,
	duration: number,
): number {
	return Math.min(
		Math.max(0, Math.round(column)),
		lastStartColumn(day, duration),
	);
}

function betterScore(a: Score, b: Score): boolean {
	return (
		a.working > b.working || (a.working === b.working && a.asleep < b.asleep)
	);
}

/**
 * The best start column for the day: most cities working, then fewest asleep,
 * then closest to `near`.
 */
export function bestStart(
	day: DayColumns,
	duration: number,
	zones: string[],
	near = 0,
): { column: number; score: Score } {
	let best = {
		column: clampStart(day, near, duration),
		score: scoreMeeting(
			columnStart(day, clampStart(day, near, duration)),
			duration,
			zones,
		),
	};
	for (let column = 0; column <= lastStartColumn(day, duration); column++) {
		const score = scoreMeeting(columnStart(day, column), duration, zones);
		const closer = Math.abs(column - near) < Math.abs(best.column - near);
		if (
			betterScore(score, best.score) ||
			(!betterScore(best.score, score) && closer)
		) {
			best = { column, score };
		}
	}
	return best;
}

/**
 * A suggestion when another start on the same day puts more people in working
 * hours (or fewer asleep) than `column`.
 */
export function betterFit(
	day: DayColumns,
	column: number,
	duration: number,
	zones: string[],
): { column: number; score: Score } | null {
	const current = scoreMeeting(columnStart(day, column), duration, zones);
	const best = bestStart(day, duration, zones, column);
	return betterScore(best.score, current) ? best : null;
}
