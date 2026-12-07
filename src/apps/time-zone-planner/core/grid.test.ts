import { describe, expect, it } from "vitest";
import {
	bestColumns,
	bestStart,
	betterFit,
	cellAt,
	clampStart,
	columnForTime,
	columnStart,
	dayColumns,
	meetingStatus,
	overlapCounts,
	periodAt,
	rowCells,
	scoreMeeting,
} from "./grid.ts";

const utc = (iso: string) => Date.parse(iso);

describe("periodAt", () => {
	it.each([
		[0, "night"],
		[6 * 60 + 59, "night"],
		[7 * 60, "morning"],
		[8 * 60 + 59, "morning"],
		[9 * 60, "working"],
		[16 * 60 + 59, "working"],
		[17 * 60, "evening"],
		[21 * 60 + 59, "evening"],
		[22 * 60, "night"],
	])("minute %i is %s", (minute, period) => {
		expect(periodAt(minute)).toBe(period);
	});
});

describe("dayColumns", () => {
	it("has 24 columns on an ordinary day", () => {
		const day = dayColumns("2026-03-10", "America/New_York");
		expect(day.count).toBe(24);
		expect(day.start).toBe(utc("2026-03-10T04:00:00Z"));
	});

	it("has 23 columns when the home city springs forward", () => {
		expect(dayColumns("2026-03-08", "America/New_York").count).toBe(23);
	});

	it("has 25 columns when the home city falls back", () => {
		expect(dayColumns("2026-11-01", "America/New_York").count).toBe(25);
	});
});

describe("cells", () => {
	it("shows Kathmandu at :45 past when home is on the hour", () => {
		const day = dayColumns("2026-03-10", "Europe/London");
		const row = rowCells(day, "Asia/Kathmandu");
		expect(row[0]).toMatchObject({ hour: 5, minute: 45, date: "2026-03-10" });
		expect(row[3]).toMatchObject({ hour: 8, minute: 45 });
		// 8:45–9:45 is mostly in working hours.
		expect(row[3].period).toBe("working");
		expect(row[2].period).toBe("morning");
	});

	it("shows India at :30 past from New York", () => {
		const row = rowCells(
			dayColumns("2026-03-10", "America/New_York"),
			"Asia/Kolkata",
		);
		expect(row[0]).toMatchObject({ hour: 9, minute: 30 });
	});

	it("flags local midnight with the new day", () => {
		const row = rowCells(
			dayColumns("2026-03-10", "America/New_York"),
			"Asia/Tokyo",
		);
		const midnight = row.findIndex((cell) => cell.newDay);
		expect(row[midnight]).toMatchObject({
			hour: 0,
			weekday: 3,
			date: "2026-03-11",
		});
		expect(row.filter((cell) => cell.newDay)).toHaveLength(1);
	});

	it("follows a city's daylight-saving change mid-row", () => {
		// London springs forward at 01:00 UTC on March 29, 2026.
		const row = rowCells(dayColumns("2026-03-29", "UTC"), "Europe/London");
		expect(row.map((cell) => cell.hour).slice(0, 3)).toEqual([0, 2, 3]);
	});

	it("colors by the middle of the hour", () => {
		expect(cellAt(utc("2026-03-10T08:30:00Z"), "UTC").period).toBe("working");
		expect(cellAt(utc("2026-03-10T08:29:00Z"), "UTC").period).toBe("morning");
	});
});

describe("overlap", () => {
	const zones = ["America/New_York", "Europe/London", "Asia/Kolkata"];
	const day = dayColumns("2026-03-10", "America/New_York");

	it("counts cities in working hours per column", () => {
		const counts = overlapCounts(day, zones);
		expect(counts).toHaveLength(24);
		// 9:00 New York = 13:00 London = 19:30 India.
		expect(counts[9]).toBe(2);
		// 4:00 New York = 8:00 London = 13:30 India.
		expect(counts[4]).toBe(1);
	});

	it("finds the best columns", () => {
		expect(bestColumns([0, 2, 1, 2])).toEqual([1, 3]);
		expect(bestColumns([0, 0])).toEqual([]);
	});
});

