import { expect, test } from "@playwright/test";

test("searches post bodies and restores the filtered stream", async ({
	page,
}) => {
	await page.goto("/blog/");
	await page.getByRole("button", { name: "Posts" }).click();
	const search = page.getByRole("searchbox");
	await search.fill("Firefox");
	const results = page.locator(".blog-search__results");
	await expect(results.getByRole("link")).toHaveText("Adblocking Solutions");
	await expect(results.locator("p")).not.toBeEmpty();
	await expect(page.locator("#stream")).toBeHidden();
	await search.fill("zzqxzz");
	await expect(page.getByRole("status")).toContainText("No posts found");
	await search.clear();
	await expect(page.locator("#stream")).toBeVisible();
	await expect(page.getByRole("button", { name: "Posts" })).toHaveAttribute(
		"aria-pressed",
		"true",
	);
});

test("post metadata points to a generated social card", async ({ page }) => {
	const slug = "2025/why-i-chose-astro";
	await page.goto(`/posts/${slug}/`);
	const image = `https://ajustinjames.com/og/${slug}.png`;
	for (const selector of [
		'meta[property="og:image"]',
		'meta[name="twitter:image"]',
	]) {
		await expect(page.locator(selector)).toHaveAttribute("content", image);
	}
	const response = await page.request.get(new URL(image).pathname);
	expect(response.headers()["content-type"]).toContain("image/png");
	const png = await response.body();
	expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
});

for (const colorScheme of ["light", "dark"] as const) {
	test(`copies each feed URL on mobile in ${colorScheme} mode`, async ({
		page,
		context,
	}) => {
		await context.grantPermissions(["clipboard-read", "clipboard-write"]);
		await page.setViewportSize({ width: 390, height: 844 });
		await page.emulateMedia({ colorScheme });
		await page.goto("/blog/");
		await page.getByRole("main").getByText("Subscribe via RSS").click();
		await expect(page.locator("html")).toHaveAttribute(
			"data-theme",
			colorScheme,
		);
		await expect(page.locator(".feeds__row")).toHaveCount(4);
		for (const row of await page.locator(".feeds__row").all()) {
			const path = await row.getByRole("link").getAttribute("href");
			await row.getByRole("button").click();
			await expect
				.poll(() => page.evaluate(() => navigator.clipboard.readText()))
				.toBe(`https://ajustinjames.com${path}`);
			const feed = await page.request.get(path!);
			expect(await feed.text()).toContain("<rss");
		}
		expect(
			await page.evaluate(() => document.documentElement.scrollWidth),
		).toBeLessThanOrEqual(390);
	});
}
