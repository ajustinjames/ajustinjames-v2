import { readFile } from "node:fs/promises";
import { expect, type Page, test } from "@playwright/test";

const camera = "Photo Trim Test Camera";
const trailer = Buffer.from("PRIVATE-TRAILER");
test.use({ viewport: { width: 390, height: 844 } });

async function trim(
	page: Page,
	name: string,
	buffer: Buffer,
	mimeType: string,
) {
	const chooser = page.waitForEvent("filechooser");
	await page.getByRole("button", { name: "Choose Photos" }).click();
	await (await chooser).setFiles({ name, mimeType, buffer });
	const download = page.waitForEvent("download");
	await page
		.getByRole("button", { name: `Download ${name}`, exact: true })
		.click();
	const file = await download;
	expect(file.suggestedFilename()).toBe(name);
	return readFile(await file.path());
}

async function dimensions(page: Page, bytes: Buffer, mimeType: string) {
	return page.evaluate(
		async ({ base64, mimeType }) => {
			const image = new Image();
			image.src = `data:${mimeType};base64,${base64}`;
			await image.decode();
			return [image.naturalWidth, image.naturalHeight];
		},
		{ base64: bytes.toString("base64"), mimeType },
	);
}

test.beforeEach(async ({ page }) => {
	await page.goto("/apps/image-shrinker/");
});

for (const keep of [false, true]) {
	test(`${keep ? "keeps" : "removes"} JPEG EXIF camera model`, async ({
		page,
	}) => {
		const input = await readFile(
			new URL("./fixtures/camera.jpg", import.meta.url),
		);
		const header = Buffer.from("Exif\0\0");
		expect(input.includes(header)).toBe(true);
		expect(input.includes(Buffer.from(camera))).toBe(true);
		if (keep) await page.getByRole("switch").uncheck();
		const output = await trim(page, "camera.jpg", input, "image/jpeg");
		expect(output.includes(header)).toBe(keep);
		expect(output.includes(Buffer.from(camera))).toBe(keep);
		expect(output.equals(input)).toBe(false);
		expect(await dimensions(page, output, "image/jpeg")).toEqual([45, 31]);
	});
}

test("discards a PNG trailer even when re-encoding makes the file larger", async ({
	page,
}) => {
	await page.emulateMedia({ colorScheme: "dark" });
	await page.reload();
	const png = await readFile(
		new URL("./fixtures/compact.png", import.meta.url),
	);
	const input = Buffer.concat([png, trailer]);
	await page.getByRole("radio", { name: "PNG", exact: true }).check();
	const output = await trim(page, "compact.png", input, "image/png");
	expect(output.includes(trailer)).toBe(false);
	expect(output.length).toBeGreaterThan(input.length);
	expect(output.subarray(-8)).toEqual(png.subarray(-8)); // IEND and its CRC
	expect(await dimensions(page, output, "image/png")).toEqual([128, 96]);
});
