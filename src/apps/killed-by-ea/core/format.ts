import { formatPartialDate } from "./dates.ts";
import { ALL_KINDS, type KindCounts, type QueryState } from "./query.ts";
import type { Entry, Kind } from "./schema.ts";

export const KIND_NAMES: Record<Kind, string> = {
	game: "Game",
	studio: "Studio",
	project: "Project",
};

export const KIND_PLURALS: Record<Kind, string> = {
	game: "Games",
	studio: "Studios",
	project: "Projects",
};

export function localIsoDay(date: Date): string {
	const month = String(date.getMonth() + 1).padStart(2, "0");
	const day = String(date.getDate()).padStart(2, "0");
	return `${date.getFullYear()}-${month}-${day}`;
}

export function countText(
	count: number,
	singular: string,
	plural: string,
): string {
	return `${count} ${count === 1 ? singular : plural}`;
}

export function statusText(entry: Entry): string {
	if (entry.reported === true) return "Reported cancelled";
	if (entry.announced === true) {
		if (entry.status === "merged") return "Merger announced";
		return entry.status === "closed"
			? "Closure announced"
			: "Shutdown announced";
	}
	if (entry.status === "merged") {
		return entry.mergedInto === undefined
			? "Merged"
			: `Merged into ${entry.mergedInto}`;
	}
	if (entry.status === "cancelled") return "Cancelled";
	if (entry.status === "closed") return "Closed";
	return "Ended";
}

export function formatEntryAge(entry: Entry, age: string): string {
	const start =
		entry.start === undefined ? "" : `from ${formatPartialDate(entry.start)}, `;
	return `${start}${age.toLocaleLowerCase()} old`;
}

export function kindOptionText(
	kind: Kind | "",
	availableCount: number,
	counts: KindCounts,
): string {
	return kind === ""
		? `All kinds (${countText(availableCount, "entry", "entries")})`
		: `${KIND_PLURALS[kind]} (${countText(counts[kind], "entry", "entries")})`;
}

export function countsCaptionText(total: number): string {
	return `All ${total} entries, by the year of their timeline date. A year's count includes entries dated by an announcement or report, so it counts entries, not events completed that year. Counts follow each entry's status label.`;
}

export function isDefaultQueryState(state: QueryState): boolean {
	return (
		state.q === "" &&
		state.year === "" &&
		state.kinds.length === ALL_KINDS.length
	);
}
