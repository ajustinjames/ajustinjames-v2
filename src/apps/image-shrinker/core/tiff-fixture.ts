// Test helper: builds small EXIF TIFF blocks and image containers around them.
// Only the tests import this.

type FixtureEntry =
	| { tag: number; text: string }
	| { tag: number; short: number }
	| { tag: number; long: number }
	| { tag: number; rationals: [number, number][] };

export interface FixtureIfd {
	entries: FixtureEntry[];
	children?: { tag: number; ifd: FixtureIfd }[];
}

function encodeValue(
	entry: FixtureEntry,
	little: boolean,
): { type: number; count: number; bytes: Uint8Array } {
	if ("text" in entry) {
		const bytes = new TextEncoder().encode(`${entry.text}\0`);
		return { type: 2, count: bytes.length, bytes };
	}
	if ("short" in entry) {
		const bytes = new Uint8Array(2);
		new DataView(bytes.buffer).setUint16(0, entry.short, little);
		return { type: 3, count: 1, bytes };
	}
	if ("long" in entry) {
		const bytes = new Uint8Array(4);
		new DataView(bytes.buffer).setUint32(0, entry.long, little);
		return { type: 4, count: 1, bytes };
	}
	const bytes = new Uint8Array(entry.rationals.length * 8);
	const view = new DataView(bytes.buffer);
	entry.rationals.forEach(([num, den], i) => {
		view.setUint32(i * 8, num, little);
		view.setUint32(i * 8 + 4, den, little);
	});
	return { type: 5, count: entry.rationals.length, bytes };
}

export function buildTiff(ifd0: FixtureIfd, little = true): Uint8Array {
	const buffer = new Uint8Array(8192);
	const view = new DataView(buffer.buffer);
	buffer.set(little ? [0x49, 0x49, 0x2a, 0x00] : [0x4d, 0x4d, 0x00, 0x2a]);
	view.setUint32(4, 8, little);
	let cursor = 8;

	const place = (ifd: FixtureIfd): number => {
		const children = ifd.children ?? [];
		const all: FixtureEntry[] = [
			...ifd.entries,
			...children.map((child) => ({ tag: child.tag, long: 0 })),
		].sort((a, b) => a.tag - b.tag);
		const at = cursor;
		cursor += 2 + all.length * 12 + 4;
		view.setUint16(at, all.length, little);
		const slots = new Map<number, number>();
		all.forEach((entry, i) => {
			const slot = at + 2 + i * 12;
			const { type, count, bytes } = encodeValue(entry, little);
			view.setUint16(slot, entry.tag, little);
			view.setUint16(slot + 2, type, little);
			view.setUint32(slot + 4, count, little);
			if (bytes.length <= 4) {
				buffer.set(bytes, slot + 8);
			} else {
				view.setUint32(slot + 8, cursor, little);
				buffer.set(bytes, cursor);
				cursor += bytes.length + (bytes.length % 2);
			}
			slots.set(entry.tag, slot);
		});
		for (const child of children) {
			const childAt = place(child.ifd);
			view.setUint32((slots.get(child.tag) ?? 0) + 8, childAt, little);
		}
		return at;
	};

	place(ifd0);
	return buffer.slice(0, cursor);
}

/** A typical phone photo's EXIF: camera, serial, date and a San Francisco GPS fix. */
export function phoneTiff(little = true): Uint8Array {
	return buildTiff(
		{
			entries: [
				{ tag: 0x010f, text: "Apple" },
				{ tag: 0x0110, text: "iPhone 15 Pro" },
				{ tag: 0x0112, short: 6 },
			],
			children: [
				{
					tag: 0x8769,
					ifd: {
						entries: [
							{ tag: 0x9003, text: "2024:06:01 14:22:03" },
							{ tag: 0xa431, text: "F2LXK1234ABC" },
						],
					},
				},
				{
					tag: 0x8825,
					ifd: {
						entries: [
							{ tag: 1, text: "N" },
							{
								tag: 2,
								rationals: [
									[37, 1],
									[46, 1],
									[2994, 100],
								],
							},
							{ tag: 3, text: "W" },
							{
								tag: 4,
								rationals: [
									[122, 1],
									[25, 1],
									[994, 100],
								],
							},
						],
					},
				},
			],
		},
		little,
	);
}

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

const EXIF_ID = [0x45, 0x78, 0x69, 0x66, 0x00, 0x00];

/** A JPEG-shaped byte string: SOI, JFIF APP0, optional EXIF APP1, SOS, EOI. */
export function fakeJpeg(tiff?: Uint8Array): Uint8Array {
	const app0 = [
		0xff,
		0xe0,
		0x00,
		0x10,
		...new TextEncoder().encode("JFIF\0"),
		1,
		1,
		0,
		0,
		1,
		0,
		1,
		0,
		0,
	];
	const parts: (Uint8Array | number[])[] = [[0xff, 0xd8], app0];
	if (tiff) {
		const length = 2 + 6 + tiff.length;
		parts.push([0xff, 0xe1, length >> 8, length & 0xff], EXIF_ID, tiff);
	}
	parts.push([0xff, 0xda, 0x00, 0x02, 0x11, 0x22, 0xff, 0xd9]);
	return concat(...parts);
}

/** A 1×1 PNG's bytes (signature, IHDR, IDAT, IEND). */
export const TINY_PNG = Uint8Array.from(
	atob(
		"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
	),
	(char) => char.charCodeAt(0),
);

/** A 3×2 lossy WebP (VP8). */
export const TINY_WEBP = Uint8Array.from(
	atob(
		"UklGRjgAAABXRUJQVlA4ICwAAACQAQCdASoDAAIAAsBMJaACdLoAA5gA/u+ax9CjZRKpf/SbP+Js/4mz45gAAA==",
	),
	(char) => char.charCodeAt(0),
);

/** A HEIC-shaped byte string: ftyp box, then an EXIF item somewhere later. */
export function fakeHeic(tiff: Uint8Array): Uint8Array {
	const ftyp = concat(
		[0x00, 0x00, 0x00, 0x18],
		new TextEncoder().encode("ftypheic"),
		[0, 0, 0, 0],
		new TextEncoder().encode("mif1heic"),
	);
	const padding = new Uint8Array(64).fill(0x20);
	return concat(
		ftyp,
		padding,
		[0, 0, 0, 6],
		EXIF_ID,
		tiff,
		new Uint8Array(500),
	);
}
