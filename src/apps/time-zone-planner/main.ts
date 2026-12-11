import "@ajustinjames/glassline-components";
import "./style.css";

import {
	type City,
	defaultCities,
	MAX_CITIES,
	runtimeZones,
	type SearchResult,
	sameCity,
	searchCities,
} from "./core/cities.ts";
import {
	type Clock,
	cellLabel,
	formatDate,
	formatDuration,
	formatScore,
	formatTime,
	localRange,
	STATUS_LABELS,
} from "./core/format.ts";
import {
	bestColumns,
	bestStart,
	betterFit,
	clampStart,
	columnForTime,
	columnStart,
	type DayColumns,
	type Duration,
	dayColumns,
	isDuration,
	meetingStatus,
	overlapCounts,
	rowCells,
	scoreMeeting,
} from "./core/grid.ts";
import {
	decodePlan,
	icsFile,
	icsFileName,
	type Plan,
	parseSavedCities,
	shareText,
	shareUrl,
} from "./core/share.ts";
import {
	addDays,
	type DateKey,
	dateKeyAt,
	formatOffset,
	isDateKey,
	isValidZone,
	loadTemporal,
	MINUTE,
	offsetMinutes,
	zonedParts,
} from "./core/zones.ts";

await loadTemporal();

const STORAGE_CITIES = "tzp:cities";
const STORAGE_CLOCK = "tzp:clock";

function byId<T extends HTMLElement = HTMLElement>(id: string): T {
	const node = document.getElementById(id);
	if (!node) throw new Error(`Missing #${id}`);
	return node as T;
}

function el<K extends keyof HTMLElementTagNameMap>(
	tag: K,
	className?: string,
	text?: string,
): HTMLElementTagNameMap[K] {
	const node = document.createElement(tag);
	if (className) node.className = className;
	if (text !== undefined) node.textContent = text;
	return node;
}

function readStorage(key: string): string | null {
	try {
		return localStorage.getItem(key);
	} catch {
		return null;
	}
}

function writeStorage(key: string, value: string): void {
	try {
		localStorage.setItem(key, value);
	} catch {
		// Private mode or storage full: the planner still works for this visit.
	}
}

const SVG_NS = "http://www.w3.org/2000/svg";
const ICONS = {
	sun: '<circle cx="10" cy="10" r="3.6"/><path d="M10 1.8v2.1M10 16.1v2.1M1.8 10h2.1M16.1 10h2.1M4.2 4.2l1.5 1.5M14.3 14.3l1.5 1.5M4.2 15.8l1.5-1.5M14.3 5.7l1.5-1.5"/>',
	moon: '<path d="M16.2 12.6A6.8 6.8 0 0 1 7.4 3.8a6.8 6.8 0 1 0 8.8 8.8Z"/>',
	close: '<path d="m5.5 5.5 9 9M14.5 5.5l-9 9"/>',
};

function icon(name: keyof typeof ICONS): SVGSVGElement {
	const svg = document.createElementNS(SVG_NS, "svg");
	svg.setAttribute("viewBox", "0 0 20 20");
	svg.setAttribute("aria-hidden", "true");
	svg.innerHTML = ICONS[name];
	return svg;
}

// --- State -----------------------------------------------------------------

const zones = runtimeZones();
const visitorZone = (() => {
	const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
	return zone && isValidZone(zone) ? zone : "UTC";
})();
const localeClock: Clock = /h1[12]/.test(
	new Intl.DateTimeFormat(undefined, { hour: "numeric" }).resolvedOptions()
		.hourCycle ?? "",
)
	? "12h"
	: "24h";

const fromUrl = decodePlan(location.search, isValidZone);
const savedClock = readStorage(STORAGE_CLOCK);

interface State {
	cities: City[];
	date: DateKey;
	column: number;
	duration: Duration;
	clock: Clock;
}

const initialCities =
	fromUrl?.cities ??
	parseSavedCities(readStorage(STORAGE_CITIES), isValidZone) ??
	defaultCities(visitorZone);

