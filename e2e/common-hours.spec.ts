import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

for (const builtIn of [true, false]) {
	test(`a shared New York meeting keeps its home time across spring forward (${builtIn ? "built-in Temporal" : "Temporal polyfill"})`, async ({
		page,
	}) => {
		// The polyfill bundles JSBI; the app's own scripts never mention it.
		const scripts: Promise<string>[] = [];
		page.on("response", (response) => {
			if (
				new URL(response.url()).pathname.endsWith(".js") &&
				response.status() === 200
			)
				scripts.push(response.text());
		});
		if (!builtIn) {
			// Browsers without Temporal fetch the polyfill on demand.
			await page.addInitScript(() => {
				Reflect.deleteProperty(globalThis, "Temporal");
			});
		}

		const path = "/apps/time-zone-planner/";
		await page.goto(
			path +
				"?c=America%2FNew_York&c=Europe%2FLondon&d=2026-03-07&t=09%3A00&m=90&h=24",
		);
		const summary = page.locator("#tzp-sum-time");
		await expect(summary).toContainText("09:00 – 10:30");
		await expect(summary).toContainText("New York time");

		await page.getByRole("button", { name: "Next day" }).click();
		await expect(page.locator("#tzp-date")).toHaveValue("2026-03-08");
		await expect(summary).toContainText("09:00 – 10:30");

		const downloadEvent = page.waitForEvent("download");
		await page.getByRole("button", { name: "Download .ics" }).click();
		const download = await downloadEvent;
		const lines = (await readFile(await download.path(), "utf8")).split(
			/\r?\n/,
		);
		// 09:00 EDT is 13:00 UTC. The end is 90 minutes later.
		expect(lines).toContain("DTSTART:20260308T130000Z");
		expect(lines).toContain("DTEND:20260308T143000Z");

		const loadedPolyfill = (await Promise.all(scripts)).some((source) =>
			source.includes("JSBI"),
		);
		expect(loadedPolyfill).toBe(!builtIn);

		// Clock preference persists across reloads. Meeting dates are session-only.
		const clock = page.getByRole("button", { name: "12h" });
		await clock.click();
		await expect(page).toHaveURL(path);
		await page.reload();
		await expect(clock).toHaveAttribute("aria-pressed", "true");
	});
}