describe("meetingStatus", () => {
	const at = (hhmm: string) => utc(`2026-03-10T${hhmm}:00Z`);
	it.each([
		["09:00", 60, "working"],
		["16:00", 60, "working"],
		["16:30", 60, "evening"],
		["08:30", 60, "early"],
		["07:00", 30, "early"],
		["18:00", 60, "evening"],
		["22:00", 60, "asleep"],
		["03:00", 120, "asleep"],
	] as const)("%s for %im is %s", (hhmm, duration, status) => {
		expect(meetingStatus(at(hhmm), duration, "UTC")).toBe(status);
	});

	it("uses the 45-minute offset", () => {
		// 03:15 UTC is 9:00 in Kathmandu.
		expect(meetingStatus(at("03:15"), 60, "Asia/Kathmandu")).toBe("working");
		expect(meetingStatus(at("03:00"), 60, "Asia/Kathmandu")).toBe("early");
	});
});

describe("scoring and best fit", () => {
	const zones = ["America/Los_Angeles", "America/New_York", "Europe/London"];
	const day = dayColumns("2026-03-10", "America/Los_Angeles");

	it("scores a meeting", () => {
		// 10:00 LA = 13:00 NY = 17:00 London (Britain hasn't changed clocks yet).
		const score = scoreMeeting(columnStart(day, 10), 60, zones);
		expect(score).toEqual({ working: 2, asleep: 0, total: 3 });
	});

	it("finds the start that fits the most people", () => {
		// 9:00 LA = 12:00 NY = 16:00 London: the only hour everyone is working.
		const best = bestStart(day, 60, zones, 12);
		expect(best.score.working).toBe(3);
		expect(best.column).toBe(9);
	});

	it("suggests a better fit, and none when the current time is best", () => {
		expect(betterFit(day, 12, 60, zones)?.column).toBe(9);
		expect(betterFit(day, 9, 60, zones)).toBeNull();
	});

	it("keeps long meetings inside the day", () => {
		expect(clampStart(day, 23, 120)).toBe(22);
		expect(clampStart(day, 23, 90)).toBe(22);
		expect(clampStart(day, 23, 30)).toBe(23);
		expect(clampStart(day, -2, 60)).toBe(0);
	});
});

describe("columnForTime", () => {
	const zone = "America/New_York";

	it("finds the hour on an ordinary day", () => {
		expect(columnForTime(dayColumns("2026-03-07", zone), zone, 9, 0)).toBe(9);
	});

	it("keeps the wall time across the spring-forward day", () => {
		// 2 AM is skipped on Mar 8, so 9 AM is column 8, not 9.
		const day = dayColumns("2026-03-08", zone);
		expect(columnForTime(day, zone, 9, 0)).toBe(8);
		expect(columnForTime(day, zone, 0, 0)).toBe(0);
	});

	it("keeps the wall time across the fall-back day", () => {
		// 1 AM repeats on Nov 1, so 9 AM is column 10.
		const day = dayColumns("2026-11-01", zone);
		expect(columnForTime(day, zone, 9, 0)).toBe(10);
		expect(columnForTime(day, zone, 1, 0)).toBe(1);
	});
});

describe("Lord Howe half-hour transitions", () => {
	const zone = "Australia/Lord_Howe";
	it.each([
		["2026-04-05", 49, 1, 30, "2026-04-04T14:30:00Z"],
		["2026-10-04", 47, 2, 0, "2026-10-03T15:30:00Z"],
	] as const)(
		"covers %s through the last half hour",
		(date, count, hour, minute, expected) => {
			const day = dayColumns(date, zone);
			expect(day.count).toBe(count);
			expect(columnStart(day, columnForTime(day, zone, hour, minute))).toBe(
				Date.parse(expected),
			);
			expect(
				columnStart(day, clampStart(day, day.count, 90)) + 90 * 60000,
			).toBe(day.end);
			expect(rowCells(day, zone).at(-1)).toMatchObject({
				date,
				hour: 23,
				minute: 30,
			});
		},
	);
});
