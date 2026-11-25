import { tmpdir } from "node:os";
import { join } from "node:path";

/** Where the browser tests run: their own port and their own database. */
export const E2E_PORT = 3210;
export const E2E_URL = `http://localhost:${E2E_PORT}`;
export const E2E_DIR = join(tmpdir(), "oraia-e2e");

export const E2E_ADMIN = {
	email: "owner@e2e.test",
	password: "e2e-owner-password",
};
