// Puts an EXIF TIFF block back into a freshly encoded JPEG, PNG or WebP, for
// when the "Remove location and camera data" switch is off. Canvas encoding
// always drops metadata, so keeping it means writing it back.

import { crc32 } from "./crc32.ts";
import { detectImageKind } from "./exif.ts";

const EXIF_ID = new Uint8Array([0x45, 0x78, 0x69, 0x66, 0x00, 0x00]);
const latin1 = (text: string) =>
	Uint8Array.from(text, (char) => char.charCodeAt(0));

function concat(parts: Uint8Array[]): Uint8Array {
	const total = parts.reduce((sum, part) => sum + part.length, 0);
	const out = new Uint8Array(total);
	let at = 0;
	for (const part of parts) {
		out.set(part, at);
		at += part.length;
	}
	return out;
}

/** The largest TIFF block a JPEG APP1 segment can hold. */
export const MAX_JPEG_EXIF = 0xffff - 2 - EXIF_ID.length;

function insertIntoJpeg(jpeg: Uint8Array, tiff: Uint8Array): Uint8Array | null {
	if (tiff.length > MAX_JPEG_EXIF) return null;
	const length = 2 + EXIF_ID.length + tiff.length;
	const segment = concat([
		new Uint8Array([0xff, 0xe1, length >> 8, length & 0xff]),
		EXIF_ID,
		tiff,
	]);
	// After SOI, and after a JFIF APP0 segment if the encoder wrote one.
	let at = 2;
	if (jpeg[2] === 0xff && jpeg[3] === 0xe0) {
		at = 4 + ((jpeg[4] << 8) | jpeg[5]);
	}
	return concat([jpeg.subarray(0, at), segment, jpeg.subarray(at)]);
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
	const typeBytes = latin1(type);
	const header = new Uint8Array(8);
	const view = new DataView(header.buffer);
	view.setUint32(0, data.length);
	header.set(typeBytes, 4);
	const crc = new Uint8Array(4);
	new DataView(crc.buffer).setUint32(0, crc32(data, crc32(typeBytes)));
	return concat([header, data, crc]);
}

function insertIntoPng(png: Uint8Array, tiff: Uint8Array): Uint8Array {
	// Right after IHDR, which is always the first chunk: 8-byte signature +
	// 4 length + 4 type + 13 data + 4 CRC.
	const at = 33;
	return concat([
		png.subarray(0, at),
		pngChunk("eXIf", tiff),
		png.subarray(at),
	]);
}

function riffChunk(type: string, data: Uint8Array): Uint8Array {
	const header = new Uint8Array(8);
	header.set(latin1(type), 0);
	new DataView(header.buffer).setUint32(4, data.length, true);
	const pad = data.length % 2 ? new Uint8Array(1) : new Uint8Array(0);
	return concat([header, data, pad]);
}

/** Canvas size and alpha of a simple (VP8 or VP8L) WebP, for its VP8X header. */
function simpleWebpInfo(
	webp: Uint8Array,
): { width: number; height: number; alpha: boolean } | null {
	const type = String.fromCharCode(...webp.subarray(12, 16));
	const data = 20;
	if (type === "VP8 ") {
		// 3-byte frame tag, 3-byte start code, then 14-bit width and height.
		const view = new DataView(webp.buffer, webp.byteOffset + data + 6, 4);
		return {
			width: view.getUint16(0, true) & 0x3fff,
			height: view.getUint16(2, true) & 0x3fff,
			alpha: false,
		};
	}
	if (type === "VP8L" && webp[data] === 0x2f) {
		const bits = new DataView(
			webp.buffer,
			webp.byteOffset + data + 1,
			4,
		).getUint32(0, true);
		return {
			width: (bits & 0x3fff) + 1,
			height: ((bits >>> 14) & 0x3fff) + 1,
			alpha: ((bits >>> 28) & 1) === 1,
		};
	}
	return null;
}

const EXIF_FLAG = 0x08;
const ALPHA_FLAG = 0x10;

function insertIntoWebp(webp: Uint8Array, tiff: Uint8Array): Uint8Array | null {
	const firstChunk = String.fromCharCode(...webp.subarray(12, 16));
	const riffSize = new DataView(webp.buffer, webp.byteOffset + 4, 4).getUint32(
		0,
		true,
	);
	let chunks = webp.subarray(12, Math.min(webp.length, 8 + riffSize));

	if (firstChunk === "VP8X") {
		chunks = chunks.slice();
		chunks[8] |= EXIF_FLAG;
	} else {
		const info = simpleWebpInfo(webp);
		if (!info) return null;
		const vp8x = new Uint8Array(10);
		vp8x[0] = EXIF_FLAG | (info.alpha ? ALPHA_FLAG : 0);
		const w = info.width - 1;
		const h = info.height - 1;
		vp8x.set([w & 0xff, (w >> 8) & 0xff, (w >> 16) & 0xff], 4);
		vp8x.set([h & 0xff, (h >> 8) & 0xff, (h >> 16) & 0xff], 7);
		chunks = concat([riffChunk("VP8X", vp8x), chunks]);
	}

	const body = concat([latin1("WEBP"), chunks, riffChunk("EXIF", tiff)]);
	const header = new Uint8Array(8);
	header.set(latin1("RIFF"), 0);
	new DataView(header.buffer).setUint32(4, body.length, true);
	return concat([header, body]);
}

/**
 * Returns the image with the EXIF block added, or null when the format can't
 * carry it here (AVIF, or a block too big for a JPEG segment).
 */
export function insertExif(
	image: Uint8Array,
	tiff: Uint8Array,
): Uint8Array | null {
	switch (detectImageKind(image)) {
		case "jpeg":
			return insertIntoJpeg(image, tiff);
		case "png":
			return insertIntoPng(image, tiff);
		case "webp":
			return insertIntoWebp(image, tiff);
		default:
			return null;
	}
}
