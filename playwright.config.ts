import { join } from "node:path";
import { defineConfig, devices } from "@playwright/test";

import { E2E_ADMIN, E2E_DIR, E2E_PORT, E2E_URL } from "./e2e/env";

/**
 * Browser tests: `bun run test:e2e`. They start their own dev server on port
 * 3210 with a fresh database in the temp folder, so the shop's own data and
 * a dev server on 3000 are left alone.
 */
export default defineConfig({
	testDir: "e2e",
	// The specs share one shop and build on each other's orders, in order.
	fullyParallel: false,
	workers: 1,
	retries: 0,
	timeout: 60_000,
	expect: { timeout: 15_000 },
	reporter: [
		["list"],
		["html", { open: "never", outputFolder: "e2e/.report" }],
	],
	outputDir: "e2e/.results",
	use: {
		baseURL: E2E_URL,
		trace: "retain-on-failure",
		screenshot: "only-on-failure",
	},
	projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
	webServer: {
		command: `bun e2e/prepare.ts && bun --bun vite dev --port ${E2E_PORT} --strictPort`,
		url: E2E_URL,
		reuseExistingServer: false,
		timeout: 120_000,
		stdout: "ignore",
		stderr: "pipe",
		env: {
			DATABASE_PATH: join(E2E_DIR, "oraia.sqlite"),
			UPLOAD_DIR: join(E2E_DIR, "uploads"),
			ADMIN_EMAIL: E2E_ADMIN.email,
			ADMIN_PASSWORD: E2E_ADMIN.password,
			BETTER_AUTH_URL: E2E_URL,
		},
	},
});
