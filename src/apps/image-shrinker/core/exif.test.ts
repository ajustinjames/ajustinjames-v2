import { describe, expect, it } from "vitest";
import {
	cameraLabel,
	detectImageKind,
	findExif,
	formatExifDate,
	formatGps,
	hasHiddenData,
	parseExif,
	serialLabel,
	tiffExtent,
	withUprightOrientation,
} from "./exif.ts";
import { insertExif } from "./exif-write.ts";
import {
	buildTiff,
	fakeHeic,
	fakeJpeg,
	phoneTiff,
	TINY_PNG,
	TINY_WEBP,
} from "./tiff-fixture.ts";

const readTiff = (file: Uint8Array) => {
	const location = findExif(file);
	if (!location) return null;
	return file.subarray(location.offset, location.offset + location.length);
};

describe("detectImageKind", () => {
	it("sniffs common formats", () => {
		expect(detectImageKind(fakeJpeg())).toBe("jpeg");
		expect(detectImageKind(TINY_PNG)).toBe("png");
		expect(detectImageKind(TINY_WEBP)).toBe("webp");
		expect(detectImageKind(fakeHeic(phoneTiff()))).toBe("heic");
		expect(detectImageKind(new TextEncoder().encode("GIF89a"))).toBe("gif");
		expect(detectImageKind(new Uint8Array([1, 2, 3, 4]))).toBeNull();
	});
});

describe("parseExif", () => {
	for (const little of [true, false]) {
		it(`reads camera, serial, date and GPS (${little ? "Intel" : "Motorola"} byte order)`, () => {
			const fields = parseExif(phoneTiff(little));
			expect(fields).toMatchObject({
				make: "Apple",
				model: "iPhone 15 Pro",
				serial: "F2LXK1234ABC",
				dateTaken: "2024:06:01 14:22:03",
				orientation: 6,
			});
			expect(fields.gps?.latitude).toBeCloseTo(37.774983, 5);
			expect(fields.gps?.longitude).toBeCloseTo(-122.419428, 5);
		});
	}

	it("falls back to DateTime when DateTimeOriginal is missing", () => {
		const tiff = buildTiff({
			entries: [{ tag: 0x0132, text: "2020:01:02 03:04:05" }],
		});
		expect(parseExif(tiff).dateTaken).toBe("2020:01:02 03:04:05");
	});

	it("returns nothing for junk or truncated data", () => {
		expect(parseExif(new Uint8Array([1, 2, 3]))).toEqual({});
		const truncated = phoneTiff().subarray(0, 40);
		expect(() => parseExif(truncated)).not.toThrow();
	});

	it("knows when there's nothing to hide", () => {
		expect(hasHiddenData({})).toBe(false);
		expect(hasHiddenData({ orientation: 1 })).toBe(false);
		expect(hasHiddenData(parseExif(phoneTiff()))).toBe(true);
	});
});

describe("findExif", () => {
	it("finds EXIF in a JPEG", () => {
		const tiff = readTiff(fakeJpeg(phoneTiff()));
		expect(tiff && parseExif(tiff).model).toBe("iPhone 15 Pro");
	});

	it("finds nothing in a JPEG without EXIF", () => {
		expect(findExif(fakeJpeg())).toBeNull();
		expect(findExif(TINY_PNG)).toBeNull();
		expect(findExif(TINY_WEBP)).toBeNull();
	});

	it("finds EXIF in a HEIC", () => {
		const tiff = readTiff(fakeHeic(phoneTiff()));
		expect(tiff && parseExif(tiff).make).toBe("Apple");
	});

	it("measures the TIFF block so trailing bytes can be dropped", () => {
		const original = phoneTiff();
		const tiff = readTiff(fakeHeic(original));
		expect(tiff && tiffExtent(tiff)).toBe(original.length);
	});
});

