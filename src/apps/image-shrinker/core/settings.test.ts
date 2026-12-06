import { describe, expect, it } from "vitest";
import {
	applyPreset,
	clampQuality,
	DEFAULT_SETTINGS,
	type EncoderSupport,
	formatLabel,
	isFormatAvailable,
	matchPreset,
	outputFileName,
	outputMime,
	type Settings,
	shouldKeepOriginal,
	usesQuality,
} from "./settings.ts";

const full: EncoderSupport = { webp: true, avif: true };
const safari: EncoderSupport = { webp: false, avif: false };

describe("presets", () => {
	it("applies each preset's size, format and quality", () => {
		expect(applyPreset(DEFAULT_SETTINGS, "email", full)).toMatchObject({
			maxSide: 1600,
			format: "jpeg",
			quality: 75,
		});
		expect(applyPreset(DEFAULT_SETTINGS, "web", full)).toMatchObject({
			maxSide: 2048,
			format: "webp",
			quality: 80,
		});
		expect(applyPreset(DEFAULT_SETTINGS, "social", full)).toMatchObject({
			maxSide: 1080,
			format: "jpeg",
			quality: 85,
		});
	});

	it("keeps the metadata switch when applying a preset", () => {
		const settings = { ...DEFAULT_SETTINGS, stripMetadata: false };
		expect(applyPreset(settings, "web", full).stripMetadata).toBe(false);
	});

	it("falls back to JPEG when the browser can't write WebP", () => {
		expect(applyPreset(DEFAULT_SETTINGS, "web", safari).format).toBe("jpeg");
		expect(
			matchPreset(applyPreset(DEFAULT_SETTINGS, "web", safari), safari),
		).toBe("web");
	});

	it("starts on Email", () => {
		expect(matchPreset(DEFAULT_SETTINGS, full)).toBe("email");
	});

	it("switches to Custom when any setting changes", () => {
		const email = applyPreset(DEFAULT_SETTINGS, "email", full);
		const changes: Partial<Settings>[] = [
			{ quality: 76 },
			{ maxSide: 2048 },
			{ maxSide: null },
			{ format: "png" },
		];
		for (const change of changes) {
			expect(matchPreset({ ...email, ...change }, full)).toBe("custom");
		}
	});

	it("ignores the metadata switch when matching", () => {
		expect(
			matchPreset({ ...DEFAULT_SETTINGS, stripMetadata: false }, full),
		).toBe("email");
	});
});

describe("formats", () => {
	it("only offers WebP and AVIF when the browser can encode them", () => {
		expect(isFormatAvailable("avif", safari)).toBe(false);
		expect(isFormatAvailable("avif", full)).toBe(true);
		expect(isFormatAvailable("jpeg", safari)).toBe(true);
	});

	it("maps Same to the input's format, and HEIC to JPEG", () => {
		expect(outputMime("same", "image/png", full)).toBe("image/png");
		expect(outputMime("same", "image/jpeg", full)).toBe("image/jpeg");
		expect(outputMime("same", "image/webp", full)).toBe("image/webp");
		expect(outputMime("same", "image/webp", safari)).toBe("image/jpeg");
		expect(outputMime("same", "image/heic", full)).toBe("image/jpeg");
	});

	it("uses the chosen format otherwise", () => {
		expect(outputMime("avif", "image/png", full)).toBe("image/avif");
		expect(outputMime("jpeg", "image/heic", full)).toBe("image/jpeg");
	});

	it("skips quality for PNG", () => {
		expect(usesQuality("image/png")).toBe(false);
		expect(usesQuality("image/webp")).toBe(true);
	});

	it("labels formats", () => {
		expect(formatLabel("image/jpeg")).toBe("JPEG");
		expect(formatLabel("image/webp")).toBe("WEBP");
	});
});

describe("clampQuality", () => {
	it("keeps quality between 40 and 100", () => {
		expect(clampQuality(10)).toBe(40);
		expect(clampQuality(120)).toBe(100);
		expect(clampQuality(72.6)).toBe(73);
		expect(clampQuality(Number.NaN)).toBe(75);
	});
});

describe("outputFileName", () => {
	it("swaps the extension for the new format", () => {
		expect(outputFileName("IMG_0042.HEIC", "image/jpeg")).toBe("IMG_0042.jpg");
		expect(outputFileName("Screen Shot.png", "image/webp")).toBe(
			"Screen Shot.webp",
		);
		expect(outputFileName("archive.tar.png", "image/png")).toBe(
			"archive.tar.png",
		);
	});

	it("handles names without an extension", () => {
		expect(outputFileName("image", "image/jpeg")).toBe("image.jpg");
		expect(outputFileName(".png", "image/jpeg")).toBe("photo.jpg");
	});
});

describe("shouldKeepOriginal", () => {
	const base = {
		inputMime: "image/png",
		outputMime: "image/png",
		inputBytes: 7_400,
		outputBytes: 16_000,
		resized: false,
		stripMetadata: true,
		hasExif: false,
		hasMetadata: false,
	};

	it("keeps an original that re-encoding would only grow", () => {
		expect(shouldKeepOriginal(base)).toBe(true);
	});

	it("uses the new file when anything else changed", () => {
		expect(shouldKeepOriginal({ ...base, outputBytes: 5_000 })).toBe(false);
		expect(shouldKeepOriginal({ ...base, resized: true })).toBe(false);
		expect(shouldKeepOriginal({ ...base, hasExif: true })).toBe(false);
		expect(shouldKeepOriginal({ ...base, outputMime: "image/jpeg" })).toBe(
			false,
		);
	});

	it("never hands back an original with metadata that should be removed", () => {
		// XMP, IPTC or PNG text with no EXIF block.
		expect(shouldKeepOriginal({ ...base, hasMetadata: true })).toBe(false);
	});

	it("can hand back an original with XMP when metadata is kept", () => {
		expect(
			shouldKeepOriginal({ ...base, stripMetadata: false, hasMetadata: true }),
		).toBe(true);
		expect(
			shouldKeepOriginal({
				...base,
				stripMetadata: false,
				hasMetadata: true,
				hasExif: true,
			}),
		).toBe(false);
	});
});
