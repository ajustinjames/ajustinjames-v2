import "./style.css";

import {
	cameraLabel,
	detectImageKind,
	type ExifFields,
	findExif,
	formatExifDate,
	formatGps,
	mimeForKind,
	parseExif,
	serialLabel,
	tiffExtent,
	withUprightOrientation,
} from "./core/exif.ts";
import {
	type HiddenDataKey,
	hiddenDataKeys,
	mergeFields,
	parseXmp,
	scanMetadata,
} from "./core/metadata.ts";
import {
	applyPreset,
	clampQuality,
	DEFAULT_SETTINGS,
	type EncoderSupport,
	FORMAT_NOTES,
	formatLabel,
	isFormatAvailable,
	type MaxSide,
	matchPreset,
	type OutputFormat,
	outputFileName,
	outputMime,
	type PresetId,
	type Settings,
	shouldKeepOriginal,
} from "./core/settings.ts";
import {
	formatBytes,
	formatDimensions,
	percentSaved,
	savingsLabel,
} from "./core/size.ts";
import { createZip, uniqueNames } from "./core/zip.ts";
import { canEncode } from "./encode.ts";
import { Processor } from "./processor.ts";

function byId<T extends HTMLElement = HTMLElement>(id: string): T {
	const node = document.getElementById(id);
	if (!node) throw new Error(`Missing #${id}`);
	return node as T;
}

const root = byId("main-content");
const backdrop = byId("backdrop");
const fileInput = byId<HTMLInputElement>("file-input");
const dropOverlay = byId("drop-overlay");
const notice = byId("notice");
const status = byId("status");

const preview = byId("preview");
const compare = byId("compare");
const beforeImg = byId<HTMLImageElement>("before-img");
const afterImg = byId<HTMLImageElement>("after-img");
const beforeSize = byId("before-size");
const afterSize = byId("after-size");
const compareMessage = byId("compare-message");
const compareRange = byId<HTMLInputElement>("compare-range");
const previewCaption = byId("preview-caption");

const formatNote = byId("format-note");
const qualityInput = byId<HTMLInputElement>("quality");
const qualityValue = byId<HTMLOutputElement>("quality-value");
const stripInput = byId<HTMLInputElement>("strip");
const stripNote = byId("strip-note");

const hiddenData = byId("hidden-data");
const hiddenDataEmpty = byId("hidden-data-empty");

const photosSection = byId("photos");
const photoList = byId<HTMLUListElement>("photo-list");
const rowTemplate = byId<HTMLTemplateElement>("row-template");
const clearButton = byId<HTMLButtonElement>("clear");

const totalSection = byId("total");
const totalBefore = byId("total-before");
const totalAfter = byId("total-after");
const totalSaved = byId("total-saved");
const downloadAll = byId<HTMLButtonElement>("download-all");

interface PhotoResult {
	blob: Blob;
	url: string;
	name: string;
	width: number;
	height: number;
	metadataKept: boolean;
	/** The original file was handed back unchanged. */
	keptOriginal: boolean;
}

interface Photo {
	id: string;
	file: File;
	name: string;
	inputMime: string;
	isHeic: boolean;
	originalUrl: string;
	/** What the panel shows: EXIF, with XMP filling the gaps. */
	fields: ExifFields;
	/** Panel items found in EXIF, the only block written back when kept. */
	exifKeys: Set<HiddenDataKey>;
	/** Any EXIF, XMP, IPTC or text metadata at all. */
	hasMetadata: boolean;
	/** Upright EXIF to write back when metadata is kept. */
	tiff: Uint8Array | null;
	srcWidth: number | null;
	srcHeight: number | null;
	/** The worker couldn't decode it, so the page decodes it first. */
	decodeOnPage: boolean;
	thumbUrl: string | null;
	state: "working" | "done" | "error";
	error: string | null;
	job: number;
	result: PhotoResult | null;
	row: HTMLLIElement;
	removed: boolean;
}

const processor = new Processor();
const photos: Photo[] = [];
let selected: Photo | null = null;
let nextId = 1;

let support: EncoderSupport = { webp: false, avif: false };
let settings: Settings = { ...DEFAULT_SETTINGS };
let preset: PresetId = "email";

// ---------------------------------------------------------------------------
// Settings

function radios(name: string): HTMLInputElement[] {
	return [...root.querySelectorAll<HTMLInputElement>(`input[name="${name}"]`)];
}

