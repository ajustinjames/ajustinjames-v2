import { describe, expect, it } from "vitest";
import {
	addDays,
	dateKeyAt,
	formatOffset,
	HOUR,
	isDateKey,
	isValidZone,
	offsetMinutes,
	startOfDay,
	zonedParts,
	zonedTimeToInstant,
} from "./zones.ts";

const utc = (iso: string) => Date.parse(iso);

describe("offsetMinutes", () => {
	it.each([
		["Asia/Kolkata", "2026-03-10T12:00:00Z", 330],
		["Asia/Kathmandu", "2026-03-10T12:00:00Z", 345],
		["Australia/Adelaide", "2026-01-10T12:00:00Z", 630],
		["Australia/Adelaide", "2026-07-10T12:00:00Z", 570],
		["America/St_Johns", "2026-01-10T12:00:00Z", -210],
		["Pacific/Chatham", "2026-07-10T12:00:00Z", 765],
		["UTC", "2026-07-10T12:00:00Z", 0],
	])("%s at %s is %i", (zone, iso, expected) => {
		expect(offsetMinutes(utc(iso), zone)).toBe(expected);
	});

	it("follows US daylight saving time around the March 8, 2026 change", () => {
		expect(offsetMinutes(utc("2026-03-08T06:59:00Z"), "America/New_York")).toBe(
			-300,
		);
		expect(offsetMinutes(utc("2026-03-08T07:00:00Z"), "America/New_York")).toBe(
			-240,
		);
	});

	it("follows the EU change on March 29, 2026", () => {
		expect(offsetMinutes(utc("2026-03-29T00:59:00Z"), "Europe/London")).toBe(0);
		expect(offsetMinutes(utc("2026-03-29T01:00:00Z"), "Europe/London")).toBe(
			60,
		);
	});

	it("ignores milliseconds", () => {
		expect(
			offsetMinutes(utc("2026-03-10T12:00:00.999Z"), "Asia/Kathmandu"),
		).toBe(345);
	});
});

describe("formatOffset", () => {
	it.each([
		[0, "UTC"],
		[60, "UTC+1"],
		[330, "UTC+5:30"],
		[345, "UTC+5:45"],
		[-210, "UTC−3:30"],
		[-300, "UTC−5"],
	])("%i → %s", (minutes, expected) => {
		expect(formatOffset(minutes)).toBe(expected);
	});
});

describe("date keys", () => {
	it("validates real dates only", () => {
		expect(isDateKey("2026-02-28")).toBe(true);
		expect(isDateKey("2028-02-29")).toBe(true);
		expect(isDateKey("2026-02-29")).toBe(false);
		expect(isDateKey("2026-13-01")).toBe(false);
		expect(isDateKey("26-1-1")).toBe(false);
	});

	it("adds days across months and years", () => {
		expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
		expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
	});

	it("reads the local date in a zone", () => {
		const instant = utc("2026-03-10T20:00:00Z");
		expect(dateKeyAt(instant, "America/Los_Angeles")).toBe("2026-03-10");
		expect(dateKeyAt(instant, "Asia/Tokyo")).toBe("2026-03-11");
	});
});

describe("isValidZone", () => {
	it("accepts IANA names and rejects others", () => {
		expect(isValidZone("Asia/Kathmandu")).toBe(true);
		expect(isValidZone("Mars/Olympus_Mons")).toBe(false);
		expect(isValidZone("")).toBe(false);
	});
});

describe("zonedTimeToInstant", () => {
	it("converts half-hour and 45-minute zones", () => {
		expect(zonedTimeToInstant("2026-03-10", 9, 0, "Asia/Kolkata")).toBe(
			utc("2026-03-10T03:30:00Z"),
		);
		expect(zonedTimeToInstant("2026-03-10", 9, 0, "Asia/Kathmandu")).toBe(
			utc("2026-03-10T03:15:00Z"),
		);
	});

	it("moves a time skipped by spring forward past the gap", () => {
		const instant = zonedTimeToInstant("2026-03-08", 2, 30, "America/New_York");
		expect(instant).toBe(utc("2026-03-08T07:30:00Z"));
		expect(zonedParts(instant, "America/New_York").hour).toBe(3);
	});

	it("picks the first of a repeated fall-back time", () => {
		expect(zonedTimeToInstant("2026-11-01", 1, 30, "America/New_York")).toBe(
			utc("2026-11-01T05:30:00Z"),
		);
	});
});

describe("startOfDay", () => {
	it("is local midnight on an ordinary day", () => {
		expect(startOfDay("2026-03-10", "Asia/Kathmandu")).toBe(
			utc("2026-03-09T18:15:00Z"),
		);
	});

	it("handles days 23 and 25 hours long", () => {
		const zone = "America/New_York";
		expect(
			startOfDay("2026-03-09", zone) - startOfDay("2026-03-08", zone),
		).toBe(23 * HOUR);
		expect(
			startOfDay("2026-11-02", zone) - startOfDay("2026-11-01", zone),
		).toBe(25 * HOUR);
	});

	it("starts at 1:00 when a zone skips midnight", () => {
		// Chile springs forward at midnight on September 6, 2026.
		const start = startOfDay("2026-09-06", "America/Santiago");
		expect(dateKeyAt(start, "America/Santiago")).toBe("2026-09-06");
		expect(zonedParts(start, "America/Santiago").hour).toBe(1);
		expect(dateKeyAt(start - 60_000, "America/Santiago")).toBe("2026-09-05");
	});
});
