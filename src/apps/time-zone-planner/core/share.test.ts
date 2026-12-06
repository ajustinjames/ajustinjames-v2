import { describe, expect, it } from "vitest";
import {
	decodePlan,
	encodePlan,
	foldLine,
	icsFile,
	icsFileName,
	type Plan,
	parseSavedCities,
	shareText,
	shareUrl,
} from "./share.ts";
import { isValidZone } from "./zones.ts";

const plan: Plan = {
	cities: [
		{ name: "New York", zone: "America/New_York" },
		{ name: "London", zone: "Europe/London" },
		{ name: "Kathmandu", zone: "Asia/Kathmandu" },
		{ name: "Tokyo", zone: "Asia/Tokyo" },
	],
	date: "2026-03-10",
	// 9:00 in New York (EDT, two days after the change).
	start: Date.parse("2026-03-10T13:00:00Z"),
	duration: 60,
	clock: "12h",
};

describe("shareText", () => {
	it("lists every city's local range with the day when it differs", () => {
		expect(shareText(plan)).toBe(
			[
				"Tue, Mar 10, 2026 · 9:00 AM – 10:00 AM New York time (1h)",
				"",
				"New York: 9:00 AM – 10:00 AM · Working",
				// London hasn't changed yet, so it's four hours ahead, not five.
				"London: 1:00 PM – 2:00 PM · Working",
				"Kathmandu: 6:45 PM – 7:45 PM · Evening",
				"Tokyo: 10:00 PM – 11:00 PM · Asleep",
			].join("\n"),
		);
	});

	it("uses a 24-hour clock and marks the next day", () => {
		const text = shareText({
			...plan,
			clock: "24h",
			start: Date.parse("2026-03-10T20:00:00Z"),
		});
		expect(text).toContain("New York: 16:00 – 17:00 · Working");
		expect(text).toContain("Tokyo: 05:00 – 06:00 (Wed) · Asleep");
	});
});

describe("plan URLs", () => {
	it("round-trips cities, date, time, length and clock", () => {
		const custom: Plan = {
			...plan,
			cities: [...plan.cities, { name: "Office ~ HQ", zone: "Europe/Berlin" }],
			duration: 90,
			clock: "24h",
		};
		const query = encodePlan(custom);
		expect(query).toContain("c=America%2FNew_York");
		expect(query).toContain("d=2026-03-10");
		expect(query).toContain("t=09%3A00");
		expect(decodePlan(query, isValidZone)).toEqual({
			cities: custom.cities,
			date: "2026-03-10",
			time: { hour: 9, minute: 0 },
			duration: 90,
			clock: "24h",
		});
	});

	it("keeps a renamed city's name", () => {
		const query = encodePlan({
			...plan,
			cities: [{ name: "Mumbai", zone: "Asia/Kolkata" }],
		});
		expect(decodePlan(query, isValidZone)?.cities).toEqual([
			{ name: "Mumbai", zone: "Asia/Kolkata" },
		]);
	});

	it("builds a full link and drops any hash", () => {
		const url = shareUrl(
			"https://example.com/apps/time-zone-planner/?old=1#x",
			plan,
		);
		expect(
			url.startsWith("https://example.com/apps/time-zone-planner/?c="),
		).toBe(true);
		expect(url).not.toContain("old=1");
		expect(url).not.toContain("#");
	});

	it("drops invalid parts", () => {
		expect(
			decodePlan(
				"?c=Mars/Base&c=Asia/Tokyo&d=2026-02-30&t=25:00&m=45&h=7",
				isValidZone,
			),
		).toEqual({
			cities: [{ name: "Tokyo", zone: "Asia/Tokyo" }],
			clock: "12h",
		});
	});

	it("returns null without any valid city", () => {
		expect(decodePlan("", isValidZone)).toBeNull();
		expect(decodePlan("?c=Nowhere", isValidZone)).toBeNull();
	});
});

describe("parseSavedCities", () => {
	it("keeps valid entries", () => {
		const raw = JSON.stringify([
			{ name: "Tokyo", zone: "Asia/Tokyo" },
			{ name: "Bad", zone: "Bad/Zone" },
			"junk",
		]);
		expect(parseSavedCities(raw, isValidZone)).toEqual([
			{ name: "Tokyo", zone: "Asia/Tokyo" },
		]);
	});

	it("returns null for missing or broken data", () => {
		expect(parseSavedCities(null, isValidZone)).toBeNull();
		expect(parseSavedCities("{", isValidZone)).toBeNull();
		expect(parseSavedCities("[]", isValidZone)).toBeNull();
	});
});

describe("icsFile", () => {
	const now = Date.parse("2026-12-06T12:34:56Z");

	it("writes a UTC event with CRLF line endings", () => {
		const ics = icsFile(plan, now);
		expect(ics.endsWith("\r\n")).toBe(true);
		const lines = ics.split("\r\n");
		expect(lines[0]).toBe("BEGIN:VCALENDAR");
		expect(lines).toContain("DTSTART:20260310T130000Z");
		expect(lines).toContain("DTEND:20260310T140000Z");
		expect(lines).toContain("DTSTAMP:20261206T123456Z");
		expect(lines).toContain("SUMMARY:Meeting");
		expect(ics).toContain("New York: 9:00 AM – 10:00 AM\\nLondon");
	});

	it("is stable for the same plan", () => {
		expect(icsFile(plan, now)).toBe(icsFile(plan, now));
	});

	it("escapes text", () => {
		const ics = icsFile(plan, now, "Sync; plan, review");
		expect(ics).toContain("SUMMARY:Sync\\; plan\\, review");
	});

	it("folds long lines at 75 octets", () => {
		const folded = foldLine(`DESCRIPTION:${"é".repeat(60)}`);
		for (const line of folded.split("\r\n")) {
			expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
		}
		expect(folded.replace(/\r\n /g, "")).toBe(`DESCRIPTION:${"é".repeat(60)}`);
	});

	it("names the file after the home date and time", () => {
		expect(icsFileName(plan)).toBe("meeting-2026-03-10-0900.ics");
	});
});
