// A small EXIF reader: finds the TIFF block in a JPEG, PNG, WebP or HEIC file
// and pulls out the fields the "Hidden data" panel shows.

export type ImageKind = "jpeg" | "png" | "webp" | "heic" | "avif" | "gif";

export interface GpsPosition {
	latitude: number;
	longitude: number;
}

export interface ExifFields {
	make?: string;
	model?: string;
	lensModel?: string;
	/** Camera body serial number. */
	serial?: string;
	lensSerial?: string;
	/** Raw EXIF date, `YYYY:MM:DD HH:MM:SS`. */
	dateTaken?: string;
	gps?: GpsPosition;
	orientation?: number;
}

/** Where the TIFF block (byte-order mark onwards) sits in the file. */
export interface TiffLocation {
	offset: number;
	length: number;
}

const ascii = (bytes: Uint8Array, start: number, length: number): string =>
	String.fromCharCode(...bytes.subarray(start, start + length));

const HEIF_BRANDS = new Set([
	"heic",
	"heix",
	"hevc",
	"hevx",
	"heim",
	"heis",
	"mif1",
	"msf1",
]);

/** Sniffs the file type from its first bytes. */
export function detectImageKind(bytes: Uint8Array): ImageKind | null {
	if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8) {
		return bytes[2] === 0xff ? "jpeg" : null;
	}
	if (bytes.length >= 8 && bytes[0] === 0x89 && ascii(bytes, 1, 3) === "PNG") {
		return "png";
	}
	if (
		bytes.length >= 12 &&
		ascii(bytes, 0, 4) === "RIFF" &&
		ascii(bytes, 8, 4) === "WEBP"
	) {
		return "webp";
	}
	if (bytes.length >= 6 && ascii(bytes, 0, 3) === "GIF") return "gif";
	if (bytes.length >= 12 && ascii(bytes, 4, 4) === "ftyp") {
		const major = ascii(bytes, 8, 4);
		if (major === "avif" || major === "avis") return "avif";
		if (HEIF_BRANDS.has(major)) return "heic";
	}
	return null;
}

/** The MIME type for a sniffed kind. */
export function mimeForKind(kind: ImageKind): string {
	return kind === "heic" ? "image/heic" : `image/${kind}`;
}

const isTiffHeader = (bytes: Uint8Array, at: number): boolean =>
	at + 8 <= bytes.length &&
	((bytes[at] === 0x49 &&
		bytes[at + 1] === 0x49 &&
		bytes[at + 2] === 0x2a &&
		bytes[at + 3] === 0x00) ||
		(bytes[at] === 0x4d &&
			bytes[at + 1] === 0x4d &&
			bytes[at + 2] === 0x00 &&
			bytes[at + 3] === 0x2a));

const EXIF_ID = [0x45, 0x78, 0x69, 0x66, 0x00, 0x00]; // "Exif\0\0"

const hasExifId = (bytes: Uint8Array, at: number): boolean =>
	EXIF_ID.every((byte, i) => bytes[at + i] === byte);

function findInJpeg(bytes: Uint8Array): TiffLocation | null {
	let pos = 2;
	while (pos + 4 <= bytes.length) {
		if (bytes[pos] !== 0xff) return null;
		const marker = bytes[pos + 1];
		// Fill bytes and markers without a length.
		if (marker === 0xff) {
			pos += 1;
			continue;
		}
		if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
			pos += 2;
			continue;
		}
		// Start of scan or end of image: no metadata after this.
		if (marker === 0xda || marker === 0xd9) return null;
		const length = (bytes[pos + 2] << 8) | bytes[pos + 3];
		if (length < 2) return null;
		const dataStart = pos + 4;
		if (marker === 0xe1 && hasExifId(bytes, dataStart)) {
			const offset = dataStart + EXIF_ID.length;
			const end = Math.min(bytes.length, pos + 2 + length);
			if (isTiffHeader(bytes, offset)) {
				return { offset, length: end - offset };
			}
		}
		pos += 2 + length;
	}
	return null;
}

const readU32BE = (bytes: Uint8Array, at: number): number =>
	((bytes[at] << 24) |
		(bytes[at + 1] << 16) |
		(bytes[at + 2] << 8) |
		bytes[at + 3]) >>>
	0;

