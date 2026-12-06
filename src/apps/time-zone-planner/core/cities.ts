// A small bundled list of major cities mapped to IANA zones, plus search over
// it and over every zone the runtime knows. No geocoding.

export interface City {
	name: string;
	zone: string;
}

export interface CityEntry extends City {
	country: string;
}

export const CITIES: CityEntry[] = [
	{ name: "Honolulu", country: "United States", zone: "Pacific/Honolulu" },
	{ name: "Anchorage", country: "United States", zone: "America/Anchorage" },
	{
		name: "San Francisco",
		country: "United States",
		zone: "America/Los_Angeles",
	},
	{
		name: "Los Angeles",
		country: "United States",
		zone: "America/Los_Angeles",
	},
	{ name: "Seattle", country: "United States", zone: "America/Los_Angeles" },
	{ name: "Vancouver", country: "Canada", zone: "America/Vancouver" },
	{ name: "Phoenix", country: "United States", zone: "America/Phoenix" },
	{ name: "Denver", country: "United States", zone: "America/Denver" },
	{ name: "Mexico City", country: "Mexico", zone: "America/Mexico_City" },
	{ name: "Chicago", country: "United States", zone: "America/Chicago" },
	{ name: "Austin", country: "United States", zone: "America/Chicago" },
	{ name: "Toronto", country: "Canada", zone: "America/Toronto" },
	{ name: "New York", country: "United States", zone: "America/New_York" },
	{ name: "Boston", country: "United States", zone: "America/New_York" },
	{ name: "Miami", country: "United States", zone: "America/New_York" },
	{
		name: "Washington, D.C.",
		country: "United States",
		zone: "America/New_York",
	},
	{ name: "Bogotá", country: "Colombia", zone: "America/Bogota" },
	{ name: "Lima", country: "Peru", zone: "America/Lima" },
	{ name: "Halifax", country: "Canada", zone: "America/Halifax" },
	{ name: "Santiago", country: "Chile", zone: "America/Santiago" },
	{ name: "St. John's", country: "Canada", zone: "America/St_Johns" },
	{ name: "São Paulo", country: "Brazil", zone: "America/Sao_Paulo" },
	{
		name: "Buenos Aires",
		country: "Argentina",
		zone: "America/Argentina/Buenos_Aires",
	},
	{ name: "Reykjavík", country: "Iceland", zone: "Atlantic/Reykjavik" },
	{ name: "Lisbon", country: "Portugal", zone: "Europe/Lisbon" },
	{ name: "Dublin", country: "Ireland", zone: "Europe/Dublin" },
	{ name: "London", country: "United Kingdom", zone: "Europe/London" },
	{ name: "Lagos", country: "Nigeria", zone: "Africa/Lagos" },
	{ name: "Madrid", country: "Spain", zone: "Europe/Madrid" },
	{ name: "Paris", country: "France", zone: "Europe/Paris" },
	{ name: "Amsterdam", country: "Netherlands", zone: "Europe/Amsterdam" },
	{ name: "Berlin", country: "Germany", zone: "Europe/Berlin" },
	{ name: "Zurich", country: "Switzerland", zone: "Europe/Zurich" },
	{ name: "Rome", country: "Italy", zone: "Europe/Rome" },
	{ name: "Stockholm", country: "Sweden", zone: "Europe/Stockholm" },
	{ name: "Warsaw", country: "Poland", zone: "Europe/Warsaw" },
	{
		name: "Johannesburg",
		country: "South Africa",
		zone: "Africa/Johannesburg",
	},
	{ name: "Cairo", country: "Egypt", zone: "Africa/Cairo" },
	{ name: "Athens", country: "Greece", zone: "Europe/Athens" },
	{ name: "Helsinki", country: "Finland", zone: "Europe/Helsinki" },
	{ name: "Kyiv", country: "Ukraine", zone: "Europe/Kyiv" },
	{ name: "Istanbul", country: "Türkiye", zone: "Europe/Istanbul" },
	{ name: "Nairobi", country: "Kenya", zone: "Africa/Nairobi" },
	{ name: "Moscow", country: "Russia", zone: "Europe/Moscow" },
	{ name: "Riyadh", country: "Saudi Arabia", zone: "Asia/Riyadh" },
	{ name: "Tehran", country: "Iran", zone: "Asia/Tehran" },
	{ name: "Dubai", country: "United Arab Emirates", zone: "Asia/Dubai" },
	{ name: "Kabul", country: "Afghanistan", zone: "Asia/Kabul" },
	{ name: "Karachi", country: "Pakistan", zone: "Asia/Karachi" },
	{ name: "Mumbai", country: "India", zone: "Asia/Kolkata" },
	{ name: "Delhi", country: "India", zone: "Asia/Kolkata" },
	{ name: "Bengaluru", country: "India", zone: "Asia/Kolkata" },
	{ name: "Kolkata", country: "India", zone: "Asia/Kolkata" },
	{ name: "Kathmandu", country: "Nepal", zone: "Asia/Kathmandu" },
	{ name: "Dhaka", country: "Bangladesh", zone: "Asia/Dhaka" },
	{ name: "Yangon", country: "Myanmar", zone: "Asia/Yangon" },
	{ name: "Bangkok", country: "Thailand", zone: "Asia/Bangkok" },
	{ name: "Jakarta", country: "Indonesia", zone: "Asia/Jakarta" },
	{ name: "Ho Chi Minh City", country: "Vietnam", zone: "Asia/Ho_Chi_Minh" },
	{ name: "Singapore", country: "Singapore", zone: "Asia/Singapore" },
	{ name: "Kuala Lumpur", country: "Malaysia", zone: "Asia/Kuala_Lumpur" },
	{ name: "Manila", country: "Philippines", zone: "Asia/Manila" },
	{ name: "Hong Kong", country: "China", zone: "Asia/Hong_Kong" },
	{ name: "Shanghai", country: "China", zone: "Asia/Shanghai" },
	{ name: "Beijing", country: "China", zone: "Asia/Shanghai" },
	{ name: "Taipei", country: "Taiwan", zone: "Asia/Taipei" },
	{ name: "Perth", country: "Australia", zone: "Australia/Perth" },
	{ name: "Seoul", country: "South Korea", zone: "Asia/Seoul" },
	{ name: "Tokyo", country: "Japan", zone: "Asia/Tokyo" },
	{ name: "Adelaide", country: "Australia", zone: "Australia/Adelaide" },
	{ name: "Darwin", country: "Australia", zone: "Australia/Darwin" },
	{ name: "Brisbane", country: "Australia", zone: "Australia/Brisbane" },
	{ name: "Sydney", country: "Australia", zone: "Australia/Sydney" },
	{ name: "Melbourne", country: "Australia", zone: "Australia/Melbourne" },
	{ name: "Auckland", country: "New Zealand", zone: "Pacific/Auckland" },
	{ name: "Chatham Islands", country: "New Zealand", zone: "Pacific/Chatham" },
];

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
				: normalize(city.country).startsWith(q) ||
						normalize(city.zone).includes(q)
					? 2
					: -1;
		if (rank >= 0) {
			ranked.push({
				result: { name: city.name, zone: city.zone, detail: city.country },
				rank,
			});
		}
	}

	const bundledZones = new Set(
		ranked.map((entry) => `${entry.result.zone}|${entry.result.name}`),
	);
	for (const zone of zones) {
		const city: City = { name: nameFromZone(zone), zone };
		if (taken(city) || bundledZones.has(`${zone}|${city.name}`)) continue;
		if (CITIES.some((entry) => sameCity(entry, city))) continue;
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
