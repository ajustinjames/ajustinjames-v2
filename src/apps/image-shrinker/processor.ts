// Runs encode jobs one at a time in a worker, or on the page when the browser
// can't encode off the main thread. A newer job for the same photo replaces
// one that hasn't started yet.

import {
	type EncodeRequest,
	type EncodeResult,
	encode,
	hasOffscreenCanvas,
} from "./encode.ts";

interface Queued {
	request: EncodeRequest;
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
				if (running) this.#queue.unshift(running);
				this.#next();
			});
		} catch {
			this.#worker = null;
		}
	}

	/** Resolves with the result, or null if a newer job for the photo replaced it. */
	run(request: EncodeRequest): Promise<EncodeResult | null> {
		return new Promise((resolve) => {
			this.#queue = this.#queue.filter((queued) => {
				if (queued.request.id !== request.id) return true;
				queued.resolve(null);
				return false;
			});
			this.#queue.push({ request, resolve });
			this.#next();
		});
	}

	/** Drops queued jobs for a photo that was removed. */
	cancel(id: string): void {
		this.#queue = this.#queue.filter((queued) => {
			if (queued.request.id !== id) return true;
			queued.resolve(null);
			return false;
		});
	}

	get busy(): boolean {
		return this.#running !== null || this.#queue.length > 0;
	}

	#next(): void {
		if (this.#running) return;
		const queued = this.#queue.shift();
		if (!queued) return;
		this.#running = queued;
		const { request } = queued;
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
		this.#next();
	}
}
