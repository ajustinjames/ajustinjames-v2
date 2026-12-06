// Sharing a chosen time: plain text, a link that stores the plan in the URL,
// and a calendar file (.ics).
import { type City, MAX_CITIES, nameFromZone } from "./cities.ts";
import {
	type Clock,
	formatDate,
	formatDuration,
	formatTime,
	localRange,
	STATUS_LABELS,
} from "./format.ts";
import { type Duration, isDuration, meetingStatus } from "./grid.ts";
import { type DateKey, isDateKey, zonedParts } from "./zones.ts";

export interface Plan {
	/** The first city is home. */
	cities: City[];
	date: DateKey;
	/** Meeting start in UTC ms. */
	start: number;
	duration: Duration;
	clock: Clock;
}

/** Plain text for pasting into a chat or an email. */
export function shareText(plan: Plan): string {
	const [home] = plan.cities;
	const end = plan.start + plan.duration * 60_000;
	const lines = [
		`${formatDate(plan.date)} · ${formatTime(plan.start, home.zone, plan.clock)} – ${formatTime(end, home.zone, plan.clock)} ${home.name} time (${formatDuration(plan.duration)})`,
		"",
	];
	for (const city of plan.cities) {
		const range = localRange(
			plan.start,
			plan.duration,
			city.zone,
			plan.clock,
			plan.date,
		);
		const status =
			STATUS_LABELS[meetingStatus(plan.start, plan.duration, city.zone)];
		lines.push(
			`${city.name}: ${range.text}${range.day ? ` (${range.day})` : ""} · ${status}`,
		);
	}
	return lines.join("\n");
}

// URL parameters: repeated `c` (zone, then `~name` when the name isn't the
// zone's own), `d` date, `t` home start time HH:MM, `m` minutes, `h` 24 for a
// 24-hour clock.

function encodeCity(city: City): string {
	return city.name === nameFromZone(city.zone)
		? city.zone
		: `${city.zone}~${city.name}`;
}

export function encodePlan(plan: Plan): string {
	const params = new URLSearchParams();
	for (const city of plan.cities) params.append("c", encodeCity(city));
	params.set("d", plan.date);
	const { hour, minute } = zonedParts(plan.start, plan.cities[0].zone);
	params.set(
		"t",
		`${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`,
	);
	params.set("m", String(plan.duration));
	if (plan.clock === "24h") params.set("h", "24");
	return params.toString();
}

export function shareUrl(base: string, plan: Plan): string {
	const url = new URL(base);
	url.search = encodePlan(plan);
	url.hash = "";
	return url.toString();
}

export interface DecodedPlan {
	cities: City[];
	date?: DateKey;
	time?: { hour: number; minute: number };
	duration?: Duration;
	clock?: Clock;
}

/**
 * Reads a plan from a query string. Unknown zones are dropped. Returns null
 * when no valid city is left, so the page falls back to its saved list.
 */
export function decodePlan(
	search: string,
	isValidZone: (zone: string) => boolean,
): DecodedPlan | null {
	const params = new URLSearchParams(search);
	const cities: City[] = [];
	for (const raw of params.getAll("c")) {
		const [zone, ...rest] = raw.split("~");
		if (!isValidZone(zone)) continue;
		const name = rest.join("~").trim().slice(0, 60) || nameFromZone(zone);
		if (cities.some((city) => city.zone === zone && city.name === name))
			continue;
		cities.push({ name, zone });
		if (cities.length >= MAX_CITIES) break;
	}
	if (cities.length === 0) return null;

	const plan: DecodedPlan = { cities };
	const date = params.get("d");
	if (date && isDateKey(date)) plan.date = date;
	const time = /^(\d{1,2}):(\d{2})$/.exec(params.get("t") ?? "");
	if (time) {
		const hour = Number(time[1]);
		const minute = Number(time[2]);
		if (hour < 24 && minute < 60) plan.time = { hour, minute };
	}
	const duration = Number(params.get("m"));
	if (isDuration(duration)) plan.duration = duration;
	if (params.get("h") === "24") plan.clock = "24h";
	else if (params.has("h")) plan.clock = "12h";
	return plan;
}

/** Saved city lists from localStorage, validated. */
export function parseSavedCities(
	raw: string | null,
	isValidZone: (zone: string) => boolean,
): City[] | null {
	if (!raw) return null;
	try {
		const value: unknown = JSON.parse(raw);
		if (!Array.isArray(value)) return null;
		const cities = value
			.filter(
				(entry): entry is City =>
					typeof entry === "object" &&
					entry !== null &&
					typeof entry.name === "string" &&
					typeof entry.zone === "string" &&
					isValidZone(entry.zone),
			)
			.map((entry) => ({ name: entry.name.slice(0, 60), zone: entry.zone }))
			.slice(0, MAX_CITIES);
		return cities.length ? cities : null;
	} catch {
		return null;
	}
}

// Calendar file (RFC 5545).

function icsDate(instant: number): string {
	return new Date(instant)
		.toISOString()
		.replace(/[-:]/g, "")
		.replace(/\.\d{3}/, "");
}

function icsEscape(text: string): string {
	return text
		.replace(/\\/g, "\\\\")
		.replace(/;/g, "\\;")
		.replace(/,/g, "\\,")
		.replace(/\r?\n/g, "\\n");
}

/** Folds a content line to 75 octets, continuing with CRLF and a space. */
export function foldLine(line: string): string {
	const encoder = new TextEncoder();
	const parts: string[] = [];
	let current = "";
	let size = 0;
	for (const char of line) {
		const bytes = encoder.encode(char).length;
		const limit = parts.length === 0 ? 75 : 74;
		if (size + bytes > limit) {
			parts.push(current);
			current = "";
			size = 0;
		}
		current += char;
		size += bytes;
	}
	parts.push(current);
	return parts.join("\r\n ");
}

function hash(text: string): string {
	let h = 5381;
	for (let i = 0; i < text.length; i++) {
		h = Math.imul(h, 33) ^ text.charCodeAt(i);
	}
	return (h >>> 0).toString(36);
}

export function icsFile(plan: Plan, now: number, title = "Meeting"): string {
	const end = plan.start + plan.duration * 60_000;
	const description = plan.cities
		.map((city) => {
			const range = localRange(
				plan.start,
				plan.duration,
				city.zone,
				plan.clock,
				plan.date,
			);
			return `${city.name}: ${range.text}${range.day ? ` (${range.day})` : ""}`;
		})
		.join("\n");
	const uid = `${icsDate(plan.start)}-${hash(plan.cities.map(encodeCity).join(","))}@ajustinjames.com`;
	const lines = [
		"BEGIN:VCALENDAR",
		"VERSION:2.0",
		"PRODID:-//ajustinjames.com//Time Zone Planner//EN",
		"CALSCALE:GREGORIAN",
		"METHOD:PUBLISH",
		"BEGIN:VEVENT",
		`UID:${uid}`,
		`DTSTAMP:${icsDate(now)}`,
		`DTSTART:${icsDate(plan.start)}`,
		`DTEND:${icsDate(end)}`,
		`SUMMARY:${icsEscape(title)}`,
		`DESCRIPTION:${icsEscape(description)}`,
		"END:VEVENT",
		"END:VCALENDAR",
	];
	return `${lines.map(foldLine).join("\r\n")}\r\n`;
}

/** "meeting-2026-03-10-0900.ics" in home time. */
export function icsFileName(plan: Plan): string {
	const { hour, minute } = zonedParts(plan.start, plan.cities[0].zone);
	return `meeting-${plan.date}-${String(hour).padStart(2, "0")}${String(minute).padStart(2, "0")}.ics`;
}