describe("withUprightOrientation", () => {
	it("sets Orientation to 1 on a copy", () => {
		const tiff = phoneTiff();
		const upright = withUprightOrientation(tiff);
		expect(parseExif(upright).orientation).toBe(1);
		expect(parseExif(tiff).orientation).toBe(6);
	});
});

describe("insertExif", () => {
	const tiff = withUprightOrientation(phoneTiff());

	it("adds an APP1 segment to a JPEG", () => {
		const out = insertExif(fakeJpeg(), tiff);
		expect(out).not.toBeNull();
		const found = out && readTiff(out);
		expect(found && parseExif(found).serial).toBe("F2LXK1234ABC");
		// SOI, JFIF APP0, then EXIF APP1.
		expect(out && [out[0], out[1], out[2], out[3]]).toEqual([
			0xff, 0xd8, 0xff, 0xe0,
		]);
		expect(out?.[20]).toBe(0xff);
		expect(out?.[21]).toBe(0xe1);
	});

	it("adds an eXIf chunk with a valid CRC to a PNG", () => {
		const out = insertExif(TINY_PNG, tiff);
		const found = out && readTiff(out);
		expect(found && parseExif(found).make).toBe("Apple");
		// The chunk sits after IHDR and before IDAT.
		const text = new TextDecoder("latin1").decode(out ?? undefined);
		expect(text.indexOf("eXIf")).toBeLessThan(text.indexOf("IDAT"));
	});

	it("converts a simple WebP to the extended form with an EXIF chunk", () => {
		const out = insertExif(TINY_WEBP, tiff);
		expect(out).not.toBeNull();
		if (!out) return;
		const view = new DataView(out.buffer, out.byteOffset);
		const tag = (at: number) =>
			new TextDecoder().decode(out.subarray(at, at + 4));
		expect(tag(12)).toBe("VP8X");
		expect(out[20] & 0x08).toBe(0x08);
		// Canvas size is stored minus one, in 24 bits.
		expect(out[24] | (out[25] << 8)).toBe(2);
		expect(out[27] | (out[28] << 8)).toBe(1);
		expect(view.getUint32(4, true)).toBe(out.length - 8);
		const found = readTiff(out);
		expect(found && parseExif(found).gps).toBeDefined();
	});

	it("can't add EXIF to other formats", () => {
		expect(insertExif(fakeHeic(phoneTiff()), tiff)).toBeNull();
	});
});

describe("labels", () => {
	it("doesn't repeat the make in the camera name", () => {
		expect(cameraLabel({ make: "Apple", model: "iPhone 15 Pro" })).toBe(
			"Apple iPhone 15 Pro",
		);
		expect(cameraLabel({ make: "Canon", model: "Canon EOS R5" })).toBe(
			"Canon EOS R5",
		);
		expect(cameraLabel({ make: "Sony" })).toBe("Sony");
		expect(cameraLabel({})).toBeUndefined();
	});

	it("shows body and lens serials", () => {
		expect(serialLabel({ serial: "123" })).toBe("123");
		expect(serialLabel({ serial: "123", lensSerial: "9" })).toBe(
			"123 (lens 9)",
		);
		expect(serialLabel({ lensSerial: "9" })).toBe("Lens 9");
		expect(serialLabel({})).toBeUndefined();
	});

	it("formats dates", () => {
		expect(formatExifDate("2024:06:01 14:22:03")).toBe("1 Jun 2024, 14:22");
		expect(formatExifDate("2024:12:31")).toBe("31 Dec 2024");
		expect(formatExifDate("    :  :     :  :  ")).toBe("    :  :     :  :  ");
	});

	it("formats GPS positions", () => {
		expect(formatGps({ latitude: 37.774983, longitude: -122.419428 })).toBe(
			"37.7750° N, 122.4194° W",
		);
		expect(formatGps({ latitude: -33.8568, longitude: 151.2153 })).toBe(
			"33.8568° S, 151.2153° E",
		);
	});
});
