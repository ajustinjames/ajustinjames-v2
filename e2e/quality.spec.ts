// Guards the Lighthouse results that code changes tend to break: accessibility
// and layout shift, on every built page. Performance scores aren't checked here
// because they vary too much between CI runs.
import { globSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

const paths = globSync("**/*.html", { cwd: "dist" })
	.map((file) => `/${file.replace(/index\.html$/, "")}`)
	.sort();

const viewports = {
	phone: { width: 390, height: 844 },
	desktop: { width: 1350, height: 940 },
};

test.describe.configure({ mode: "parallel" });

// Third-party scripts (Turnstile, analytics) aren't ours to test and need network.
test.beforeEach(({ context, baseURL }) =>
	context.route(
		(url) => url.origin !== baseURL,
		(route) => route.abort(),
	),
);

/** Loads a page with scripts and fonts held back until after first paint, as on
    a slow connection, and returns the elements that moved when they arrived. */
async function layoutShifts(page: Page, path: string) {
	await page.route("**/*", async (route) => {
		if (["script", "font"].includes(route.request().resourceType())) {
			await page.waitForFunction(
				() => performance.getEntriesByName("first-contentful-paint").length,
			);
		}
		await route.fallback();
	});
	await page.goto(path, { waitUntil: "networkidle" });
	return page.evaluate(
		() =>
			new Promise<{ score: number; moved: string[] }>((resolve) => {
				new PerformanceObserver((list) => {
					const shifts = list.getEntries() as (PerformanceEntry & {
						value: number;
						sources: { node: Node | null }[];
					})[];
					resolve({
						score: shifts.reduce((sum, shift) => sum + shift.value, 0),
						moved: shifts.flatMap((shift) =>
							shift.sources.map(({ node }) =>
								node instanceof Element
									? node.outerHTML.slice(0, 120)
									: (node?.textContent ?? ""),
							),
						),
					});
				}).observe({ type: "layout-shift", buffered: true });
				setTimeout(() => resolve({ score: 0, moved: [] }), 500);
			}),
	);
}

for (const path of paths) {
	for (const colorScheme of ["light", "dark"] as const) {
		test(`${path} is accessible in ${colorScheme} mode`, async ({ page }) => {
			await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
			await page.goto(path, { waitUntil: "networkidle" });
			const { violations } = await new AxeBuilder({ page }).analyze();
			expect(
				violations.map(({ id, nodes }) => ({
					id,
					nodes: nodes.map((node) => `${node.html} ${node.failureSummary}`),
				})),
			).toEqual([]);
		});
	}

	for (const [name, viewport] of Object.entries(viewports)) {
		test(`${path} doesn't shift while loading on ${name}`, async ({ page }) => {
			await page.setViewportSize(viewport);
			const { score, moved } = await layoutShifts(page, path);
			// Leaves room for fonts that differ between macOS and CI. Lighthouse
			// starts to mark a page down soon after this.
			expect(score, moved.join("\n")).toBeLessThan(0.04);
		});
	}
}
