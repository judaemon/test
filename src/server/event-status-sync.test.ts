import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";

import { syncEventStatuses } from "./event-status-sync";

test("saved statuses follow the admin times, with one current event", () => {
	const db = new Database(":memory:");
	db.exec(`CREATE TABLE events (id TEXT PRIMARY KEY, status TEXT,
		orders_open_at TEXT, orders_close_at TEXT, admin_start_at TEXT, admin_end_at TEXT)`);
	const add = db.query("INSERT INTO events VALUES (?, ?, ?, ?, ?, ?)");
	// Marked done by hand when ordering closed, but still being fulfilled.
	add.run(
		"hop",
		"done",
		"2026-12-01T09:00",
		"2026-12-23T23:59",
		"2026-12-01T09:00",
		"2026-12-28T23:59",
	);
	add.run(
		"ball",
		"current",
		"2027-01-05T09:00",
		"2027-01-20T23:59",
		"2027-01-05T09:00",
		"2027-01-25T23:59",
	);
	const statuses = () =>
		Object.fromEntries(
			(
				db.query("SELECT id, status FROM events ORDER BY id").all() as {
					id: string;
					status: string;
				}[]
			).map((r) => [r.id, r.status]),
		);
	expect(syncEventStatuses(db, "2026-12-24T10:00")).toBe(2);
	expect(statuses()).toEqual({ ball: "upcoming", hop: "current" });
	expect(syncEventStatuses(db, "2026-12-24T10:05")).toBe(0);
	syncEventStatuses(db, "2026-12-29T00:00");
	expect(statuses()).toEqual({ ball: "upcoming", hop: "done" });
	syncEventStatuses(db, "2027-01-05T09:00");
	expect(statuses()).toEqual({ ball: "current", hop: "done" });
});