function sizeValue(maxSide: MaxSide): string {
	return maxSide === null ? "full" : String(maxSide);
}

function syncControls(): void {
	for (const input of radios("preset")) input.checked = input.value === preset;
	for (const input of radios("size")) {
		input.checked = input.value === sizeValue(settings.maxSide);
	}
	for (const input of radios("format")) {
		input.checked = input.value === settings.format;
	}
	formatNote.textContent = FORMAT_NOTES[settings.format];
	qualityInput.value = String(settings.quality);
	const lossless = settings.format === "png";
	qualityInput.disabled = lossless;
	qualityValue.textContent = lossless ? "Lossless" : String(settings.quality);
	stripInput.checked = settings.stripMetadata;
	stripInput.setAttribute("aria-checked", String(settings.stripMetadata));

	const keepImpossible = !settings.stripMetadata && settings.format === "avif";
	stripNote.hidden = !keepImpossible;
	stripNote.textContent = keepImpossible
		? "AVIF files can't carry this data here, so it's removed anyway."
		: "";
}

function updateSettings(next: Settings, nextPreset: PresetId): void {
	settings = next;
	preset = nextPreset;
	syncControls();
	for (const photo of photos) void process(photo);
	if (selected) renderHiddenData(selected);
}

for (const input of radios("preset")) {
	input.addEventListener("change", () => {
		const id = input.value as PresetId;
		if (id === "custom") {
			preset = "custom";
			return;
		}
		updateSettings(applyPreset(settings, id, support), id);
	});
}

for (const input of radios("size")) {
	input.addEventListener("change", () => {
		const maxSide = (
			input.value === "full" ? null : Number(input.value)
		) as MaxSide;
		updateSettings({ ...settings, maxSide }, "custom");
	});
}

for (const input of radios("format")) {
	input.addEventListener("change", () => {
		updateSettings(
			{ ...settings, format: input.value as OutputFormat },
			"custom",
		);
	});
}

let qualityTimer: number | undefined;
qualityInput.addEventListener("input", () => {
	const quality = clampQuality(Number(qualityInput.value));
	qualityValue.textContent = String(quality);
	preset = "custom";
	for (const input of radios("preset"))
		input.checked = input.value === "custom";
	window.clearTimeout(qualityTimer);
	qualityTimer = window.setTimeout(() => {
		updateSettings({ ...settings, quality }, "custom");
	}, 250);
});

stripInput.addEventListener("change", () => {
	updateSettings({ ...settings, stripMetadata: stripInput.checked }, preset);
});

async function detectSupport(): Promise<void> {
	const [webp, avif] = await Promise.all([
		canEncode("image/webp"),
		canEncode("image/avif"),
	]);
	support = { webp, avif };
	for (const label of root.querySelectorAll<HTMLElement>("[data-format]")) {
		const format = label.dataset.format as OutputFormat;
		label.hidden = !isFormatAvailable(format, support);
	}
	if (!isFormatAvailable(settings.format, support)) {
		settings = { ...settings, format: "jpeg" };
	}
	preset = matchPreset(settings, support);
	syncControls();
}

// ---------------------------------------------------------------------------
// Adding photos

const ACCEPTED = new Set(["jpeg", "png", "webp", "heic", "avif"]);

function showNotice(message: string | null): void {
	notice.hidden = !message;
	notice.textContent = message ?? "";
}

function readMetadata(bytes: Uint8Array): {
	fields: ExifFields;
	exifKeys: Set<HiddenDataKey>;
	hasMetadata: boolean;
	tiff: Uint8Array | null;
} {
	const scan = scanMetadata(bytes);
	const xmpFields = scan.xmp ? parseXmp(scan.xmp) : {};
	const location = findExif(bytes);
	let exifFields: ExifFields = {};
	let tiff: Uint8Array | null = null;
	if (location) {
		const block = bytes.subarray(
			location.offset,
			location.offset + location.length,
		);
		const trimmed = block.slice(0, tiffExtent(block));
		exifFields = parseExif(trimmed);
		tiff = withUprightOrientation(trimmed);
	}
	return {
		fields: mergeFields(exifFields, xmpFields),
		exifKeys: hiddenDataKeys(exifFields),
		hasMetadata: scan.hasMetadata || tiff !== null,
		tiff,
	};
}

