// Text for times, dates and ranges. English only, matching the rest of the site.
import type { Cell, Status } from "./grid.ts";
import {
	type DateKey,
	dateKeyAt,
	parseDateKey,
	weekdayName,
	zonedParts,
} from "./zones.ts";

export type Clock = "12h" | "24h";

const pad = (value: number) => String(value).padStart(2, "0");

/** "9:05 AM" or "09:05". */
export function formatTime(
	instant: number,
	zone: string,
	clock: Clock,
): string {
	const { hour, minute } = zonedParts(instant, zone);
	return formatClock(hour, minute, clock);
}

export function formatClock(
	hour: number,
	minute: number,
	clock: Clock,
): string {
	if (clock === "24h") return `${pad(hour)}:${pad(minute)}`;
	const h12 = hour % 12 || 12;
	return `${h12}:${pad(minute)} ${hour < 12 ? "AM" : "PM"}`;
}

/** Two short lines for a grid cell: the hour and either am/pm or the minutes. */
export function cellLabel(
	cell: Pick<Cell, "hour" | "minute" | "weekday" | "newDay">,
	clock: Clock,
): { main: string; sub: string } {
	const { hour, minute } = cell;
	let time: { main: string; sub: string };
	if (clock === "24h") {
		time = { main: pad(hour), sub: `:${pad(minute)}` };
	} else {
		const h12 = hour % 12 || 12;
		time = {
			main: minute ? `${h12}:${pad(minute)}` : String(h12),
			sub: hour < 12 ? "am" : "pm",
		};
	}
	if (cell.newDay) {
		return {
			main: weekdayName(cell.weekday),
			// Midnight is always am, so a half-hour cell drops it to stay narrow.
			sub:
				clock === "24h"
					? `${pad(hour)}:${pad(minute)}`
					: minute
						? time.main
						: `${time.main}${time.sub}`,
		};
	}
	return time;
}

const MONTHS = [
	"Jan",
	"Feb",
	"Mar",
	"Apr",
	"May",
	"Jun",
	"Jul",
	"Aug",
	"Sep",
	"Oct",
	"Nov",
	"Dec",
];
const LONG_WEEKDAYS = [
	"Sunday",
	"Monday",
	"Tuesday",
	"Wednesday",
	"Thursday",
	"Friday",
	"Saturday",
];

function weekdayOf(key: DateKey): number {
	const { year, month, day } = parseDateKey(key);
	return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

/** "Tue, Mar 10, 2026". */
export function formatDate(key: DateKey): string {
	const { year, month, day } = parseDateKey(key);
	return `${weekdayName(weekdayOf(key))}, ${MONTHS[month - 1]} ${day}, ${year}`;
}

/** "Tuesday, Mar 10". */
export function formatLongDate(key: DateKey): string {
	const { month, day } = parseDateKey(key);
	return `${LONG_WEEKDAYS[weekdayOf(key)]}, ${MONTHS[month - 1]} ${day}`;
}

/** "30m", "1h", "90m", "2h". */
export function formatDuration(minutes: number): string {
	return minutes % 60 === 0 ? `${minutes / 60}h` : `${minutes}m`;
}

export interface LocalRange {
	text: string;
	/** Short weekday when the range starts on a different date than `homeDate`. */
	day: string | null;
}

export function localRange(
	start: number,
	duration: number,
	zone: string,
	clock: Clock,
	homeDate: DateKey,
): LocalRange {
	const end = start + duration * 60_000;
	const text = `${formatTime(start, zone, clock)} – ${formatTime(end, zone, clock)}`;
	const date = dateKeyAt(start, zone);
	return {
		text,
		day:
			date === homeDate ? null : weekdayName(zonedParts(start, zone).weekday),
	};
}

export const STATUS_LABELS: Record<Status, string> = {
	working: "Working",
	early: "Early",
	evening: "Evening",
	asleep: "Asleep",
};

/** "3 of 6 in working hours". */
export function formatScore(working: number, total: number): string {
	return `${working} of ${total} in working hours`;
}
