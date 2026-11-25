/**
 * Builds a fresh, throwaway database for the browser tests, then exits; the
 * dev server starts on it next (see playwright.config.ts). Never touches the
 * shop's own data: it refuses any path outside the e2e folder.
 *
 * The owner account (E2E_ADMIN in ./env.ts) is created by the server on its
 * first start, from ADMIN_EMAIL and ADMIN_PASSWORD.
 */
import { rmSync } from "node:fs";
import { dirname } from "node:path";

const path = process.env.DATABASE_PATH ?? "";
if (!path.includes("oraia-e2e")) {
	throw new Error(`Refusing to reset ${path || "an unset DATABASE_PATH"}.`);
}
rmSync(dirname(path), { recursive: true, force: true });

const { getDb } = await import("~/server/db");
const db = getDb();
// Plenty of every bouquet, so a test run never sells out.
db.query(
	"UPDATE bouquet_styles SET stock_quantity = 500, is_available = 1",
).run();
db.close();
console.log(`[e2e] Fresh database at ${path}`);
