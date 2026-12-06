// Runs encode jobs one at a time in a worker, or on the page when the browser
// can't encode off the main thread. A newer job for the same photo replaces
// one that hasn't started yet. Each job builds its request only when its turn
// comes, so a batch that has to be decoded on the page (HEIC in Safari) holds
// one full-size bitmap at a time rather than one per photo.

import {
	type EncodeRequest,
	type EncodeResult,
	encode,
	hasOffscreenCanvas,
} from "./encode.ts";

/**
 * Builds the request when the job starts. Returns a failed result when the
 * photo can't be decoded, or null when the job is no longer wanted.
 */
export type PrepareJob = () => Promise<EncodeRequest | EncodeResult | null>;

interface Queued {
	id: string;
	prepare: PrepareJob;
	resolve: (result: EncodeResult | null) => void;
}

export class Processor {
	#worker: Worker | null = null;
	#queue: Queued[] = [];
	#running: Queued | null = null;

	constructor() {
		if (!hasOffscreenCanvas() || typeof Worker === "undefined") return;
		try {
			this.#worker = new Worker(new URL("./worker.ts", import.meta.url), {
				type: "module",
			});
			this.#worker.addEventListener("message", (event) =>
				this.#finish(event.data as EncodeResult),
			);
			this.#worker.addEventListener("error", () => {
				// The worker failed to load: carry on without it.
				this.#worker = null;
				const running = this.#running;
				this.#running = null;
				// A fresh entry, so a prepare still in flight for the old one stops.
				if (running) this.#queue.unshift({ ...running });
				void this.#next();
			});
		} catch {
			this.#worker = null;
		}
	}

	/** Resolves with the result, or null if a newer job for the photo replaced it. */
	run(id: string, prepare: PrepareJob): Promise<EncodeResult | null> {
		return new Promise((resolve) => {
			this.cancel(id);
			this.#queue.push({ id, prepare, resolve });
			void this.#next();
		});
	}

	/** Drops queued jobs for a photo that was removed. */
	cancel(id: string): void {
		this.#queue = this.#queue.filter((queued) => {
			if (queued.id !== id) return true;
			queued.resolve(null);
			return false;
		});
	}

	get busy(): boolean {
		return this.#running !== null || this.#queue.length > 0;
	}

	async #next(): Promise<void> {
		if (this.#running) return;
		const queued = this.#queue.shift();
		if (!queued) return;
		this.#running = queued;
		let request: EncodeRequest | EncodeResult | null;
		try {
			request = await queued.prepare();
		} catch {
			request = null;
		}
		if (this.#running !== queued) {
			// The worker failed while this was preparing and the job was requeued.
			if (
				request &&
				"source" in request &&
				request.source instanceof ImageBitmap
			) {
				request.source.close();
			}
			return;
		}
		if (!request || "ok" in request) {
			this.#running = null;
			queued.resolve(request);
			void this.#next();
			return;
		}
		if (this.#worker) {
			const transfer =
				request.source instanceof ImageBitmap ? [request.source] : [];
			this.#worker.postMessage(request, transfer);
		} else {
			encode(request).then((result) => this.#finish(result));
		}
	}

	#finish(result: EncodeResult): void {
		const running = this.#running;
		this.#running = null;
		running?.resolve(result);
		void this.#next();
	}
}
