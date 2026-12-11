// Decodes, resizes and re-encodes one photo through a canvas. Runs in the
// worker, or on the page when the browser has no OffscreenCanvas.

import { insertExif } from "./core/exif-write.ts";
import { targetSize } from "./core/size.ts";

export interface EncodeRequest {
	id: string;
	job: number;
	/** The file, or a bitmap the page decoded when the worker couldn't. */
	source: Blob | ImageBitmap;
	maxSide: number | null;
	mime: string;
	/** 40–100. Ignored for PNG. */
	quality: number;
	/** EXIF to write back into the new file, or null to leave it out. */
	exif: Uint8Array | null;
	/** Also make a small thumbnail (for the list and the page background). */
	wantThumb: boolean;
}

export type EncodeResult =
	| {
			id: string;
			job: number;
			ok: true;
			blob: Blob;
			width: number;
			height: number;
			srcWidth: number;
			srcHeight: number;
			thumb: Blob | null;
			metadataKept: boolean;
	  }
	| { id: string; job: number; ok: false; reason: "decode" | "encode" };

const THUMB_SIDE = 160;

type AnyCanvas = OffscreenCanvas | HTMLCanvasElement;

export const hasOffscreenCanvas = (): boolean =>
	typeof OffscreenCanvas !== "undefined" &&
	"convertToBlob" in OffscreenCanvas.prototype;

function makeCanvas(width: number, height: number): AnyCanvas {
	if (hasOffscreenCanvas()) return new OffscreenCanvas(width, height);
	const canvas = document.createElement("canvas");
	canvas.width = width;
	canvas.height = height;
	return canvas;
}

function toBlob(
	canvas: AnyCanvas,
	type: string,
	quality?: number,
): Promise<Blob | null> {
	if ("convertToBlob" in canvas) {
		return canvas.convertToBlob({ type, quality }).catch(() => null);
	}
	return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

function draw(
	bitmap: ImageBitmap,
	width: number,
	height: number,
	opaque: boolean,
): AnyCanvas {
	const canvas = makeCanvas(width, height);
	const context = canvas.getContext("2d") as
		| OffscreenCanvasRenderingContext2D
		| CanvasRenderingContext2D
		| null;
	if (!context) throw new Error("No 2D canvas");
	if (opaque) {
		// JPEG has no transparency: put see-through pixels on white, not black.
		context.fillStyle = "#ffffff";
		context.fillRect(0, 0, width, height);
	}
	context.imageSmoothingEnabled = true;
	context.imageSmoothingQuality = "high";
	context.drawImage(bitmap, 0, 0, width, height);
	return canvas;
}

/** Whether this browser's canvas can write `mime` (Safari can't write WebP). */
export async function canEncode(mime: string): Promise<boolean> {
	try {
		// Chrome won't encode a canvas that has no rendering context yet.
		const canvas = makeCanvas(2, 2);
		const context = canvas.getContext("2d") as
			| OffscreenCanvasRenderingContext2D
			| CanvasRenderingContext2D
			| null;
		context?.fillRect(0, 0, 1, 1);
		const blob = await toBlob(canvas, mime, 0.8);
		return blob?.type === mime;
	} catch {
		return false;
	}
}

export async function encode(request: EncodeRequest): Promise<EncodeResult> {
	const { id, job } = request;
	let bitmap: ImageBitmap;
	try {
		bitmap =
			request.source instanceof Blob
				? await createImageBitmap(request.source, {
						imageOrientation: "from-image",
					})
				: request.source;
	} catch {
		return { id, job, ok: false, reason: "decode" };
	}

	try {
		const srcWidth = bitmap.width;
		const srcHeight = bitmap.height;
		const size = targetSize(srcWidth, srcHeight, request.maxSide);
		const opaque = request.mime === "image/jpeg";
		const quality =
			request.mime === "image/png" ? undefined : request.quality / 100;
		const encoded = await toBlob(
			draw(bitmap, size.width, size.height, opaque),
			request.mime,
			quality,
		);
		if (!encoded || encoded.type !== request.mime) {
			return { id, job, ok: false, reason: "encode" };
		}

		let blob = encoded;
		let metadataKept = false;
		if (request.exif) {
			const bytes = new Uint8Array(await encoded.arrayBuffer());
			const withExif = insertExif(bytes, request.exif);
			if (withExif) {
				blob = new Blob([withExif as Uint8Array<ArrayBuffer>], {
					type: request.mime,
				});
				metadataKept = true;
			}
		}

		let thumb: Blob | null = null;
		if (request.wantThumb) {
			const thumbSize = targetSize(srcWidth, srcHeight, THUMB_SIDE);
			thumb = await toBlob(
				draw(bitmap, thumbSize.width, thumbSize.height, true),
				"image/jpeg",
				0.7,
			);
		}

		return {
			id,
			job,
			ok: true,
			blob,
			width: size.width,
			height: size.height,
			srcWidth,
			srcHeight,
			thumb,
			metadataKept,
		};
	} catch {
		return { id, job, ok: false, reason: "encode" };
	} finally {
		bitmap.close();
	}
}
