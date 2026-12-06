// Metadata beyond EXIF. Photos can also carry XMP (where editors and some
// phones write GPS and camera details), IPTC and PNG text chunks. Re-encoding
// drops all of it, but the app needs to know it's there: to show it in the
// "Hidden data" panel, and so it never hands back an original file that still
// has some when the user asked for it removed.

import type { ExifFields } from "./exif.ts";
import { detectImageKind } from "./exif.ts";

export interface MetadataScan {
	/** The file carries EXIF, XMP, IPTC, comments or text chunks. */
	hasMetadata: boolean;
	/** The XMP packet, when there is one. */
	xmp: string | null;
}

const ascii = (bytes: Uint8Array, start: number, length: number): string =>
	String.fromCharCode(...bytes.subarray(start, start + length));

const utf8 = (bytes: Uint8Array): string =>
	new TextDecoder().decode(bytes).replace(/\0+$/, "");

const XMP_ID = "http://ns.adobe.com/xap/1.0/\0";

function scanJpeg(bytes: Uint8Array): MetadataScan {
	let hasMetadata = false;
	let xmp: string | null = null;
	let pos = 2;
	while (pos + 4 <= bytes.length) {
		if (bytes[pos] !== 0xff) break;
		const marker = bytes[pos + 1];
		if (marker === 0xff) {
			pos += 1;
			continue;
		}
		if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
			pos += 2;
			continue;
		}
		if (marker === 0xda || marker === 0xd9) break;
		const length = (bytes[pos + 2] << 8) | bytes[pos + 3];
		if (length < 2) break;
		const dataStart = pos + 4;
		const dataEnd = Math.min(bytes.length, pos + 2 + length);
		const isApp = marker >= 0xe0 && marker <= 0xef;
		if (isApp || marker === 0xfe) {
			// Leave out the segments that only describe how to draw the pixels:
			// JFIF (APP0), ICC colour profiles (APP2) and Adobe's colour flag
			// (APP14). Everything else (EXIF, XMP, IPTC, MPF, comments) counts.
			const id = ascii(bytes, dataStart, Math.min(12, dataEnd - dataStart));
			const harmless =
				(marker === 0xe0 && (id.startsWith("JFIF") || id.startsWith("JFXX"))) ||
				(marker === 0xe2 && id.startsWith("ICC_PROFILE")) ||
				(marker === 0xee && id.startsWith("Adobe"));
			if (!harmless) hasMetadata = true;
			if (
				marker === 0xe1 &&
				!xmp &&
				ascii(bytes, dataStart, XMP_ID.length) === XMP_ID
			) {
				xmp = utf8(bytes.subarray(dataStart + XMP_ID.length, dataEnd));
			}
		}
		pos += 2 + length;
	}
	return { hasMetadata, xmp };
}

const readU32BE = (bytes: Uint8Array, at: number): number =>
	((bytes[at] << 24) |
		(bytes[at + 1] << 16) |
		(bytes[at + 2] << 8) |
		bytes[at + 3]) >>>
	0;

const PNG_METADATA = new Set(["tEXt", "zTXt", "iTXt", "eXIf", "tIME"]);

function scanPng(bytes: Uint8Array): MetadataScan {
	let hasMetadata = false;
	let xmp: string | null = null;
	let pos = 8;
	while (pos + 12 <= bytes.length) {
		const length = readU32BE(bytes, pos);
		const type = ascii(bytes, pos + 4, 4);
		const dataStart = pos + 8;
		const dataEnd = Math.min(bytes.length, dataStart + length);
		if (PNG_METADATA.has(type)) hasMetadata = true;
		if (type === "iTXt" && !xmp) {
			// keyword\0 compressed(1) method(1) language\0 translated\0 text
			const data = bytes.subarray(dataStart, dataEnd);
			const keywordEnd = data.indexOf(0);
			if (
				keywordEnd > 0 &&
				ascii(data, 0, keywordEnd) === "XML:com.adobe.xmp" &&
				data[keywordEnd + 1] === 0
			) {
				const languageEnd = data.indexOf(0, keywordEnd + 3);
				const translatedEnd =
					languageEnd === -1 ? -1 : data.indexOf(0, languageEnd + 1);
				if (translatedEnd !== -1) {
					xmp = utf8(data.subarray(translatedEnd + 1));
				}
			}
		}
		if (type === "IEND") break;
		pos = dataStart + length + 4;
	}
	return { hasMetadata, xmp };
}

