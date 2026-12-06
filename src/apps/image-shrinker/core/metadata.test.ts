import { describe, expect, it } from "vitest";
import { insertExif } from "./exif-write.ts";
import {
	hiddenDataKeys,
	mergeFields,
	parseXmp,
	parseXmpCoordinate,
	scanMetadata,
} from "./metadata.ts";
import {
	fakeHeic,
	fakeJpeg,
	phoneTiff,
	TINY_PNG,
	TINY_WEBP,
} from "./tiff-fixture.ts";

const text = (value: string) => new TextEncoder().encode(value);

const concat = (...parts: (Uint8Array | number[])[]): Uint8Array => {
	const arrays = parts.map((part) => Uint8Array.from(part));
	const out = new Uint8Array(
		arrays.reduce((sum, part) => sum + part.length, 0),
	);
	let at = 0;
	for (const part of arrays) {
		out.set(part, at);
		at += part.length;
	}
	return out;
};

const XMP = `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
<rdf:Description rdf:about="" xmlns:exif="http://ns.adobe.com/exif/1.0/" xmlns:tiff="http://ns.adobe.com/tiff/1.0/" xmlns:aux="http://ns.adobe.com/exif/1.0/aux/"
 exif:GPSLatitude="37,46.4990N" exif:GPSLongitude="122,25.1657W"
 exif:DateTimeOriginal="2023-09-14T08:05:31.20+02:00"
 aux:SerialNumber="0123456789">
<tiff:Make>Canon</tiff:Make>
<tiff:Model>Canon EOS R6 &amp; friends</tiff:Model>
</rdf:Description></rdf:RDF></x:xmpmeta>`;

/** Inserts a JPEG segment just after the JFIF APP0 of a fake JPEG. */
function jpegWith(marker: number, payload: Uint8Array): Uint8Array {
	const base = fakeJpeg();
	const at = 2 + 2 + 16; // SOI + APP0 marker + APP0 length
	const length = payload.length + 2;
	return concat(
		base.subarray(0, at),
		[0xff, marker, length >> 8, length & 0xff],
		payload,
		base.subarray(at),
	);
}

function pngWith(type: string, data: Uint8Array): Uint8Array {
	const length = data.length;
	const chunk = concat(
		[length >>> 24, (length >> 16) & 0xff, (length >> 8) & 0xff, length & 0xff],
		text(type),
		data,
		[0, 0, 0, 0], // CRC isn't checked when scanning
	);
	return concat(TINY_PNG.subarray(0, 33), chunk, TINY_PNG.subarray(33));
}

function webpWith(type: string, data: Uint8Array): Uint8Array {
	const size = data.length;
	const chunk = concat(
		text(type),
		[size & 0xff, (size >> 8) & 0xff, (size >> 16) & 0xff, size >>> 24],
		data,
		size % 2 ? [0] : [],
	);
	return concat(TINY_WEBP, chunk);
}

describe("scanMetadata", () => {
	it("finds nothing in plain files", () => {
		expect(scanMetadata(fakeJpeg())).toEqual({ hasMetadata: false, xmp: null });
		expect(scanMetadata(TINY_PNG)).toEqual({ hasMetadata: false, xmp: null });
		expect(scanMetadata(TINY_WEBP)).toEqual({ hasMetadata: false, xmp: null });
	});

	it("ignores colour profiles in a JPEG", () => {
		const icc = jpegWith(0xe2, text("ICC_PROFILE\0\x01\x01data"));
		const adobe = jpegWith(0xee, text("Adobe\0\x64\0\0\0\0\x01"));
		expect(scanMetadata(icc).hasMetadata).toBe(false);
		expect(scanMetadata(adobe).hasMetadata).toBe(false);
	});

	it("finds EXIF, XMP, IPTC and comments in a JPEG", () => {
		expect(scanMetadata(fakeJpeg(phoneTiff())).hasMetadata).toBe(true);
		expect(
			scanMetadata(jpegWith(0xed, text("Photoshop 3.0\0 8BIM"))).hasMetadata,
		).toBe(true);
		expect(scanMetadata(jpegWith(0xfe, text("hello"))).hasMetadata).toBe(true);

		const scan = scanMetadata(
			jpegWith(0xe1, text(`http://ns.adobe.com/xap/1.0/\0${XMP}`)),
		);
		expect(scan.hasMetadata).toBe(true);
		expect(scan.xmp).toBe(XMP);
	});

	it("finds text chunks and XMP in a PNG", () => {
		expect(scanMetadata(pngWith("tEXt", text("Comment\0hi"))).hasMetadata).toBe(
			true,
		);
		const scan = scanMetadata(
			pngWith("iTXt", text(`XML:com.adobe.xmp\0\0\0\0\0${XMP}`)),
		);
		expect(scan).toEqual({ hasMetadata: true, xmp: XMP });
		const withExif = insertExif(TINY_PNG, phoneTiff());
		expect(withExif && scanMetadata(withExif).hasMetadata).toBe(true);
	});

	it("finds EXIF and XMP in a WebP", () => {
		const withExif = insertExif(TINY_WEBP, phoneTiff());
		expect(withExif && scanMetadata(withExif).hasMetadata).toBe(true);
		expect(scanMetadata(webpWith("XMP ", text(XMP)))).toEqual({
			hasMetadata: true,
			xmp: XMP,
		});
	});

	it("finds an XMP packet anywhere in a HEIC", () => {
		const heic = concat(fakeHeic(phoneTiff()), text(XMP), new Uint8Array(40));
		expect(scanMetadata(heic).xmp).toBe(XMP);
	});
});

describe("parseXmp", () => {
	it("reads attributes and elements", () => {
		const fields = parseXmp(XMP);
		expect(fields).toMatchObject({
			make: "Canon",
			model: "Canon EOS R6 & friends",
			serial: "0123456789",
			dateTaken: "2023:09:14 08:05:31",
		});
		expect(fields.gps?.latitude).toBeCloseTo(37.774983, 5);
		expect(fields.gps?.longitude).toBeCloseTo(-122.419428, 5);
	});

	it("reads degrees, minutes and seconds", () => {
		expect(parseXmpCoordinate("37,46,29.94N")).toBeCloseTo(37.774983, 5);
		expect(parseXmpCoordinate("33,52.0S")).toBeCloseTo(-33.866667, 5);
		expect(parseXmpCoordinate("nowhere")).toBeUndefined();
	});

	it("reads nothing from an empty packet", () => {
		expect(parseXmp("<x:xmpmeta></x:xmpmeta>")).toEqual({});
	});
});

describe("mergeFields", () => {
	it("prefers EXIF and fills gaps from XMP", () => {
		const merged = mergeFields(
			{ make: "Apple", model: "iPhone 15 Pro" },
			{ make: "Canon", serial: "123", gps: { latitude: 1, longitude: 2 } },
		);
		expect(merged).toEqual({
			make: "Apple",
			model: "iPhone 15 Pro",
			serial: "123",
			gps: { latitude: 1, longitude: 2 },
		});
	});

	it("takes each panel item whole from one block", () => {
		expect(mergeFields({ make: "Apple" }, { model: "Pixel 8" })).toEqual({
			make: "Apple",
		});
	});

	it("lists the panel items a block fills in", () => {
		expect([...hiddenDataKeys(parseXmp(XMP))].sort()).toEqual([
			"camera",
			"date",
			"location",
			"serial",
		]);
		expect(hiddenDataKeys({ orientation: 6 }).size).toBe(0);
	});
});