const state: State = {
	cities: initialCities,
	date: fromUrl?.date ?? dateKeyAt(Date.now(), initialCities[0].zone),
	column: 0,
	duration: fromUrl?.duration ?? 60,
	clock:
		fromUrl?.clock ??
		(savedClock === "12h" || savedClock === "24h" ? savedClock : localeClock),
};

let day: DayColumns = dayColumns(state.date, home().zone);

function home(): City {
	return state.cities[0];
}

function zoneList(): string[] {
	return state.cities.map((city) => city.zone);
}

function selectedStart(): number {
	return columnStart(day, state.column);
}

/** The column on today's grid that holds the current time, or a sensible hour. */
function defaultColumn(): number {
	const now = Date.now();
	const near =
		now >= day.start && now < day.end
			? Math.floor((now - day.start) / day.step)
			: 9;
	return bestStart(day, state.duration, zoneList(), near).column;
}

if (fromUrl?.time) {
	const { hour, minute } = fromUrl.time;
	state.column = clampStart(
		day,
		columnForTime(day, home().zone, hour, minute),
		state.duration,
	);
} else {
	state.column = defaultColumn();
}

/**
 * Once the visitor changes what a shared link set up, drop the link's query so
 * a reload shows their own saved cities and clock instead of the link's.
 */
function leaveSharedLink(): void {
	if (!location.search) return;
	try {
		history.replaceState(history.state, "", location.pathname + location.hash);
	} catch {
		// Some sandboxed frames refuse; the link's state just wins on reload.
	}
}

function saveCities(): void {
	writeStorage(STORAGE_CITIES, JSON.stringify(state.cities));
	leaveSharedLink();
}

function plan(): Plan {
	return {
		cities: state.cities,
		date: state.date,
		start: selectedStart(),
		duration: state.duration,
		clock: state.clock,
	};
}

// --- Elements --------------------------------------------------------------

const rowsEl = byId("tzp-rows");
const overlapEl = byId("tzp-overlap");
const gridEl = byId("tzp-grid");
const scrollEl = byId("tzp-scroll");
const nowEl = byId("tzp-now");
const dateInput = byId<HTMLInputElement>("tzp-date");
const searchInput = byId<HTMLInputElement>("tzp-search");
const resultsEl = byId("tzp-results");
const toastEl = byId("tzp-toast");

// --- Rendering -------------------------------------------------------------

function isDaytime(zone: string, instant: number): boolean {
	const { hour } = zonedParts(instant, zone);
	return hour >= 6 && hour < 18;
}

function renderLabels(): void {
	const now = Date.now();
	for (const row of rowsEl.querySelectorAll<HTMLElement>(".tzp-row")) {
		const index = Number(row.dataset.index);
		const city = state.cities[index];
		if (!city) continue;
		const daytime = isDaytime(city.zone, now);
		const sunBtn = row.querySelector<HTMLButtonElement>(".tzp-label__sun");
		if (sunBtn) {
			sunBtn.replaceChildren(icon(daytime ? "sun" : "moon"));
			sunBtn.dataset.daytime = String(daytime);
		}
		const meta = row.querySelector(".tzp-label__meta");
		if (meta) {
			meta.replaceChildren(
				el("span", "tzp-label__time", formatTime(now, city.zone, state.clock)),
				el(
					"span",
					"tzp-label__offset",
					formatOffset(offsetMinutes(selectedStart(), city.zone)),
				),
			);
		}
	}
}

