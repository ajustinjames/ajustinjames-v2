// Browsers with Temporal use their own; others load the polyfill. Both paths
// must give the same answers, so compare them across a whole year in zones
// with unusual daylight-saving rules.
import { afterEach, expect, test, vi } from "vitest";

type Zones = typeof import("./zones.ts");

async function loadZones(builtIn: boolean): Promise<Zones> {
	vi.resetModules();
	if (!builtIn) vi.stubGlobal("Temporal", undefined);
	try {
		return await import("./zones.ts");
	} finally {
		vi.unstubAllGlobals();
	}
}

afterEach(() => {
	vi.resetModules();
});

const ZONES = [
	"America/New_York",
	"Europe/London",
	"America/St_Johns",
	"America/Santiago",
	"Asia/Kathmandu",
	"Australia/Lord_Howe",
	"Pacific/Chatham",
];

test("without built-in Temporal, the polyfill is loaded on demand", async () => {
	const zones = await loadZones(false);
	expect(() => zones.offsetMinutes(0, "Asia/Kathmandu")).toThrow(
		/loadTemporal/,
	);
	await zones.loadTemporal();
	expect(zones.offsetMinutes(Date.UTC(2026, 0, 1), "Asia/Kathmandu")).toBe(345);
});

test.skipIf(!("Temporal" in globalThis))(
	"built-in Temporal and the polyfill agree through 2026",
	async () => {
		const builtIn = await loadZones(true);
		const polyfill = await loadZones(false);
		await polyfill.loadTemporal();

		for (const zone of ZONES) {
			for (let day = 0; day < 365; day++) {
				const key = builtIn.addDays("2026-01-01", day);
				expect(polyfill.startOfDay(key, zone), `${zone} ${key}`).toBe(
					builtIn.startOfDay(key, zone),
				);
				for (const [hour, minute] of [
					[0, 0],
					[1, 30],
					[2, 0],
					[2, 30],
					[3, 0],
					[9, 0],
				]) {
					expect(
						polyfill.zonedTimeToInstant(key, hour, minute, zone),
						`${zone} ${key} ${hour}:${minute}`,
					).toBe(builtIn.zonedTimeToInstant(key, hour, minute, zone));
				}
				const start = builtIn.startOfDay(key, zone);
				for (let hour = 0; hour < 24; hour++) {
					const instant = start + hour * builtIn.HOUR;
					expect(polyfill.offsetMinutes(instant, zone)).toBe(
						builtIn.offsetMinutes(instant, zone),
					);
				}
			}
		}
	},
);