async function addFiles(files: File[]): Promise<void> {
	const skipped: string[] = [];
	const added: Photo[] = [];
	for (const file of files) {
		const bytes = new Uint8Array(await file.arrayBuffer());
		const kind = detectImageKind(bytes);
		if (!kind || !ACCEPTED.has(kind)) {
			skipped.push(file.name || "A pasted file");
			continue;
		}
		const { fields, exifKeys, hasMetadata, tiff } = readMetadata(bytes);
		const number = nextId++;
		const photo: Photo = {
			id: `photo-${number}`,
			file,
			name:
				file.name || `pasted-photo-${number}.${kind === "jpeg" ? "jpg" : kind}`,
			inputMime: mimeForKind(kind),
			isHeic: kind === "heic",
			originalUrl: URL.createObjectURL(file),
			fields,
			exifKeys,
			hasMetadata,
			tiff,
			srcWidth: null,
			srcHeight: null,
			decodeOnPage: false,
			thumbUrl: null,
			state: "working",
			error: null,
			job: 0,
			result: null,
			row: createRow(),
			removed: false,
		};
		photo.row.dataset.id = photo.id;
		photos.push(photo);
		photoList.append(photo.row);
		added.push(photo);
	}

	showNotice(
		skipped.length
			? `${skipped.join(", ")} ${skipped.length === 1 ? "isn't a" : "aren't"} JPEG, PNG, WebP or HEIC ${skipped.length === 1 ? "photo" : "photos"}, so ${skipped.length === 1 ? "it was" : "they were"} skipped.`
			: null,
	);
	if (!added.length) return;

	root.dataset.empty = "false";
	photosSection.hidden = false;
	totalSection.hidden = false;
	byId("dropzone").hidden = true;
	if (!selected) select(added[0]);
	for (const photo of added) void process(photo);
	updateTotal();
}

fileInput.addEventListener("change", () => {
	const files = [...(fileInput.files ?? [])];
	fileInput.value = "";
	if (files.length) void addFiles(files);
});

for (const button of root.querySelectorAll<HTMLButtonElement>(
	'[data-action="choose"]',
)) {
	button.addEventListener("click", () => fileInput.click());
}

document.addEventListener("paste", (event) => {
	const files = [...(event.clipboardData?.files ?? [])].filter((file) =>
		file.type.startsWith("image/"),
	);
	if (!files.length) return;
	event.preventDefault();
	void addFiles(files);
});

let dragDepth = 0;
const hasFiles = (event: DragEvent) =>
	event.dataTransfer?.types.includes("Files") ?? false;

root.addEventListener("dragenter", (event) => {
	if (!hasFiles(event)) return;
	event.preventDefault();
	dragDepth += 1;
	dropOverlay.hidden = false;
});
root.addEventListener("dragover", (event) => {
	if (!hasFiles(event)) return;
	event.preventDefault();
	if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
});
root.addEventListener("dragleave", () => {
	dragDepth = Math.max(0, dragDepth - 1);
	if (dragDepth === 0) dropOverlay.hidden = true;
});
root.addEventListener("drop", (event) => {
	if (!hasFiles(event)) return;
	event.preventDefault();
	dragDepth = 0;
	dropOverlay.hidden = true;
	void addFiles([...(event.dataTransfer?.files ?? [])]);
});

// ---------------------------------------------------------------------------
// Processing

async function decodeOnPage(file: File): Promise<ImageBitmap | null> {
	try {
		return await createImageBitmap(file, { imageOrientation: "from-image" });
	} catch {
		// Safari can show HEIC in an <img> even where createImageBitmap can't.
	}
	const url = URL.createObjectURL(file);
	try {
		const image = new Image();
		image.src = url;
		await image.decode();
		return await createImageBitmap(image);
	} catch {
		return null;
	} finally {
		URL.revokeObjectURL(url);
	}
}

function errorMessage(photo: Photo, reason: "decode" | "encode"): string {
	if (reason === "decode") {
		return photo.isHeic
			? "This browser can't open HEIC photos. Try Safari on a Mac, iPhone or iPad, or save the photo as JPEG first."
			: "This photo couldn't be opened. The file may be damaged.";
	}
	const mime = outputMime(settings.format, photo.inputMime, support);
	return `This browser couldn't save it as ${formatLabel(mime)}. Try another format.`;
}

