// Time zone math built on Intl.DateTimeFormat with IANA zone names. Offsets are
// always looked up for a given instant, so daylight saving time follows the
// chosen date instead of a fixed offset.

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;

export interface ZonedParts {
	year: number;
	month: number;
	day: number;
	hour: number;
	minute: number;
	second: number;
	/** 0 = Sunday … 6 = Saturday. */
	weekday: number;
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const partsFormatters = new Map<string, Intl.DateTimeFormat>();

function partsFormatter(zone: string): Intl.DateTimeFormat {
	let formatter = partsFormatters.get(zone);
	if (!formatter) {
		formatter = new Intl.DateTimeFormat("en-US", {
			timeZone: zone,
			hourCycle: "h23",
			year: "numeric",
			month: "numeric",
			day: "numeric",
			hour: "numeric",
			minute: "numeric",
			second: "numeric",
			weekday: "short",
		});
		partsFormatters.set(zone, formatter);
	}
	return formatter;
}

/** True when the runtime knows `zone` as an IANA time zone name. */
export function isValidZone(zone: string): boolean {
	if (!zone) return false;
	try {
		partsFormatter(zone);
		return true;
	} catch {
		return false;
	}
}

/** The wall-clock fields in `zone` at `instant` (ms since the epoch). */
export function zonedParts(instant: number, zone: string): ZonedParts {
	const values: Record<string, string> = {};
	for (const part of partsFormatter(zone).formatToParts(new Date(instant))) {
		values[part.type] = part.value;
	}
	return {
		year: Number(values.year),
		month: Number(values.month),
		day: Number(values.day),
		// Some engines print midnight as 24 even with h23.
		hour: Number(values.hour) % 24,
		minute: Number(values.minute),
		second: Number(values.second),
		weekday: WEEKDAYS.indexOf(values.weekday),
	};
}

/** Minutes ahead of UTC in `zone` at `instant`, e.g. 345 for Nepal. */
export function offsetMinutes(instant: number, zone: string): number {
	const p = zonedParts(instant, zone);
	const asUtc = Date.UTC(
		p.year,
		p.month - 1,
		p.day,
		p.hour,
		p.minute,
		p.second,
	);
	const wholeSeconds = Math.floor(instant / 1000) * 1000;
	return Math.round((asUtc - wholeSeconds) / MINUTE);
}

/** "UTC+5:45", "UTC−3", "UTC". Uses a real minus sign. */
export function formatOffset(minutes: number): string {
	if (minutes === 0) return "UTC";
	const sign = minutes > 0 ? "+" : "−";
	const abs = Math.abs(minutes);
	const hours = Math.floor(abs / 60);
	const mins = abs % 60;
	return `UTC${sign}${hours}${mins ? `:${String(mins).padStart(2, "0")}` : ""}`;
}

/** A calendar date as "YYYY-MM-DD". */
export type DateKey = string;

const DATE_KEY = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isDateKey(value: string): value is DateKey {
	const match = DATE_KEY.exec(value);
	if (!match) return false;
	const [, y, m, d] = match.map(Number);
	const date = new Date(Date.UTC(y, m - 1, d));
	return (
		date.getUTCFullYear() === y &&
		date.getUTCMonth() === m - 1 &&
		date.getUTCDate() === d
	);
}

export function toDateKey(year: number, month: number, day: number): DateKey {
	return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function parseDateKey(key: DateKey): {
	year: number;
	month: number;
	day: number;
} {
	const [year, month, day] = key.split("-").map(Number);
	return { year, month, day };
}

export function addDays(key: DateKey, days: number): DateKey {
	const { year, month, day } = parseDateKey(key);
	const date = new Date(Date.UTC(year, month - 1, day + days));
	return toDateKey(
		date.getUTCFullYear(),
		date.getUTCMonth() + 1,
		date.getUTCDate(),
	);
}

/** The date in `zone` at `instant`. */
export function dateKeyAt(instant: number, zone: string): DateKey {
	const p = zonedParts(instant, zone);
	return toDateKey(p.year, p.month, p.day);
}

/**
 * The instant at which the wall clock in `zone` reads the given time. A time
 * skipped by a daylight-saving jump resolves to the instant just after the jump
 * would have put it; a repeated time resolves to its first occurrence.
 */
export function zonedTimeToInstant(
	key: DateKey,
	hour: number,
	minute: number,
	zone: string,
): number {
	const { year, month, day } = parseDateKey(key);
	const guess = Date.UTC(year, month - 1, day, hour, minute);
	const first = offsetMinutes(guess - 12 * HOUR, zone);
	const second = offsetMinutes(guess + 12 * HOUR, zone);
	// Try the offset from before any transition first, so a repeated time picks
	// its first occurrence.
	for (const offset of [first, second]) {
		const instant = guess - offset * MINUTE;
		if (offsetMinutes(instant, zone) === offset) return instant;
	}
	// The wall time doesn't exist (a spring-forward gap): use the offset from
	// before the jump, which lands after it.
	return guess - first * MINUTE;
}

/** The first instant of `key` in `zone`, even when midnight is skipped. */
export function startOfDay(key: DateKey, zone: string): number {
	let instant = zonedTimeToInstant(key, 0, 0, zone);
	const local = dateKeyAt(instant, zone);
	if (local < key) {
		// Landed late on the day before: step forward to the day's first minute.
		const p = zonedParts(instant, zone);
		instant += (24 * 60 - (p.hour * 60 + p.minute)) * MINUTE - p.second * 1000;
	} else if (local > key || zonedParts(instant, zone).hour !== 0) {
		// Midnight doesn't exist that day; walk back to the start of the jump.
		while (dateKeyAt(instant - MINUTE, zone) === key) instant -= MINUTE;
	}
	return instant;
}

export function weekdayName(weekday: number): string {
	return WEEKDAYS[weekday] ?? "";
}