function renderGrid(): void {
	day = dayColumns(state.date, home().zone);
	state.column = clampStart(day, state.column, state.duration);
	gridEl.style.setProperty("--cols", String(day.count));
	byId("tzp-home-name").textContent = `${home().name}’s`;

	const rows = state.cities.map((city, index) => {
		const row = el("div", "tzp-row");
		row.dataset.index = String(index);
		if (index === 0) row.dataset.home = "true";

		const label = el("div", "tzp-label");
		const sun = el("button", "tzp-label__sun");
		sun.type = "button";
		sun.dataset.action = "home";
		sun.setAttribute("aria-pressed", String(index === 0));
		sun.setAttribute(
			"aria-label",
			index === 0 ? `${city.name} is home` : `Make ${city.name} home`,
		);
		sun.title = index === 0 ? "Home city" : "Make this city home";

		const text = el("div", "tzp-label__text");
		const name = el("span", "tzp-label__name");
		name.append(el("span", "tzp-label__city", city.name));
		if (index === 0) name.append(el("span", "tzp-label__home", "Home"));
		text.append(name, el("span", "tzp-label__meta"));
		label.append(sun, text);

		if (state.cities.length > 1) {
			const remove = el("button", "tzp-label__remove");
			remove.type = "button";
			remove.dataset.action = "remove";
			remove.setAttribute("aria-label", `Remove ${city.name}`);
			remove.append(icon("close"));
			label.append(remove);
		}

		const track = el("div", "tzp-track");
		track.setAttribute("aria-hidden", "true");
		for (const [column, cell] of rowCells(day, city.zone).entries()) {
			const node = el("div", "tzp-cell");
			node.dataset.col = String(column);
			node.dataset.period = cell.period;
			if (cell.newDay) node.dataset.newDay = "true";
			if (cell.minute) node.dataset.offHour = "true";
			const { main, sub } = cellLabel(cell, state.clock);
			node.append(
				el("span", "tzp-cell__main", main),
				el("span", "tzp-cell__sub", sub),
			);
			track.append(node);
		}

		row.append(label, track);
		return row;
	});
	rowsEl.replaceChildren(...rows);

	const counts = overlapCounts(day, zoneList());
	const best = new Set(bestColumns(counts));
	overlapEl.replaceChildren(
		...counts.map((count, column) => {
			const button = el("button", "tzp-count", String(count));
			button.type = "button";
			button.setAttribute("role", "radio");
			button.dataset.col = String(column);
			if (best.has(column)) button.dataset.best = "true";
			if (count === 0) button.dataset.empty = "true";
			const time = formatTime(
				columnStart(day, column),
				home().zone,
				state.clock,
			);
			button.setAttribute(
				"aria-label",
				`${time}, ${count} of ${state.cities.length} working${best.has(column) ? ", best hour" : ""}`,
			);
			return button;
		}),
	);

	renderLabels();
	renderSelection();
	renderNow();
}

function renderSelection(): void {
	const start = selectedStart();
	const zs = zoneList();
	gridEl.style.setProperty("--start", String(state.column));
	gridEl.style.setProperty(
		"--len",
		String((state.duration * MINUTE) / day.step),
	);

	for (const button of overlapEl.querySelectorAll<HTMLButtonElement>(
		".tzp-count",
	)) {
		const column = Number(button.dataset.col);
		const selected = column === state.column;
		button.setAttribute("aria-checked", String(selected));
		button.tabIndex = selected ? 0 : -1;
		button.dataset.inRange = String(
			column >= state.column &&
				column < state.column + (state.duration * MINUTE) / day.step,
		);
	}

	// Summary.
	const h = home();
	const end = start + state.duration * 60_000;
	byId("tzp-sum-time").replaceChildren(
		document.createTextNode(
			`${formatTime(start, h.zone, state.clock)} – ${formatTime(end, h.zone, state.clock)}`,
		),
		el("span", "tzp-summary__zone", `${h.name} time`),
	);
	byId("tzp-sum-date").textContent =
		`${formatDate(state.date)} · ${formatDuration(state.duration)}`;

	const statuses = state.cities.map((city) =>
		meetingStatus(start, state.duration, city.zone),
	);
	const score = scoreMeeting(start, state.duration, zs);
	byId("tzp-score-text").textContent = formatScore(score.working, score.total);
	byId("tzp-score-dots").replaceChildren(
		...statuses.map((status) => {
			const dot = el("span", "tzp-score__dot");
			dot.dataset.status = status;
			return dot;
		}),
	);

	byId("tzp-sum-cities").replaceChildren(
		...state.cities.map((city, index) => {
			const item = el("li", "tzp-city");
			const range = localRange(
				start,
				state.duration,
				city.zone,
				state.clock,
				state.date,
			);
			const name = el("span", "tzp-city__name", city.name);
			const time = el("span", "tzp-city__time", range.text);
			if (range.day) time.append(el("span", "tzp-city__day", range.day));
			const status = el("span", "tzp-status", STATUS_LABELS[statuses[index]]);
			status.dataset.status = statuses[index];
			item.append(name, time, status);
			return item;
		}),
	);

	const fit = betterFit(day, state.column, state.duration, zs);
	const fitEl = byId("tzp-fit");
	if (fit) {
		const fitStart = columnStart(day, fit.column);
		const fitEnd = fitStart + state.duration * 60_000;
		const text = el("p", "tzp-fit__text");
		text.append(
			el("strong", undefined, "Better fit: "),
			document.createTextNode(
				`${formatTime(fitStart, h.zone, state.clock)} – ${formatTime(fitEnd, h.zone, state.clock)} · ${formatScore(fit.score.working, fit.score.total)}`,
			),
		);
		const shell = el("gl-btn");
		shell.setAttribute("size", "sm");
		const button = el("button", undefined, "Switch");
		button.type = "button";
		button.addEventListener("click", () => {
			select(fit.column, true);
		});
		shell.append(button);
		fitEl.dataset.state = "better";
		fitEl.replaceChildren(text, shell);
	} else {
		fitEl.dataset.state = "best";
		fitEl.replaceChildren(
			el("p", "tzp-fit__text", "This is the best fit on this day."),
		);
	}
}