const readU32LE = (bytes: Uint8Array, at: number): number =>
	(bytes[at] |
		(bytes[at + 1] << 8) |
		(bytes[at + 2] << 16) |
		(bytes[at + 3] << 24)) >>>
	0;

function findInPng(bytes: Uint8Array): TiffLocation | null {
	let pos = 8;
	while (pos + 12 <= bytes.length) {
		const length = readU32BE(bytes, pos);
		const type = ascii(bytes, pos + 4, 4);
		const dataStart = pos + 8;
		if (type === "eXIf") {
			const offset = hasExifId(bytes, dataStart) ? dataStart + 6 : dataStart;
			if (isTiffHeader(bytes, offset)) {
				return {
					offset,
					length: Math.min(
						length - (offset - dataStart),
						bytes.length - offset,
					),
				};
			}
		}
		if (type === "IEND") return null;
		pos = dataStart + length + 4;
	}
	return null;
}

function findInWebp(bytes: Uint8Array): TiffLocation | null {
	let pos = 12;
	while (pos + 8 <= bytes.length) {
		const type = ascii(bytes, pos, 4);
		const size = readU32LE(bytes, pos + 4);
		const dataStart = pos + 8;
		if (type === "EXIF") {
			const offset = hasExifId(bytes, dataStart) ? dataStart + 6 : dataStart;
			if (isTiffHeader(bytes, offset)) {
				return {
					offset,
					length: Math.min(size - (offset - dataStart), bytes.length - offset),
				};
			}
		}
		pos = dataStart + size + (size % 2);
	}
	return null;
}

/**
 * HEIC stores EXIF as an item inside the file. Rather than walking the box
 * tree, look for the `Exif\0\0` marker that precedes the TIFF header.
 */
function scanForExif(bytes: Uint8Array): TiffLocation | null {
	for (let i = 0; i + 14 <= bytes.length; i++) {
		if (
			bytes[i] === 0x45 &&
			hasExifId(bytes, i) &&
			isTiffHeader(bytes, i + 6)
		) {
			return { offset: i + 6, length: bytes.length - (i + 6) };
		}
	}
	return null;
}

/** Finds the EXIF TIFF block in an image file, or null when there's none. */
export function findExif(bytes: Uint8Array): TiffLocation | null {
	switch (detectImageKind(bytes)) {
		case "jpeg":
			return findInJpeg(bytes);
		case "png":
			return findInPng(bytes);
		case "webp":
			return findInWebp(bytes);
		case "heic":
		case "avif":
			return scanForExif(bytes);
		default:
			return null;
	}
}

const TYPE_SIZES: Record<number, number> = {
	1: 1,
	2: 1,
	3: 2,
	4: 4,
	5: 8,
	7: 1,
	9: 4,
	10: 8,
};

interface Entry {
	type: number;
	count: number;
	/** Where the value starts, relative to the TIFF block. */
	at: number;
}

class TiffReader {
	readonly view: DataView;
	readonly little: boolean;

	constructor(tiff: Uint8Array) {
		this.view = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength);
		this.little = tiff[0] === 0x49;
	}

	u16(at: number): number {
		return this.view.getUint16(at, this.little);
	}

	u32(at: number): number {
		return this.view.getUint32(at, this.little);
	}

	ifd(offset: number): Map<number, Entry> {
		const entries = new Map<number, Entry>();
		const { byteLength } = this.view;
		if (offset <= 0 || offset + 2 > byteLength) return entries;
		const count = this.u16(offset);
		for (let i = 0; i < count; i++) {
			const at = offset + 2 + i * 12;
			if (at + 12 > byteLength) break;
			const tag = this.u16(at);
			const type = this.u16(at + 2);
			const valueCount = this.u32(at + 4);
			const size = (TYPE_SIZES[type] ?? 0) * valueCount;
			if (size === 0) continue;
			const valueAt = size <= 4 ? at + 8 : this.u32(at + 8);
			if (valueAt + size > byteLength) continue;
			entries.set(tag, { type, count: valueCount, at: valueAt });
		}
		return entries;
	}

	string(entry: Entry | undefined): string | undefined {
		if (!entry || (entry.type !== 2 && entry.type !== 7)) return undefined;
		const bytes = new Uint8Array(
			this.view.buffer,
			this.view.byteOffset + entry.at,
			entry.count,
		);
		const end = bytes.indexOf(0);
		const text = new TextDecoder()
			.decode(end === -1 ? bytes : bytes.subarray(0, end))
			.trim();
		return text || undefined;
	}

	number(entry: Entry | undefined): number | undefined {
		if (!entry) return undefined;
		if (entry.type === 3) return this.u16(entry.at);
		if (entry.type === 4) return this.u32(entry.at);
		return undefined;
	}

	rationals(entry: Entry | undefined): number[] | undefined {
		if (entry?.type !== 5) return undefined;
		const values: number[] = [];
		for (let i = 0; i < entry.count; i++) {
			const numerator = this.u32(entry.at + i * 8);
			const denominator = this.u32(entry.at + i * 8 + 4);
			values.push(denominator === 0 ? 0 : numerator / denominator);
		}
		return values;
	}
}

