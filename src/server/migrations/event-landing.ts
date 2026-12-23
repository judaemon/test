import type { Database } from "bun:sqlite";
import { DEFAULT_SHOP_STATUS } from "~/lib/shop-status";

/**
 * Each event gets its own landing page (the fully booked page), as JSON: see
 * `LandingPage`. Empty means the default, which names the event and its days.
 *
 * The heading and message saved so far were written for the event that's
 * current now, so only that one keeps them, and only if they were changed
 * from the original: the original named November 14 and 15 outright.
 */
export function eventLanding(db: Database) {
	db.exec("ALTER TABLE events ADD COLUMN landing TEXT NOT NULL DEFAULT '{}'");
	const row = db
		.query("SELECT value FROM settings WHERE key = 'shop_status'")
		.get() as { value: string } | null;
	if (!row) return;
	let saved: { heading?: unknown; message?: unknown };
	try {
		saved = JSON.parse(row.value);
	} catch {
		return;
	}
	const heading = typeof saved.heading === "string" ? saved.heading.trim() : "";
	const message = typeof saved.message === "string" ? saved.message.trim() : "";
	const page: Record<string, string> = {};
	if (heading && heading !== DEFAULT_SHOP_STATUS.heading)
		page.heading = heading;
	if (message && message !== DEFAULT_SHOP_STATUS.message)
		page.message = message;
	if (!Object.keys(page).length) return;
	db.query("UPDATE events SET landing = $landing WHERE status = 'current'").run(
		{ landing: JSON.stringify(page) },
	);
}
