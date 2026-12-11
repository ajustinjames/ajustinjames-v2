import { defineConfig } from "@playwright/test";

const baseURL = "http://127.0.0.1:4321";

export default defineConfig({
	testDir: "./e2e",
	use: { browserName: "chromium", baseURL },
	webServer: {
		// --ignore-lock keeps Astro from backgrounding the server when it detects a coding agent.
		command: "npm run preview -- --host 127.0.0.1 --port 4321 --ignore-lock",
		url: baseURL,
	},
});