const TAG = {
	make: 0x010f,
	model: 0x0110,
	orientation: 0x0112,
	dateTime: 0x0132,
	exifIfd: 0x8769,
	gpsIfd: 0x8825,
	dateTimeOriginal: 0x9003,
	bodySerial: 0xa431,
	lensModel: 0xa434,
	lensSerial: 0xa435,
	gpsLatRef: 1,
	gpsLat: 2,
	gpsLonRef: 3,
	gpsLon: 4,
} as const;

function toDegrees(parts: number[] | undefined): number | undefined {
	if (!parts || parts.length < 1) return undefined;
	const [degrees, minutes = 0, seconds = 0] = parts;
	return degrees + minutes / 60 + seconds / 3600;
}

/** Reads the panel's fields from a TIFF block. Bad data reads as empty. */
export function parseExif(tiff: Uint8Array): ExifFields {
	if (!isTiffHeader(tiff, 0)) return {};
	const reader = new TiffReader(tiff);
	const fields: ExifFields = {};
	try {
		const ifd0 = reader.ifd(reader.u32(4));
		fields.make = reader.string(ifd0.get(TAG.make));
		fields.model = reader.string(ifd0.get(TAG.model));
		fields.orientation = reader.number(ifd0.get(TAG.orientation));

		const exifPointer = reader.number(ifd0.get(TAG.exifIfd));
		const exif = exifPointer ? reader.ifd(exifPointer) : new Map();
		fields.dateTaken =
			reader.string(exif.get(TAG.dateTimeOriginal)) ??
			reader.string(ifd0.get(TAG.dateTime));
		fields.serial = reader.string(exif.get(TAG.bodySerial));
		fields.lensSerial = reader.string(exif.get(TAG.lensSerial));
		fields.lensModel = reader.string(exif.get(TAG.lensModel));

		const gpsPointer = reader.number(ifd0.get(TAG.gpsIfd));
		if (gpsPointer) {
			const gps = reader.ifd(gpsPointer);
			const latitude = toDegrees(reader.rationals(gps.get(TAG.gpsLat)));
			const longitude = toDegrees(reader.rationals(gps.get(TAG.gpsLon)));
			if (latitude !== undefined && longitude !== undefined) {
				const latSign = reader.string(gps.get(TAG.gpsLatRef)) === "S" ? -1 : 1;
				const lonSign = reader.string(gps.get(TAG.gpsLonRef)) === "W" ? -1 : 1;
				fields.gps = {
					latitude: latSign * latitude,
					longitude: lonSign * longitude,
				};
			}
		}
	} catch {
		// A truncated or odd block: keep whatever was read before it.
	}
	for (const key of Object.keys(fields) as (keyof ExifFields)[]) {
		if (fields[key] === undefined) delete fields[key];
	}
	return fields;
}

const POINTER_TAGS = [TAG.exifIfd, TAG.gpsIfd, 0xa005]; // + interoperability
const THUMBNAIL_OFFSET = 0x0201;
const THUMBNAIL_LENGTH = 0x0202;

/**
 * How many bytes the TIFF block actually uses: the furthest end of any IFD,
 * value or embedded thumbnail. HEIC files don't say where their EXIF ends, so
 * this trims the block before it's copied into a new file.
 */
