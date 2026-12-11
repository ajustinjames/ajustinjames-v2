// A minimal zip writer. Photos are already compressed, so entries are stored
// as they are (no deflate), which keeps this small and fast.

import { crc32 } from "./crc32.ts";

export interface ZipEntry {
	name: string;
	data: Uint8Array;
	/** Modified time shown in the archive. Defaults to now. */
	date?: Date;
}

const UTF8_FLAG = 0x0800;
const VERSION = 20;

function dosTime(date: Date): { time: number; date: number } {
	const year = Math.max(1980, Math.min(2107, date.getFullYear()));
	return {
		time:
			(date.getHours() << 11) |
			(date.getMinutes() << 5) |
			Math.floor(date.getSeconds() / 2),
		date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
	};
}

/** Builds a stored (uncompressed) .zip archive. */
export function createZip(entries: ZipEntry[]): Uint8Array {
	const encoder = new TextEncoder();
	const locals: Uint8Array[] = [];
	const centrals: Uint8Array[] = [];
	let offset = 0;

	for (const entry of entries) {
		const name = encoder.encode(entry.name);
		const crc = crc32(entry.data);
		const size = entry.data.length;
		const stamp = dosTime(entry.date ?? new Date());
		if (offset + size > 0xffffffff) {
			throw new Error("The zip is too large (over 4 GB).");
		}

		const local = new Uint8Array(30 + name.length);
		const lv = new DataView(local.buffer);
		lv.setUint32(0, 0x04034b50, true);
		lv.setUint16(4, VERSION, true);
		lv.setUint16(6, UTF8_FLAG, true);
		lv.setUint16(8, 0, true); // stored
		lv.setUint16(10, stamp.time, true);
		lv.setUint16(12, stamp.date, true);
		lv.setUint32(14, crc, true);
		lv.setUint32(18, size, true);
		lv.setUint32(22, size, true);
		lv.setUint16(26, name.length, true);
		lv.setUint16(28, 0, true);
		local.set(name, 30);

		const central = new Uint8Array(46 + name.length);
		const cv = new DataView(central.buffer);
		cv.setUint32(0, 0x02014b50, true);
		cv.setUint16(4, VERSION, true);
		cv.setUint16(6, VERSION, true);
		cv.setUint16(8, UTF8_FLAG, true);
		cv.setUint16(10, 0, true);
		cv.setUint16(12, stamp.time, true);
		cv.setUint16(14, stamp.date, true);
		cv.setUint32(16, crc, true);
		cv.setUint32(20, size, true);
		cv.setUint32(24, size, true);
		cv.setUint16(28, name.length, true);
		cv.setUint32(42, offset, true);
		central.set(name, 46);

		locals.push(local, entry.data);
		centrals.push(central);
		offset += local.length + size;
	}

	const centralSize = centrals.reduce((sum, part) => sum + part.length, 0);
	const end = new Uint8Array(22);
	const ev = new DataView(end.buffer);
	ev.setUint32(0, 0x06054b50, true);
	ev.setUint16(8, entries.length, true);
	ev.setUint16(10, entries.length, true);
	ev.setUint32(12, centralSize, true);
	ev.setUint32(16, offset, true);

	const out = new Uint8Array(offset + centralSize + end.length);
	let at = 0;
	for (const part of [...locals, ...centrals, end]) {
		out.set(part, at);
		at += part.length;
	}
	return out;
}

/** Makes names unique, case-insensitively: `a.jpg`, `a (2).jpg`, … */
export function uniqueNames(names: string[]): string[] {
	const used = new Set<string>();
	return names.map((name) => {
		const dot = name.lastIndexOf(".");
		const base = dot > 0 ? name.slice(0, dot) : name;
		const ext = dot > 0 ? name.slice(dot) : "";
		let candidate = name;
		for (let n = 2; used.has(candidate.toLowerCase()); n++) {
			candidate = `${base} (${n})${ext}`;
		}
		used.add(candidate.toLowerCase());
		return candidate;
	});
}