function scanWebp(bytes: Uint8Array): MetadataScan {
	let hasMetadata = false;
	let xmp: string | null = null;
	let pos = 12;
	while (pos + 8 <= bytes.length) {
		const type = ascii(bytes, pos, 4);
		const size =
			(bytes[pos + 4] |
				(bytes[pos + 5] << 8) |
				(bytes[pos + 6] << 16) |
				(bytes[pos + 7] << 24)) >>>
			0;
		const dataStart = pos + 8;
		if (type === "EXIF") hasMetadata = true;
		if (type === "XMP ") {
			hasMetadata = true;
			xmp ??= utf8(
				bytes.subarray(dataStart, Math.min(bytes.length, dataStart + size)),
			);
		}
		pos = dataStart + size + (size % 2);
	}
	return { hasMetadata, xmp };
}

const XMP_START = new TextEncoder().encode("<x:xmpmeta");
const XMP_END = new TextEncoder().encode("</x:xmpmeta>");

function indexOfBytes(bytes: Uint8Array, needle: Uint8Array, from = 0): number {
	const first = needle[0];
	outer: for (let i = bytes.indexOf(first, from); i !== -1; ) {
		if (i + needle.length > bytes.length) return -1;
		for (let j = 1; j < needle.length; j++) {
			if (bytes[i + j] !== needle[j]) {
				i = bytes.indexOf(first, i + 1);
				continue outer;
			}
		}
		return i;
	}
	return -1;
}

/** HEIC keeps XMP as an item somewhere in the file, so look for the packet. */
function scanAnywhere(bytes: Uint8Array): string | null {
	const start = indexOfBytes(bytes, XMP_START);
	if (start === -1) return null;
	const end = indexOfBytes(bytes, XMP_END, start);
	if (end === -1) return null;
	return utf8(bytes.subarray(start, end + XMP_END.length));
}

/** Finds every kind of metadata the file carries, and its XMP packet. */
export function scanMetadata(bytes: Uint8Array): MetadataScan {
	switch (detectImageKind(bytes)) {
		case "jpeg":
			return scanJpeg(bytes);
		case "png":
			return scanPng(bytes);
		case "webp":
			return scanWebp(bytes);
		case "heic":
		case "avif": {
			// These are always re-encoded, so only the XMP matters.
			const xmp = scanAnywhere(bytes);
			return { hasMetadata: true, xmp };
		}
		default:
			return { hasMetadata: false, xmp: null };
	}
}

const ENTITIES: Record<string, string> = {
	amp: "&",
	lt: "<",
	gt: ">",
	quot: '"',
	apos: "'",
};

const decodeEntities = (text: string): string =>
	text.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (match, code: string) => {
		if (code[0] !== "#") return ENTITIES[code] ?? match;
		const value =
			code[1] === "x" || code[1] === "X"
				? Number.parseInt(code.slice(2), 16)
				: Number(code.slice(1));
		return Number.isFinite(value) ? String.fromCodePoint(value) : match;
	});

/**
 * A simple property's value, written either as an attribute
 * (`exif:GPSLatitude="…"`) or as an element (`<exif:GPSLatitude>…<`).
 */
function property(xmp: string, name: string): string | undefined {
	const escaped = name.replace(".", "\\.");
	const pattern = new RegExp(
		`[\\s<]${escaped}\\s*=\\s*(?:"([^"]*)"|'([^']*)')|<${escaped}>([^<]*)<`,
	);
	const match = pattern.exec(xmp);
	if (!match) return undefined;
	const value = decodeEntities(match[1] ?? match[2] ?? match[3] ?? "").trim();
	return value || undefined;
}