function renderNow(): void {
	const now = Date.now();
	const offset = (now - day.start) / day.step;
	const visible = offset >= 0 && offset < day.count;
	nowEl.hidden = !visible;
	if (visible) gridEl.style.setProperty("--now", String(offset));
}

function scrollToSelection(smooth: boolean): void {
	// Measure the hour buttons, not the capsule, which may still be sliding.
	const first = overlapEl.querySelector(`[data-col="${state.column}"]`);
	const last = overlapEl.querySelector(
		`[data-col="${Math.min(day.count - 1, state.column + Math.ceil((state.duration * MINUTE) / day.step) - 1)}"]`,
	);
	if (!first || !last) return;
	const left = first.getBoundingClientRect().left;
	const right = last.getBoundingClientRect().right;
	const capsule = { left, right, width: right - left };
	const scroller = scrollEl.getBoundingClientRect();
	const label =
		rowsEl.querySelector(".tzp-label")?.getBoundingClientRect().width ?? 0;
	const visibleLeft = scroller.left + label;
	if (capsule.left >= visibleLeft && capsule.right <= scroller.right) return;
	const target =
		scrollEl.scrollLeft +
		capsule.left -
		visibleLeft -
		(scroller.width - label - capsule.width) / 2;
	scrollEl.scrollTo({
		left: Math.max(0, target),
		behavior: smooth ? "smooth" : "auto",
	});
}

function syncControls(): void {
	dateInput.value = state.date;
	for (const button of document.querySelectorAll<HTMLButtonElement>(
		"[data-clock]",
	)) {
		button.setAttribute(
			"aria-pressed",
			String(button.dataset.clock === state.clock),
		);
	}
	for (const button of document.querySelectorAll<HTMLButtonElement>(
		"[data-duration]",
	)) {
		button.setAttribute(
			"aria-pressed",
			String(Number(button.dataset.duration) === state.duration),
		);
	}
}

// --- Actions ---------------------------------------------------------------

function select(column: number, scroll = false): void {
	state.column = clampStart(day, column, state.duration);
	renderSelection();
	renderLabels();
	if (scroll) scrollToSelection(true);
}

function setDate(date: DateKey): void {
	if (!isDateKey(date)) {
		// A cleared or partial date: put the current one back.
		syncControls();
		return;
	}
	// Keep the selected time on the home clock, even across a DST change.
	const { hour, minute } = zonedParts(selectedStart(), home().zone);
	state.date = date;
	day = dayColumns(state.date, home().zone);
	state.column = columnForTime(day, home().zone, hour, minute);
	syncControls();
	renderGrid();
}

