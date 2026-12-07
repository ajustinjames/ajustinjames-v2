import { describe, expect, it } from "vitest";
import {
	CITIES,
	cityForZone,
	DEFAULT_CITIES,
	defaultCities,
	nameFromZone,
	runtimeZones,
	searchCities,
} from "./cities.ts";
import { isValidZone } from "./zones.ts";

describe("bundled cities", () => {
	it("all use zones the runtime knows", () => {
		for (const city of [...CITIES, ...DEFAULT_CITIES]) {
			expect(isValidZone(city.zone), city.zone).toBe(true);
		}
	});
});

describe("nameFromZone and cityForZone", () => {
	it("names a zone after its last part", () => {
		expect(nameFromZone("America/Argentina/Buenos_Aires")).toBe("Buenos Aires");
		expect(nameFromZone("UTC")).toBe("UTC");
	});

	it("prefers a bundled city", () => {
		expect(cityForZone("Asia/Kolkata")).toEqual({
			name: "Mumbai",
			zone: "Asia/Kolkata",
		});
		expect(cityForZone("Europe/Vilnius")).toEqual({
			name: "Vilnius",
			zone: "Europe/Vilnius",
		});
	});
});

describe("defaultCities", () => {
	it("puts the visitor first and skips their zone in the defaults", () => {
		const list = defaultCities("Europe/London");
		expect(list[0]).toEqual({ name: "London", zone: "Europe/London" });
		expect(list).toHaveLength(6);
		expect(list.filter((city) => city.zone === "Europe/London")).toHaveLength(
			1,
		);
	});
});

describe("searchCities", () => {
	const zones = runtimeZones();

	it("ranks names that start with the query first", () => {
		const results = searchCities("san", zones);
		expect(results[0].name.toLowerCase()).toMatch(/^san/);
		expect(searchCities("San Francisco", zones)[0].zone).toBe(
			"America/Los_Angeles",
		);
		expect(searchCities("Beijing", zones)[0].zone).toBe("Asia/Shanghai");
	});

	it("ignores accents and case", () => {
		expect(searchCities("SAO PAULO", zones)[0].name).toBe("São Paulo");
		expect(searchCities("reykjavik", zones)[0].name).toBe("Reykjavík");
	});

	it("finds cities by country", () => {
		const names = searchCities("india", zones).map((r) => r.name);
		expect(names).toEqual(expect.arrayContaining(["Mumbai", "Delhi"]));
	});

	it("finds runtime zones not in the bundled list", () => {
		const results = searchCities("vilnius", zones);
		expect(results[0]).toMatchObject({
			name: "Vilnius",
			zone: "Europe/Vilnius",
		});
	});

	it("finds zones by their full name", () => {
		expect(searchCities("asia/kathmandu", zones)[0].zone).toBe(
			"Asia/Kathmandu",
		);
		expect(searchCities("utc", zones).map((r) => r.zone)).toContain("UTC");
	});

	it("leaves out cities already on the list", () => {
		const results = searchCities("tokyo", zones, [
			{ name: "Tokyo", zone: "Asia/Tokyo" },
		]);
		expect(results.map((r) => r.name)).not.toContain("Tokyo");
	});

	it("returns nothing for a blank query", () => {
		expect(searchCities("  ", zones)).toEqual([]);
	});
});