async function process(photo: Photo): Promise<void> {
	const job = ++photo.job;
	photo.state = "working";
	renderRow(photo);
	updateTotal();

	const mime = outputMime(settings.format, photo.inputMime, support);
	const request = {
		id: photo.id,
		job,
		maxSide: settings.maxSide,
		mime,
		quality: settings.quality,
		exif: settings.stripMetadata ? null : photo.tiff,
		wantThumb: !photo.thumbUrl,
	};

	const stale = () => job !== photo.job || photo.removed;
	// The photo is decoded only when its turn in the queue comes.
	const run = (onPage: boolean) =>
		processor.run(photo.id, async () => {
			if (stale()) return null;
			const source = onPage ? await decodeOnPage(photo.file) : photo.file;
			if (!source)
				return { id: photo.id, job, ok: false, reason: "decode" } as const;
			if (stale()) {
				if (source instanceof ImageBitmap) source.close();
				return null;
			}
			return { ...request, source };
		});

	let result = await run(photo.decodeOnPage);
	if (
		result &&
		!result.ok &&
		result.reason === "decode" &&
		!photo.decodeOnPage
	) {
		photo.decodeOnPage = true;
		result = await run(true);
	}
	if (!result || job !== photo.job || photo.removed) return;

	if (result.ok) {
		if (photo.result) URL.revokeObjectURL(photo.result.url);
		const keepOriginal = shouldKeepOriginal({
			inputMime: photo.inputMime,
			outputMime: mime,
			inputBytes: photo.file.size,
			outputBytes: result.blob.size,
			resized:
				result.width !== result.srcWidth || result.height !== result.srcHeight,
			stripMetadata: settings.stripMetadata,
			hasExif: photo.tiff !== null,
			hasMetadata: photo.hasMetadata,
		});
		const blob = keepOriginal ? photo.file : result.blob;
		photo.result = {
			blob,
			url: URL.createObjectURL(blob),
			name: outputFileName(photo.name, mime),
			width: result.width,
			height: result.height,
			metadataKept: result.metadataKept,
			keptOriginal: keepOriginal,
		};
		photo.srcWidth = result.srcWidth;
		photo.srcHeight = result.srcHeight;
		if (result.thumb && !photo.thumbUrl) {
			photo.thumbUrl = URL.createObjectURL(result.thumb);
		}
		photo.state = "done";
		photo.error = null;
	} else {
		photo.state = "error";
		photo.error = errorMessage(photo, result.reason);
		if (photo.result) URL.revokeObjectURL(photo.result.url);
		photo.result = null;
		if (photo.isHeic && result.reason === "decode") showNotice(photo.error);
	}

	renderRow(photo);
	if (photo === selected) renderSelected();
	updateTotal();
	if (!processor.busy) announce();
}

// ---------------------------------------------------------------------------
// Rendering

/** Which of the panel's items end up in the new file. */
function keptItems(photo: Photo): Set<HiddenDataKey> {
	const none = new Set<HiddenDataKey>();
	if (photo.state === "done" && photo.result) {
		// An original handed back keeps everything in it. With the switch on,
		// that only happens to files with no metadata.
		if (photo.result.keptOriginal) return hiddenDataKeys(photo.fields);
		return photo.result.metadataKept ? photo.exifKeys : none;
	}
	const mime = outputMime(settings.format, photo.inputMime, support);
	return !settings.stripMetadata && mime !== "image/avif"
		? photo.exifKeys
		: none;
}

function setPill(
	pill: HTMLElement,
	text: string,
	tone: "good" | "warn" | "neutral",
): void {
	pill.textContent = text;
	pill.className = pill.className.replace(/\bpill--\w+/g, "").trim();
	pill.classList.add(`pill--${tone}`);
}

function createRow(): HTMLLIElement {
	const fragment = rowTemplate.content.cloneNode(true) as DocumentFragment;
	const row = fragment.querySelector("li") as HTMLLIElement;
	const photoFor = () => photos.find((entry) => entry.row === row);
	row.querySelector(".photo-row__select")?.addEventListener("click", () => {
		const photo = photoFor();
		if (photo) select(photo);
	});
	row.querySelector(".photo-row__download")?.addEventListener("click", () => {
		const result = photoFor()?.result;
		if (result) saveFile(result.url, result.name);
	});
	return row;
}

function part<T extends HTMLElement = HTMLElement>(
	row: HTMLElement,
	selector: string,
): T {
	return row.querySelector(selector) as T;
}

