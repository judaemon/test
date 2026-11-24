import type { Database } from "bun:sqlite";

/**
 * Each event numbers its orders from #1. `event_number` is the number people
 * see; `number` stays as the shop-wide count (1, 2, 3… across every event)
 * that the order printer follows, so it never goes backwards.
 *
 * Orders so far keep the number they have: they're all one event's, and the
 * shop-wide numbers are already different from each other.
 *
 * The unique index treats orders without an event as one more group, so
 * those are numbered from #1 among themselves too.
 */
export function eventOrderNumbers(db: Database) {
	db.exec(`
		ALTER TABLE orders ADD COLUMN event_number INTEGER;
		UPDATE orders SET event_number = CAST(number AS INTEGER);
		CREATE UNIQUE INDEX orders_by_event_number
			ON orders (coalesce(event_id, ''), event_number);
	`);
}
