import { describe, expect, it } from "vitest";
import { crc32 } from "./crc32.ts";
import { createZip, uniqueNames } from "./zip.ts";

const text = (value: string) => new TextEncoder().encode(value);

describe("crc32", () => {
	it("matches the standard check value", () => {
		expect(crc32(text("123456789"))).toBe(0xcbf43926);
		expect(crc32(new Uint8Array())).toBe(0);
	});

	it("can be computed in parts", () => {
		expect(crc32(text("6789"), crc32(text("12345")))).toBe(0xcbf43926);
	});
});

describe("createZip", () => {
	const date = new Date(2024, 5, 1, 14, 22, 4);
	const zip = createZip([
		{ name: "a.jpg", data: text("hello"), date },
		{ name: "café.webp", data: text("world!"), date },
	]);
	const view = new DataView(zip.buffer);

	it("writes local headers, a central directory and an end record", () => {
		expect(view.getUint32(0, true)).toBe(0x04034b50);
		const end = zip.length - 22;
		expect(view.getUint32(end, true)).toBe(0x06054b50);
		expect(view.getUint16(end + 10, true)).toBe(2);
		const centralSize = view.getUint32(end + 12, true);
		const centralStart = view.getUint32(end + 16, true);
		expect(centralStart + centralSize).toBe(end);
		expect(view.getUint32(centralStart, true)).toBe(0x02014b50);
	});

	it("stores data uncompressed with its CRC and size", () => {
		expect(view.getUint16(8, true)).toBe(0);
		expect(view.getUint32(14, true)).toBe(crc32(text("hello")));
		expect(view.getUint32(18, true)).toBe(5);
		expect(new TextDecoder().decode(zip.subarray(30, 35))).toBe("a.jpg");
		expect(new TextDecoder().decode(zip.subarray(35, 40))).toBe("hello");
	});

	it("marks names as UTF-8 and points each entry at its header", () => {
		const centralStart = view.getUint32(zip.length - 22 + 16, true);
		const second = centralStart + 46 + "a.jpg".length;
		expect(view.getUint16(second + 8, true) & 0x0800).toBe(0x0800);
		const localAt = view.getUint32(second + 42, true);
		expect(localAt).toBe(30 + 5 + 5);
		expect(view.getUint32(localAt, true)).toBe(0x04034b50);
		const nameLength = view.getUint16(localAt + 26, true);
		expect(
			new TextDecoder().decode(
				zip.subarray(localAt + 30, localAt + 30 + nameLength),
			),
		).toBe("café.webp");
	});

	it("stores the DOS date and time", () => {
		const time = view.getUint16(10, true);
		const day = view.getUint16(12, true);
		expect(time >> 11).toBe(14);
		expect((time >> 5) & 0x3f).toBe(22);
		expect((time & 0x1f) * 2).toBe(4);
		expect((day >> 9) + 1980).toBe(2024);
		expect((day >> 5) & 0xf).toBe(6);
		expect(day & 0x1f).toBe(1);
	});

	it("writes an empty archive", () => {
		expect(createZip([]).length).toBe(22);
	});
});

describe("uniqueNames", () => {
	it("numbers repeats, ignoring case", () => {
		expect(
			uniqueNames(["a.jpg", "b.jpg", "A.jpg", "a.jpg", "a (2).jpg"]),
		).toEqual(["a.jpg", "b.jpg", "A (2).jpg", "a (3).jpg", "a (2) (2).jpg"]);
	});

	it("handles names without an extension", () => {
		expect(uniqueNames(["photo", "photo"])).toEqual(["photo", "photo (2)"]);
	});
});