function renderRow(photo: Photo): void {
	const { row, result } = photo;
	row.dataset.state = photo.state;
	part(row, ".photo-row__name").textContent = photo.name;
	const thumb = part<HTMLImageElement>(row, ".photo-row__thumb img");
	if (photo.thumbUrl && thumb.src !== photo.thumbUrl)
		thumb.src = photo.thumbUrl;
	thumb.hidden = !photo.thumbUrl;

	const dims = part(row, ".photo-row__dims");
	const bytes = part(row, ".photo-row__bytes");
	const saved = part(row, ".photo-row__saved");
	const meta = part(row, ".photo-row__meta");
	const download = part<HTMLButtonElement>(row, ".photo-row__download");

	if (photo.state === "error") {
		dims.textContent = photo.error ?? "";
		bytes.textContent = formatBytes(photo.file.size);
		saved.textContent = "";
		meta.hidden = true;
	} else {
		dims.textContent =
			photo.srcWidth && photo.srcHeight && result
				? `${formatDimensions({ width: photo.srcWidth, height: photo.srcHeight })} → ${formatDimensions(result)}`
				: "Reading…";
		bytes.textContent = result
			? `${formatBytes(photo.file.size)} → ${formatBytes(result.blob.size)}`
			: formatBytes(photo.file.size);
		saved.textContent =
			photo.state === "working"
				? "Shrinking…"
				: result
					? savingsLabel(photo.file.size, result.blob.size)
					: "";
		saved.classList.toggle(
			"is-larger",
			Boolean(result && percentSaved(photo.file.size, result.blob.size) < 0),
		);
		meta.hidden = false;
		const found = hiddenDataKeys(photo.fields);
		const kept = keptItems(photo);
		if (!found.size) setPill(meta, "No data found", "neutral");
		else if (kept.size === found.size) setPill(meta, "Data kept", "warn");
		else if (kept.size) setPill(meta, "Some data kept", "warn");
		else setPill(meta, "Data removed", "good");
	}

	download.disabled = !(photo.state === "done" && result);
	part(download, ".visually-hidden").textContent =
		`Download ${result?.name ?? photo.name}`;
}

function select(photo: Photo): void {
	selected = photo;
	for (const entry of photos) {
		part(entry.row, ".photo-row__select").setAttribute(
			"aria-pressed",
			String(entry === photo),
		);
		entry.row.classList.toggle("is-selected", entry === photo);
	}
	renderSelected();
}

function setImage(image: HTMLImageElement, url: string | null): void {
	if (!url) {
		image.removeAttribute("src");
		image.hidden = true;
		return;
	}
	image.hidden = false;
	if (image.getAttribute("src") !== url) image.src = url;
}

function renderSelected(): void {
	const photo = selected;
	preview.hidden = !photo;
	if (!photo) {
		backdrop.style.backgroundImage = "";
		hiddenData.hidden = true;
		hiddenDataEmpty.hidden = false;
		return;
	}

	backdrop.style.backgroundImage = photo.thumbUrl
		? `url("${photo.thumbUrl}")`
		: "";

	const failed = photo.state === "error";
	compareMessage.hidden = !failed;
	compareMessage.textContent = failed ? (photo.error ?? "") : "";
	compare.dataset.state = photo.state;
	setImage(beforeImg, failed ? null : photo.originalUrl);
	setImage(afterImg, failed ? null : (photo.result?.url ?? null));
	beforeImg.alt = `${photo.name}, original`;
	afterImg.alt = `${photo.name}, shrunk`;
	if (photo.srcWidth && photo.srcHeight) {
		compare.style.aspectRatio = `${photo.srcWidth} / ${photo.srcHeight}`;
	}
	beforeSize.textContent = formatBytes(photo.file.size);
	afterSize.textContent =
		photo.state === "working" || !photo.result
			? "…"
			: formatBytes(photo.result.blob.size);

	const result = photo.result;
	previewCaption.textContent =
		result && photo.srcWidth && photo.srcHeight
			? `${photo.name} · ${formatDimensions({ width: photo.srcWidth, height: photo.srcHeight })} → ${formatDimensions(result)} · ${savingsLabel(photo.file.size, result.blob.size)}`
			: photo.name;

	renderHiddenData(photo);
}

