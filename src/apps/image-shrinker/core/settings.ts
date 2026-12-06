// Output settings, presets and the format helpers that go with them.

export type PresetId = "email" | "web" | "social" | "custom";
export type OutputFormat = "jpeg" | "webp" | "avif" | "png" | "same";
/** Longest side in pixels; `null` keeps the full size. */
export type MaxSide = 1080 | 1600 | 2048 | 3840 | null;

export interface Settings {
	maxSide: MaxSide;
	format: OutputFormat;
	quality: number;
	stripMetadata: boolean;
}

/** Which optional formats this browser's canvas can encode. */
export interface EncoderSupport {
	webp: boolean;
	avif: boolean;
}

interface Preset {
	label: string;
	maxSide: MaxSide;
	format: OutputFormat;
	quality: number;
}

export const PRESETS: Record<Exclude<PresetId, "custom">, Preset> = {
	email: { label: "Email", maxSide: 1600, format: "jpeg", quality: 75 },
	web: { label: "Web", maxSide: 2048, format: "webp", quality: 80 },
	social: { label: "Social", maxSide: 1080, format: "jpeg", quality: 85 },
};

export const PRESET_IDS = Object.keys(PRESETS) as Exclude<PresetId, "custom">[];

export const SIZE_OPTIONS: { value: MaxSide; label: string }[] = [
	{ value: 1080, label: "1080" },
	{ value: 1600, label: "1600" },
	{ value: 2048, label: "2048" },
	{ value: 3840, label: "4K" },
	{ value: null, label: "Full" },
];

export const FORMAT_OPTIONS: { value: OutputFormat; label: string }[] = [
	{ value: "jpeg", label: "JPEG" },
	{ value: "webp", label: "WebP" },
	{ value: "avif", label: "AVIF" },
	{ value: "png", label: "PNG" },
	{ value: "same", label: "Same" },
];

export const FORMAT_NOTES: Record<OutputFormat, string> = {
	jpeg: "Opens everywhere. The safe choice for photos; no transparency.",
	webp: "Smaller than JPEG at the same quality. Opens in modern browsers and apps.",
	avif: "Smallest files, but slower to save and newer apps only.",
	png: "Lossless, so files stay large. Best for screenshots; ignores quality.",
	same: "Keeps each photo's format. HEIC photos are saved as JPEG.",
};

export const QUALITY_MIN = 40;
export const QUALITY_MAX = 100;

export const DEFAULT_SETTINGS: Settings = {
	maxSide: PRESETS.email.maxSide,
	format: PRESETS.email.format,
	quality: PRESETS.email.quality,
	stripMetadata: true,
};

export function clampQuality(value: number): number {
	if (!Number.isFinite(value)) return PRESETS.email.quality;
	return Math.min(QUALITY_MAX, Math.max(QUALITY_MIN, Math.round(value)));
}

/** Whether `format` can be offered in this browser. */
export function isFormatAvailable(
	format: OutputFormat,
	support: EncoderSupport,
): boolean {
	if (format === "webp") return support.webp;
	if (format === "avif") return support.avif;
	return true;
}

/**
 * Settings for a preset. When the browser can't encode the preset's format
 * (Safari can't write WebP), it falls back to JPEG.
 */
export function applyPreset(
	current: Settings,
	id: Exclude<PresetId, "custom">,
	support: EncoderSupport,
): Settings {
	const preset = PRESETS[id];
	const format = isFormatAvailable(preset.format, support)
		? preset.format
		: "jpeg";
	return {
		...current,
		maxSide: preset.maxSide,
		format,
		quality: preset.quality,
	};
}

/**
 * The preset these settings match, or "custom". The metadata switch isn't part
 * of a preset. A preset whose format fell back to JPEG still matches.
 */
export function matchPreset(
	settings: Settings,
	support: EncoderSupport,
): PresetId {
	for (const id of PRESET_IDS) {
		const preset = applyPreset(settings, id, support);
		if (
			preset.maxSide === settings.maxSide &&
			preset.format === settings.format &&
			preset.quality === settings.quality
		) {
			return id;
		}
	}
	return "custom";
}

const FORMAT_MIME: Record<Exclude<OutputFormat, "same">, string> = {
	jpeg: "image/jpeg",
	webp: "image/webp",
	avif: "image/avif",
	png: "image/png",
};

/**
 * The MIME type to encode to. "Same" keeps JPEG, PNG and WebP (when the
 * browser can write it) and turns everything else, like HEIC, into JPEG.
 */
export function outputMime(
	format: OutputFormat,
	inputMime: string,
	support: EncoderSupport,
): string {
	if (format !== "same") return FORMAT_MIME[format];
	if (inputMime === "image/png") return "image/png";
	if (inputMime === "image/webp" && support.webp) return "image/webp";
	return "image/jpeg";
}

/** PNG is lossless, so the quality slider doesn't apply to it. */
export function usesQuality(mime: string): boolean {
	return mime !== "image/png";
}

const EXTENSIONS: Record<string, string> = {
	"image/jpeg": "jpg",
	"image/webp": "webp",
	"image/avif": "avif",
	"image/png": "png",
};

export function extensionFor(mime: string): string {
	return EXTENSIONS[mime] ?? "img";
}

export function formatLabel(mime: string): string {
	return extensionFor(mime) === "jpg"
		? "JPEG"
		: extensionFor(mime).toUpperCase();
}

/** `IMG_0042.HEIC` → `IMG_0042.jpg`. */
export function outputFileName(originalName: string, mime: string): string {
	const base = originalName.replace(/\.[^./\\]+$/, "").trim() || "photo";
	return `${base}.${extensionFor(mime)}`;
}

/**
 * Whether to hand back the original file instead of the new one: when the new
 * file is no smaller and the size and format didn't change. Re-encoding an
 * already tight PNG can make it bigger.
 *
 * Only when metadata is being kept. When it's being removed the new file is
 * always used, even if it's bigger: files can hide data in places no scan
 * here would catch (unknown chunks, trailers after the image, HEIC items),
 * and re-encoding is the one way to be sure none of it survives. An original
 * with EXIF also goes through the encoder, so its Orientation tag matches the
 * upright pixels.
 */
export function shouldKeepOriginal(input: {
	inputMime: string;
	outputMime: string;
	inputBytes: number;
	outputBytes: number;
	resized: boolean;
	stripMetadata: boolean;
	hasExif: boolean;
}): boolean {
	return (
		!input.stripMetadata &&
		!input.hasExif &&
		!input.resized &&
		input.inputMime === input.outputMime &&
		input.outputBytes >= input.inputBytes
	);
}
