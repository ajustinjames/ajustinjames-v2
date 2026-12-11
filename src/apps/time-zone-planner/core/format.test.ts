import { describe, expect, it } from "vitest";
import {
	cellLabel,
	formatClock,
	formatDate,
	formatDuration,
	formatLongDate,
	formatScore,
	localRange,
} from "./format.ts";

const cell = (hour: number, minute = 0, newDay = false, weekday = 2) => ({
	hour,
	minute,
	weekday,
	newDay,
});

describe("formatClock", () => {
	it.each([
		[0, 0, "12h", "12:00 AM"],
		[12, 0, "12h", "12:00 PM"],
		[18, 45, "12h", "6:45 PM"],
		[0, 0, "24h", "00:00"],
		[9, 30, "24h", "09:30"],
	] as const)("%i:%i on %s is %s", (hour, minute, clock, expected) => {
		expect(formatClock(hour, minute, clock)).toBe(expected);
	});
});

describe("cellLabel", () => {
	it("shows the hour and am/pm on a 12-hour clock", () => {
		expect(cellLabel(cell(9), "12h")).toEqual({ main: "9", sub: "am" });
		expect(cellLabel(cell(12), "12h")).toEqual({ main: "12", sub: "pm" });
		expect(cellLabel(cell(18, 45), "12h")).toEqual({ main: "6:45", sub: "pm" });
	});

	it("shows hours and minutes on a 24-hour clock", () => {
		expect(cellLabel(cell(9, 30), "24h")).toEqual({ main: "09", sub: ":30" });
	});

	it("shows the day name at midnight", () => {
		expect(cellLabel(cell(0, 0, true, 3), "12h")).toEqual({
			main: "Wed",
			sub: "12am",
		});
		expect(cellLabel(cell(0, 30, true, 3), "12h")).toEqual({
			main: "Wed",
			sub: "12:30",
		});
		expect(cellLabel(cell(0, 45, true, 3), "24h")).toEqual({
			main: "Wed",
			sub: "00:45",
		});
	});
});

describe("dates and durations", () => {
	it("formats dates", () => {
		expect(formatDate("2026-03-10")).toBe("Tue, Mar 10, 2026");
		expect(formatLongDate("2026-03-10")).toBe("Tuesday, Mar 10");
	});

	it.each([
		[30, "30m"],
		[60, "1h"],
		[90, "90m"],
		[120, "2h"],
	])("%i minutes is %s", (minutes, expected) => {
		expect(formatDuration(minutes)).toBe(expected);
	});

	it("formats a score", () => {
		expect(formatScore(3, 6)).toBe("3 of 6 in working hours");
	});
});

describe("localRange", () => {
	const start = Date.parse("2026-03-10T23:00:00Z");

	it("marks the day when the city's date differs from home", () => {
		expect(localRange(start, 60, "Asia/Tokyo", "12h", "2026-03-10")).toEqual({
			text: "8:00 AM – 9:00 AM",
			day: "Wed",
		});
	});

	it("leaves the day off on the home date", () => {
		expect(
			localRange(start, 90, "America/New_York", "24h", "2026-03-10"),
		).toEqual({
			text: "19:00 – 20:30",
			day: null,
		});
	});
});
