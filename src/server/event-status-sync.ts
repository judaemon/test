import type { Database } from "bun:sqlite";
import { statusesAt } from "~/lib/events";
import { shopStamp } from "~/lib/time";

interface WindowRow {
	id: string;
	status: string;
	orders_open_at: string;
	orders_close_at: string;
	admin_start_at: string;
	admin_end_at: string;
}

/**
 * Brings each event's saved status in line with its admin start and end at
 * `now` (shop time). Takes the database rather than opening it, since it
 * runs on the way to it. Returns how many events changed.
 */
export function syncEventStatuses(db: Database, now = shopStamp()) {
	const rows = db
		.query(
			"SELECT id, status, orders_open_at, orders_close_at, admin_start_at, admin_end_at FROM events",
		)
		.all() as WindowRow[];
	const statuses = statusesAt(
		rows.map((row) => ({
			id: row.id,
			ordersOpenAt: row.orders_open_at,
			ordersCloseAt: row.orders_close_at,
			adminStartAt: row.admin_start_at,
			adminEndAt: row.admin_end_at,
		})),
		now,
	);
	const changed = rows.filter((row) => statuses[row.id] !== row.status);
	if (!changed.length) return 0;
	const update = db.query("UPDATE events SET status = $status WHERE id = $id");
	// Done first, so there's never a moment with two current events.
	const order = { done: 0, upcoming: 1, current: 2 } as const;
	db.transaction(() => {
		for (const row of [...changed].sort(
			(a, b) => order[statuses[a.id]] - order[statuses[b.id]],
		))
			update.run({ id: row.id, status: statuses[row.id] });
	})();
	return changed.length;
}