function makeHome(index: number): void {
	if (index <= 0) return;
	const previousStart = selectedStart();
	const [city] = state.cities.splice(index, 1);
	state.cities.unshift(city);
	// Keep the same date on the new home's clock, and the same moment if it's on it.
	day = dayColumns(state.date, city.zone);
	const column = Math.round((previousStart - day.start) / day.step);
	state.column = column >= 0 && column < day.count ? column : defaultColumn();
	saveCities();
	renderGrid();
	scrollToSelection(true);
	rowsEl
		.querySelector<HTMLButtonElement>(".tzp-row[data-home] .tzp-label__sun")
		?.focus();
}

function removeCity(index: number): void {
	if (state.cities.length <= 1) return;
	const wasHome = index === 0;
	const previousStart = selectedStart();
	state.cities.splice(index, 1);
	if (wasHome) {
		day = dayColumns(state.date, home().zone);
		const column = Math.round((previousStart - day.start) / day.step);
		state.column = column >= 0 && column < day.count ? column : defaultColumn();
	}
	saveCities();
	renderGrid();
	const rows = rowsEl.querySelectorAll<HTMLElement>(".tzp-row");
	const next = rows[Math.min(index, rows.length - 1)];
	(
		next?.querySelector<HTMLButtonElement>(".tzp-label__remove") ?? searchInput
	).focus();
}

function addCity(city: City): void {
	if (state.cities.some((entry) => sameCity(entry, city))) return;
	if (state.cities.length >= MAX_CITIES) {
		showToast(`You can compare up to ${MAX_CITIES} cities.`);
		return;
	}
	state.cities.push({ name: city.name, zone: city.zone });
	saveCities();
	renderGrid();
	showToast(`Added ${city.name}.`);
}

let toastTimer = 0;
function showToast(message: string): void {
	toastEl.textContent = message;
	toastEl.dataset.visible = "true";
	window.clearTimeout(toastTimer);
	toastTimer = window.setTimeout(() => {
		toastEl.dataset.visible = "false";
	}, 2600);
}

async function copy(text: string, done: string): Promise<void> {
	try {
		await navigator.clipboard.writeText(text);
		showToast(done);
	} catch {
		showToast("Couldn’t copy. Your browser blocked the clipboard.");
	}
}

function downloadIcs(): void {
	const current = plan();
	const blob = new Blob([icsFile(current, Date.now())], {
		type: "text/calendar;charset=utf-8",
	});
	const url = URL.createObjectURL(blob);
	const link = el("a");
	link.href = url;
	link.download = icsFileName(current);
	document.body.append(link);
	link.click();
	link.remove();
	window.setTimeout(() => URL.revokeObjectURL(url), 1000);
	showToast("Calendar file downloaded.");
}

// --- Search ----------------------------------------------------------------

let results: SearchResult[] = [];
let activeResult = -1;

function renderResults(): void {
	const open = results.length > 0;
	resultsEl.hidden = !open;
	searchInput.setAttribute("aria-expanded", String(open));
	const now = Date.now();
	resultsEl.replaceChildren(
		...results.map((result, index) => {
			const option = el("div", "tzp-result");
			option.id = `tzp-result-${index}`;
			option.setAttribute("role", "option");
			option.setAttribute("aria-selected", String(index === activeResult));
			option.dataset.index = String(index);
			const text = el("span", "tzp-result__text");
			text.append(
				el("span", "tzp-result__name", result.name),
				el("span", "tzp-result__detail", result.detail),
			);
			option.append(
				text,
				el(
					"span",
					"tzp-result__time",
					`${formatTime(now, result.zone, state.clock)} · ${formatOffset(offsetMinutes(now, result.zone))}`,
				),
			);
			return option;
		}),
	);
	if (activeResult >= 0) {
		searchInput.setAttribute(
			"aria-activedescendant",
			`tzp-result-${activeResult}`,
		);
		resultsEl.children[activeResult]?.scrollIntoView({ block: "nearest" });
	} else {
		searchInput.removeAttribute("aria-activedescendant");
	}
}

function updateResults(): void {
	results = searchCities(searchInput.value, zones, state.cities);
	activeResult = results.length ? 0 : -1;
	renderResults();
}

function closeResults(): void {
	results = [];
	activeResult = -1;
	renderResults();
}

