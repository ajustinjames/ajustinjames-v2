import { describe, expect, it } from "vitest";
import {
	formatBytes,
	formatDimensions,
	percentSaved,
	savingsLabel,
	targetSize,
} from "./size.ts";

describe("targetSize", () => {
	it("scales landscape photos by width", () => {
		expect(targetSize(4032, 3024, 1600)).toEqual({ width: 1600, height: 1200 });
	});

	it("scales portrait photos by height", () => {
		expect(targetSize(3024, 4032, 1080)).toEqual({ width: 810, height: 1080 });
	});

	it("scales squares", () => {
		expect(targetSize(3000, 3000, 2048)).toEqual({ width: 2048, height: 2048 });
	});

	it("never upscales", () => {
		expect(targetSize(800, 600, 1600)).toEqual({ width: 800, height: 600 });
		expect(targetSize(1600, 900, 1600)).toEqual({ width: 1600, height: 900 });
	});

	it("keeps the full size when there's no limit", () => {
		expect(targetSize(8064, 6048, null)).toEqual({ width: 8064, height: 6048 });
	});

	it("keeps thin images at least 1 px", () => {
		expect(targetSize(10000, 2, 1000)).toEqual({ width: 1000, height: 1 });
	});
});

describe("formatBytes", () => {
	it("uses decimal units", () => {
		expect(formatBytes(0)).toBe("0 B");
		expect(formatBytes(999)).toBe("999 B");
		expect(formatBytes(1000)).toBe("1.0 KB");
		expect(formatBytes(812_400)).toBe("812 KB");
		expect(formatBytes(4_180_000)).toBe("4.2 MB");
		expect(formatBytes(23_400_000)).toBe("23 MB");
		expect(formatBytes(999_700)).toBe("1.0 MB");
		expect(formatBytes(2_500_000_000)).toBe("2.5 GB");
	});

	it("shows a dash for bad input", () => {
		expect(formatBytes(-1)).toBe("–");
		expect(formatBytes(Number.NaN)).toBe("–");
	});
});

describe("savings", () => {
	it("rounds the percent saved", () => {
		expect(percentSaved(4_000_000, 600_000)).toBe(85);
		expect(percentSaved(100, 104)).toBe(-4);
		expect(percentSaved(0, 10)).toBe(0);
	});

	it("labels savings, growth and no change", () => {
		expect(savingsLabel(1000, 380)).toBe("62% saved");
		expect(savingsLabel(1000, 1040)).toBe("4% larger");
		expect(savingsLabel(1000, 1001)).toBe("No change");
	});

	it("formats dimensions", () => {
		expect(formatDimensions({ width: 4032, height: 3024 })).toBe("4032 × 3024");
	});
});