export function tiffExtent(tiff: Uint8Array): number {
	if (!isTiffHeader(tiff, 0)) return 0;
	const reader = new TiffReader(tiff);
	let end = 8;
	const seen = new Set<number>();
	const visit = (offset: number, followNext: boolean) => {
		if (seen.has(offset) || offset < 8 || offset + 2 > tiff.length) return;
		seen.add(offset);
		const count = reader.u16(offset);
		const tableEnd = offset + 2 + count * 12 + 4;
		end = Math.max(end, Math.min(tableEnd, tiff.length));
		const entries = reader.ifd(offset);
		for (const [tag, entry] of entries) {
			const size = (TYPE_SIZES[entry.type] ?? 0) * entry.count;
			end = Math.max(end, entry.at + size);
			if (POINTER_TAGS.includes(tag)) {
				const pointer = reader.number(entry);
				if (pointer) visit(pointer, false);
			}
		}
		const thumbAt = reader.number(entries.get(THUMBNAIL_OFFSET));
		const thumbLength = reader.number(entries.get(THUMBNAIL_LENGTH));
		if (thumbAt && thumbLength && thumbAt + thumbLength <= tiff.length) {
			end = Math.max(end, thumbAt + thumbLength);
		}
		if (followNext && tableEnd <= tiff.length) {
			const next = reader.u32(tableEnd - 4);
			if (next) visit(next, true);
		}
	};
	try {
		visit(reader.u32(4), true);
	} catch {
		// Use what was measured.
	}
	return Math.min(end, tiff.length);
}

/**
 * A copy of the TIFF block with Orientation set to 1 (upright). Used when
 * metadata is kept: the pixels are already rotated, so the tag must not rotate
 * them again.
 */
export function withUprightOrientation(tiff: Uint8Array): Uint8Array {
	const copy = tiff.slice();
	if (!isTiffHeader(copy, 0)) return copy;
	const reader = new TiffReader(copy);
	try {
		const entry = reader.ifd(reader.u32(4)).get(TAG.orientation);
		if (entry?.type === 3) reader.view.setUint16(entry.at, 1, reader.little);
	} catch {
		// Leave it as it is.
	}
	return copy;
}

/** True when any of the panel's fields were found. */
export function hasHiddenData(fields: ExifFields): boolean {
	return Boolean(
		fields.gps ||
			fields.make ||
			fields.model ||
			fields.serial ||
			fields.lensSerial ||
			fields.dateTaken,
	);
}

/** `Apple iPhone 15 Pro`, without repeating the make when the model has it. */
export function cameraLabel(fields: ExifFields): string | undefined {
	const { make, model } = fields;
	if (make && model) {
		return model.toLowerCase().startsWith(make.toLowerCase())
			? model
			: `${make} ${model}`;
	}
	return model ?? make;
}

export function serialLabel(fields: ExifFields): string | undefined {
	if (fields.serial && fields.lensSerial) {
		return `${fields.serial} (lens ${fields.lensSerial})`;
	}
	if (fields.serial) return fields.serial;
	if (fields.lensSerial) return `Lens ${fields.lensSerial}`;
	return undefined;
}

const MONTHS = [
	"Jan",
	"Feb",
	"Mar",
	"Apr",
	"May",
	"Jun",
	"Jul",
	"Aug",
	"Sep",
	"Oct",
	"Nov",
	"Dec",
];

/** `2024:06:01 14:22:03` → `1 Jun 2024, 14:22`. Unknown shapes pass through. */
export function formatExifDate(raw: string): string {
	const match = /^(\d{4}):(\d{2}):(\d{2})(?:[ T](\d{2}):(\d{2}))?/.exec(raw);
	if (!match) return raw;
	const [, year, month, day, hour, minute] = match;
	const monthName = MONTHS[Number(month) - 1];
	if (!monthName || Number(day) < 1) return raw;
	const date = `${Number(day)} ${monthName} ${year}`;
	return hour ? `${date}, ${hour}:${minute}` : date;
}

/** `37.77493, -122.41942` → `37.7749° N, 122.4194° W`. */
export function formatGps({ latitude, longitude }: GpsPosition): string {
	const lat = `${Math.abs(latitude).toFixed(4)}° ${latitude < 0 ? "S" : "N"}`;
	const lon = `${Math.abs(longitude).toFixed(4)}° ${longitude < 0 ? "W" : "E"}`;
	return `${lat}, ${lon}`;
}