function chooseResult(index: number): void {
	const result = results[index];
	if (!result) return;
	addCity(result);
	searchInput.value = "";
	closeResults();
}

searchInput.addEventListener("input", updateResults);
searchInput.addEventListener("focus", () => {
	if (searchInput.value) updateResults();
});
searchInput.addEventListener("keydown", (event) => {
	if (event.key === "ArrowDown" || event.key === "ArrowUp") {
		if (!results.length) return;
		event.preventDefault();
		const step = event.key === "ArrowDown" ? 1 : -1;
		activeResult = (activeResult + step + results.length) % results.length;
		renderResults();
	} else if (event.key === "Enter") {
		if (activeResult >= 0) {
			event.preventDefault();
			chooseResult(activeResult);
		}
	} else if (event.key === "Escape") {
		if (results.length) {
			event.preventDefault();
			closeResults();
		} else {
			searchInput.value = "";
		}
	}
});
searchInput.addEventListener("blur", () => {
	// Let a click on an option land first.
	window.setTimeout(closeResults, 150);
});
resultsEl.addEventListener("mousedown", (event) => event.preventDefault());
resultsEl.addEventListener("click", (event) => {
	const option = (event.target as Element).closest<HTMLElement>("[data-index]");
	if (option) chooseResult(Number(option.dataset.index));
});

// --- Events ----------------------------------------------------------------

gridEl.addEventListener("click", (event) => {
	const target = event.target as Element;
	const action = target.closest<HTMLElement>("[data-action]");
	if (action) {
		const row = action.closest<HTMLElement>(".tzp-row");
		const index = Number(row?.dataset.index);
		if (action.dataset.action === "home") makeHome(index);
		else if (action.dataset.action === "remove") removeCity(index);
		return;
	}
	const cell = target.closest<HTMLElement>("[data-col]");
	if (cell) select(Number(cell.dataset.col));
});

overlapEl.addEventListener("keydown", (event) => {
	const moves: Record<string, number> = {
		ArrowLeft: state.column - 1,
		ArrowRight: state.column + 1,
		Home: 0,
		End: day.count - 1,
	};
	if (!(event.key in moves)) return;
	event.preventDefault();
	select(moves[event.key], true);
	overlapEl
		.querySelector<HTMLButtonElement>(`[data-col="${state.column}"]`)
		?.focus();
});

byId("tzp-prev").addEventListener("click", () =>
	setDate(addDays(state.date, -1)),
);
byId("tzp-next").addEventListener("click", () =>
	setDate(addDays(state.date, 1)),
);
byId("tzp-today").addEventListener("click", () => {
	setDate(dateKeyAt(Date.now(), home().zone));
	state.column = defaultColumn();
	renderSelection();
	renderLabels();
	scrollToSelection(true);
});
dateInput.addEventListener("change", () => setDate(dateInput.value));

for (const button of document.querySelectorAll<HTMLButtonElement>(
	"[data-clock]",
)) {
	button.addEventListener("click", () => {
		const clock = button.dataset.clock;
		if (clock !== "12h" && clock !== "24h") return;
		state.clock = clock;
		writeStorage(STORAGE_CLOCK, clock);
		leaveSharedLink();
		syncControls();
		renderGrid();
	});
}

for (const button of document.querySelectorAll<HTMLButtonElement>(
	"[data-duration]",
)) {
	button.addEventListener("click", () => {
		const duration = Number(button.dataset.duration);
		if (!isDuration(duration)) return;
		state.duration = duration;
		syncControls();
		select(state.column);
	});
}

byId("tzp-copy-text").addEventListener("click", () => {
	void copy(shareText(plan()), "Times copied.");
});
byId("tzp-copy-link").addEventListener("click", () => {
	void copy(shareUrl(location.href, plan()), "Link copied.");
});
byId("tzp-ics").addEventListener("click", downloadIcs);

// --- Start -----------------------------------------------------------------

syncControls();
renderGrid();
requestAnimationFrame(() => scrollToSelection(false));

window.setInterval(() => {
	renderLabels();
	renderNow();
}, 30_000);
