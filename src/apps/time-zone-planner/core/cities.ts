import rawZones from "@vvo/tzdb/raw-time-zones.json";
import { isValidZone } from "./zones.ts";

export interface City {
	name: string;
	zone: string;
}

export interface CityEntry extends City {
	country: string;
}

// Only offer catalog zones the visitor's ICU recognizes.
export const CITIES: CityEntry[] = rawZones.flatMap(
	({ name, group, countryName, mainCities }) => {
		const zone = [name, ...group].find(isValidZone);
		return zone
			? mainCities.map((city) => ({ name: city, country: countryName, zone }))
			: [];
	},
);

/** The cities a first visit starts with, after the visitor's own. */
export const DEFAULT_CITIES: City[] = [
	{ name: "New York", zone: "America/New_York" },
	{ name: "London", zone: "Europe/London" },
	{ name: "Mumbai", zone: "Asia/Kolkata" },
	{ name: "Tokyo", zone: "Asia/Tokyo" },
	{ name: "Sydney", zone: "Australia/Sydney" },
	{ name: "San Francisco", zone: "America/Los_Angeles" },
];

export const MAX_CITIES = 12;

/** "America/Argentina/Buenos_Aires" → "Buenos Aires". */
export function nameFromZone(zone: string): string {
	const last = zone.split("/").at(-1) ?? zone;
	return last.replace(/_/g, " ");
}

/** A city for `zone`: a bundled city when one uses that zone, else the zone's own name. */
export function cityForZone(zone: string): City {
	const match = CITIES.find((city) => city.zone === zone);
	return { name: match?.name ?? nameFromZone(zone), zone };
}

/** The visitor's city first, then the defaults, skipping repeated zones. */
export function defaultCities(homeZone: string, count = 6): City[] {
	const list: City[] = [cityForZone(homeZone)];
	for (const city of DEFAULT_CITIES) {
		if (list.length >= count) break;
		if (!list.some((entry) => entry.zone === city.zone)) list.push(city);
	}
	return list;
}

export function sameCity(a: City, b: City): boolean {
	return a.zone === b.zone && a.name === b.name;
}

export interface SearchResult extends City {
	/** Country for a bundled city, the zone name for a raw zone. */
	detail: string;
}

function normalize(text: string): string {
	return text
		.normalize("NFD")
		.replace(/\p{Diacritic}/gu, "")
		.toLowerCase()
		.replace(/[_/]+/g, " ")
		.trim();
}

/**
 * Bundled cities and runtime zones that match `query`, best first. Cities that
 * start with the query rank above ones that only contain it.
 */
export function searchCities(
	query: string,
	zones: readonly string[],
	exclude: readonly City[] = [],
	limit = 8,
): SearchResult[] {
	const q = normalize(query);
	if (!q) return [];
	const ranked: { result: SearchResult; rank: number }[] = [];
	const taken = (city: City) => exclude.some((entry) => sameCity(entry, city));

	for (const city of CITIES) {
		if (taken(city)) continue;
		const name = normalize(city.name);
		const rank = name.startsWith(q)
			? 0
			: name.includes(q)
				? 1
				: normalize(city.country).startsWith(q)
					? 2
					: normalize(city.zone).includes(q)
						? 4
						: -1;
		if (rank >= 0) {
			ranked.push({
				result: { name: city.name, zone: city.zone, detail: city.country },
				rank,
			});
		}
	}

	const bundledZones = new Set(
		CITIES.map((entry) => `${entry.zone}|${entry.name}`),
	);
	for (const zone of zones) {
		const city: City = { name: nameFromZone(zone), zone };
		if (taken(city) || bundledZones.has(`${zone}|${city.name}`)) continue;
		const name = normalize(city.name);
		const full = normalize(zone);
		const rank = name.startsWith(q) ? 3 : full.includes(q) ? 4 : -1;
		if (rank >= 0) ranked.push({ result: { ...city, detail: zone }, rank });
	}

	return ranked
		.sort(
			(a, b) => a.rank - b.rank || a.result.name.localeCompare(b.result.name),
		)
		.slice(0, limit)
		.map((entry) => entry.result);
}

/** Every zone the runtime lists, plus UTC. */
export function runtimeZones(): string[] {
	const supported =
		typeof Intl.supportedValuesOf === "function"
			? Intl.supportedValuesOf("timeZone")
			: [];
	return supported.includes("UTC") ? supported : [...supported, "UTC"];
}