/** XMP GPS coordinates: `37,46.4958N` or `37,46,29.94N`. */
export function parseXmpCoordinate(value: string): number | undefined {
	const match =
		/^\s*(\d+(?:\.\d+)?)(?:,(\d+(?:\.\d+)?))?(?:,(\d+(?:\.\d+)?))?\s*([NSEW])\s*$/i.exec(
			value,
		);
	if (!match) return undefined;
	const [, degrees, minutes = "0", seconds = "0", ref] = match;
	const result =
		Number(degrees) + Number(minutes) / 60 + Number(seconds) / 3600;
	if (!Number.isFinite(result)) return undefined;
	return /[SW]/i.test(ref) ? -result : result;
}

/** `2024-06-01T14:22:03+02:00` → `2024:06:01 14:22:03`, as EXIF writes it. */
function xmpDate(value: string | undefined): string | undefined {
	if (!value) return undefined;
	const match =
		/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(value);
	if (!match) return value;
	const [, year, month, day, hour, minute, second = "00"] = match;
	const date = `${year}:${month}:${day}`;
	return hour ? `${date} ${hour}:${minute}:${second}` : date;
}

const first = (xmp: string, names: string[]): string | undefined => {
	for (const name of names) {
		const value = property(xmp, name);
		if (value) return value;
	}
	return undefined;
};

/** Reads the panel's fields from an XMP packet. */
export function parseXmp(xmp: string): ExifFields {
	const fields: ExifFields = {
		make: first(xmp, ["tiff:Make"]),
		model: first(xmp, ["tiff:Model"]),
		lensModel: first(xmp, ["exifEX:LensModel", "aux:Lens"]),
		serial: first(xmp, ["exifEX:BodySerialNumber", "aux:SerialNumber"]),
		lensSerial: first(xmp, ["exifEX:LensSerialNumber", "aux:LensSerialNumber"]),
		dateTaken: xmpDate(
			first(xmp, ["exif:DateTimeOriginal", "photoshop:DateCreated"]),
		),
	};
	const lat = property(xmp, "exif:GPSLatitude");
	const lon = property(xmp, "exif:GPSLongitude");
	const latitude = lat === undefined ? undefined : parseXmpCoordinate(lat);
	const longitude = lon === undefined ? undefined : parseXmpCoordinate(lon);
	if (latitude !== undefined && longitude !== undefined) {
		fields.gps = { latitude, longitude };
	}
	for (const key of Object.keys(fields) as (keyof ExifFields)[]) {
		if (fields[key] === undefined) delete fields[key];
	}
	return fields;
}

export type HiddenDataKey = "location" | "camera" | "serial" | "date";

/** Which panel items a set of fields fills in. */
export function hiddenDataKeys(fields: ExifFields): Set<HiddenDataKey> {
	const keys = new Set<HiddenDataKey>();
	if (fields.gps) keys.add("location");
	if (fields.make || fields.model) keys.add("camera");
	if (fields.serial || fields.lensSerial) keys.add("serial");
	if (fields.dateTaken) keys.add("date");
	return keys;
}

/**
 * The fields to show: EXIF first, with XMP filling the gaps. EXIF is the only
 * block written back when metadata is kept, so whatever shows from XMP alone
 * is removed unless the original file itself is handed back.
 */
export function mergeFields(exif: ExifFields, xmp: ExifFields): ExifFields {
	const has = hiddenDataKeys(exif);
	// Each panel item comes whole from one block, so a camera is never half
	// EXIF and half XMP.
	const camera = has.has("camera") ? exif : xmp;
	const serial = has.has("serial") ? exif : xmp;
	const merged: ExifFields = {
		make: camera.make,
		model: camera.model,
		lensModel: exif.lensModel ?? xmp.lensModel,
		serial: serial.serial,
		lensSerial: serial.lensSerial,
		dateTaken: exif.dateTaken ?? xmp.dateTaken,
		gps: exif.gps ?? xmp.gps,
		orientation: exif.orientation,
	};
	for (const key of Object.keys(merged) as (keyof ExifFields)[]) {
		if (merged[key] === undefined) delete merged[key];
	}
	return merged;
}
