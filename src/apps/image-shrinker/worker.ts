// Encodes photos off the main thread so big batches don't freeze the page.
import { type EncodeRequest, encode } from "./encode.ts";

self.addEventListener("message", async (event: MessageEvent<EncodeRequest>) => {
	self.postMessage(await encode(event.data));
});
