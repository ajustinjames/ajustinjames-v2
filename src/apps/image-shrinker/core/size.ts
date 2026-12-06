// Target-size math and the size and savings labels shown in the page.

export interface Dimensions {
	width: number;
	height: number;
}

/**
 * Scales `width`×`height` so its longest side is at most `maxSide`, keeping the
 * aspect ratio. Never upscales. `null` keeps the original size.
 */
export function targetSize(
	width: number,
	height: number,
	maxSide: number | null,
): Dimensions {
	const longest = Math.max(width, height);
	if (maxSide === null || longest <= maxSide) return { width, height };
	const scale = maxSide / longest;
	return width >= height
		? { width: maxSide, height: Math.max(1, Math.round(height * scale)) }
		: { width: Math.max(1, Math.round(width * scale)), height: maxSide };
}

export function formatDimensions({ width, height }: Dimensions): string {
	return `${width} × ${height}`;
}

/** Decimal units, like Finder and most file pickers: `812 KB`, `4.2 MB`. */
export function formatBytes(bytes: number): string {
	if (!Number.isFinite(bytes) || bytes < 0) return "–";
	if (bytes < 1000) return `${Math.round(bytes)} B`;
	const units = ["KB", "MB", "GB"];
	let value = bytes / 1000;
	let unit = 0;
	while (value >= 999.5 && unit < units.length - 1) {
		value /= 1000;
		unit += 1;
	}
	const digits = value < 9.95 ? 1 : 0;
	return `${value.toFixed(digits)} ${units[unit]}`;
}

/** Whole-number percent saved. Negative when the new file is bigger. */
export function percentSaved(before: number, after: number): number {
	if (before <= 0) return 0;
	return Math.round((1 - after / before) * 100);
}

/** `62% saved`, `4% larger` or `No change`. */
export function savingsLabel(before: number, after: number): string {
	const percent = percentSaved(before, after);
	if (percent > 0) return `${percent}% saved`;
	if (percent < 0) return `${-percent}% larger`;
	return "No change";
}