function renderHiddenData(photo: Photo): void {
	hiddenData.hidden = false;
	hiddenDataEmpty.hidden = true;
	const { fields } = photo;
	const values: Record<string, string | undefined> = {
		location: fields.gps ? formatGps(fields.gps) : undefined,
		camera: cameraLabel(fields),
		serial: serialLabel(fields),
		date: fields.dateTaken ? formatExifDate(fields.dateTaken) : undefined,
	};
	const kept = keptItems(photo);
	for (const item of hiddenData.querySelectorAll<HTMLElement>("[data-key]")) {
		const key = item.dataset.key as HiddenDataKey;
		const value = values[key];
		const valueNode = part(item, '[data-role="value"]');
		const pill = part(item, '[data-role="status"]');
		valueNode.textContent = value ?? "Not in this photo";
		item.classList.toggle("is-missing", !value);
		pill.hidden = !value;
		if (value) {
			if (kept.has(key)) setPill(pill, "Kept", "warn");
			else setPill(pill, "Removed", "good");
		}
	}
}

compareRange.addEventListener("input", () => {
	compare.style.setProperty("--split", `${compareRange.value}%`);
});

function totals() {
	let before = 0;
	let after = 0;
	let ready = 0;
	for (const photo of photos) {
		if (photo.state !== "done" || !photo.result) continue;
		before += photo.file.size;
		after += photo.result.blob.size;
		ready += 1;
	}
	return { before, after, ready };
}

function updateTotal(): void {
	const { before, after, ready } = totals();
	totalBefore.textContent = formatBytes(before);
	totalAfter.textContent = ready ? formatBytes(after) : "…";
	totalSaved.textContent = ready ? savingsLabel(before, after) : "";
	totalSaved.hidden = !ready;
	totalSaved.classList.toggle("pill--good", percentSaved(before, after) > 0);
	totalSaved.classList.toggle(
		"pill--neutral",
		percentSaved(before, after) <= 0,
	);
	const busy = photos.some((photo) => photo.state === "working");
	downloadAll.disabled = busy || ready === 0;
	part(downloadAll, "span").textContent = busy
		? "Shrinking…"
		: `Download All${ready > 1 ? ` (${ready})` : ""}`;
}

function announce(): void {
	const { before, after, ready } = totals();
	const failed = photos.filter((photo) => photo.state === "error").length;
	const parts = [];
	if (ready) {
		parts.push(
			`${ready} ${ready === 1 ? "photo" : "photos"} ready: ${formatBytes(before)} to ${formatBytes(after)}, ${savingsLabel(before, after)}.`,
		);
	}
	if (failed) parts.push(`${failed} couldn't be shrunk.`);
	status.textContent = parts.join(" ");
}

// ---------------------------------------------------------------------------
// Downloads and clearing

function saveFile(url: string, name: string): void {
	const link = document.createElement("a");
	link.href = url;
	link.download = name;
	link.hidden = true;
	document.body.append(link);
	link.click();
	link.remove();
}

downloadAll.addEventListener("click", async () => {
	const ready = photos.filter(
		(photo) => photo.state === "done" && photo.result,
	);
	if (!ready.length) return;
	downloadAll.disabled = true;
	try {
		const names = uniqueNames(
			ready.map((photo) => photo.result?.name ?? photo.name),
		);
		const now = new Date();
		const entries = await Promise.all(
			ready.map(async (photo, i) => ({
				name: names[i],
				data: new Uint8Array(
					await (photo.result as PhotoResult).blob.arrayBuffer(),
				),
				date: now,
			})),
		);
		const zip = new Blob([createZip(entries) as Uint8Array<ArrayBuffer>], {
			type: "application/zip",
		});
		const url = URL.createObjectURL(zip);
		saveFile(url, "photo-trim.zip");
		window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
	} catch (error) {
		showNotice(
			error instanceof Error ? error.message : "The zip couldn't be made.",
		);
	} finally {
		updateTotal();
	}
});

clearButton.addEventListener("click", () => {
	for (const photo of photos) {
		photo.removed = true;
		processor.cancel(photo.id);
		URL.revokeObjectURL(photo.originalUrl);
		if (photo.thumbUrl) URL.revokeObjectURL(photo.thumbUrl);
		if (photo.result) URL.revokeObjectURL(photo.result.url);
		photo.row.remove();
	}
	photos.length = 0;
	selected = null;
	root.dataset.empty = "true";
	photosSection.hidden = true;
	totalSection.hidden = true;
	byId("dropzone").hidden = false;
	setImage(beforeImg, null);
	setImage(afterImg, null);
	compare.style.removeProperty("aspect-ratio");
	showNotice(null);
	status.textContent = "Cleared.";
	renderSelected();
	part<HTMLButtonElement>(byId("dropzone"), "button").focus();
});

syncControls();
void detectSupport();
