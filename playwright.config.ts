import { defineConfig } from "@playwright/test";

const baseURL = "http://127.0.0.1:4321";

export default defineConfig({
	testDir: "./e2e",
	use: { browserName: "chromium", baseURL },
	webServer: {
		command: "npm run preview -- --host 127.0.0.1 --port 4321",
		url: baseURL,
	},
});
