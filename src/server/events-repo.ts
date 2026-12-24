import { tidyDates } from "~/lib/delivery-dates";
import type { EventStatus, ShopEvent } from "~/lib/events";
import { isEventStatus, sortEvents } from "~/lib/events";
import { type LandingPage, readLanding } from "~/lib/landing";
import { getDb, nowIso } from "./db";

export type EventInput = Omit<ShopEvent, "id">;

interface EventRow {
	id: string;
	name: string;
	orders_open_at: string;
	orders_close_at: string;
	admin_start_at: string;
	admin_end_at: string;
	delivery_dates: string;
	status: string;
	notes: string;
	max_orders: number | null;
}

function parseDates(value: string): string[] {
	try {
		const dates = JSON.parse(value) as unknown;
		return Array.isArray(dates)
			? tidyDates(dates.filter((d): d is string => typeof d === "string"))
			: [];
	} catch {
		return [];
	}
}

const toEvent = (row: EventRow): ShopEvent => ({
	id: row.id,
	name: row.name,
	ordersOpenAt: row.orders_open_at,
	ordersCloseAt: row.orders_close_at,
	adminStartAt: row.admin_start_at,
	adminEndAt: row.admin_end_at,
	deliveryDates: parseDates(row.delivery_dates),
	status: isEventStatus(row.status) ? row.status : "upcoming",
	notes: row.notes,
	maxOrders: row.max_orders ?? null,
});

export function listEvents(): ShopEvent[] {
	return (
		getDb()
			.query("SELECT * FROM events ORDER BY orders_open_at")
			.all() as EventRow[]
	).map(toEvent);
}

export function getEvent(id: string): ShopEvent | null {
	const row = getDb()
		.query("SELECT * FROM events WHERE id = $id")
		.get({ id }) as EventRow | null;
	return row ? toEvent(row) : null;
}

/** Another event already has this name (ignoring case). */
export function eventNameTaken(name: string, exceptId?: string) {
	return !!getDb()
		.query(
			"SELECT 1 FROM events WHERE lower(name) = lower($name) AND id != $id",
		)
		.get({ name, id: exceptId ?? "" });
}

/** Another event with this status, e.g. the one that's current now. */
export function otherEventWithStatus(status: EventStatus, exceptId?: string) {
	const row = getDb()
		.query("SELECT * FROM events WHERE status = $status AND id != $id LIMIT 1")
		.get({ status, id: exceptId ?? "" }) as EventRow | null;
	return row ? toEvent(row) : null;
}

/** Adds an event (`id` null) or updates one. Returns its id. */
export function saveEvent(id: string | null, input: EventInput) {
	const db = getDb();
	const params = {
		name: input.name,
		ordersOpenAt: input.ordersOpenAt,
		ordersCloseAt: input.ordersCloseAt,
		adminStartAt: input.adminStartAt,
		adminEndAt: input.adminEndAt,
		deliveryDates: JSON.stringify(tidyDates(input.deliveryDates)),
		status: input.status,
		notes: input.notes,
		maxOrders: input.maxOrders,
		now: nowIso(),
	};
	if (id) {
		const { changes } = db
			.query(
				`UPDATE events SET name = $name, orders_open_at = $ordersOpenAt,
				   orders_close_at = $ordersCloseAt, admin_start_at = $adminStartAt,
				   admin_end_at = $adminEndAt, delivery_dates = $deliveryDates,
				   status = $status, notes = $notes, max_orders = $maxOrders, updated_at = $now
				 WHERE id = $id`,
			)
			.run({ id, ...params });
		if (changes === 0) throw new Error("Event not found");
		return id;
	}
	const newId = `evt-${crypto.randomUUID().slice(0, 8)}`;
	db.query(
		`INSERT INTO events (id, name, orders_open_at, orders_close_at, admin_start_at,
		   admin_end_at, delivery_dates, status, notes, max_orders, created_at, updated_at)
		 VALUES ($id, $name, $ordersOpenAt, $ordersCloseAt, $adminStartAt,
		   $adminEndAt, $deliveryDates, $status, $notes, $maxOrders, $now, $now)`,
	).run({ id: newId, ...params });
	return newId;
}

export function deleteEvent(id: string) {
	const { changes } = getDb()
		.query("DELETE FROM events WHERE id = $id")
		.run({ id });
	return changes > 0;
}

/** The event the shop is working on now, if one is current (see `statusesAt`). */
export function currentEvent(): ShopEvent | null {
	const row = getDb()
		.query("SELECT * FROM events WHERE status = 'current' LIMIT 1")
		.get() as EventRow | null;
	return row ? toEvent(row) : null;
}

/**
 * The event the shop pages are about: the current one, else the next
 * upcoming one, else the latest that's done. So the owner can still set up
 * a landing page while no event is current.
 */
export function shopEvent(): ShopEvent | null {
	return currentEvent() ?? sortEvents(listEvents())[0] ?? null;
}

/** Replaces an event's delivery days (from Admin → Delivery dates). */
export function setEventDeliveryDates(id: string, dates: readonly string[]) {
	getDb()
		.query(
			"UPDATE events SET delivery_dates = $dates, updated_at = $now WHERE id = $id",
		)
		.run({ id, dates: JSON.stringify(tidyDates(dates)), now: nowIso() });
}

/** Orders that count toward an event's most: not cancelled. */
export function eventOrderCount(id: string): number {
	const { n } = getDb()
		.query(
			"SELECT COUNT(*) AS n FROM orders WHERE event_id = $id AND stage != 'cancelled'",
		)
		.get({ id }) as { n: number };
	return n;
}

/** Every order an event has, cancelled ones too. */
export function eventOrderTotal(id: string): number {
	const { n } = getDb()
		.query("SELECT COUNT(*) AS n FROM orders WHERE event_id = $id")
		.get({ id }) as { n: number };
	return n;
}

/** Each event's counted orders, by id. */
export function eventOrderCounts(): Record<string, number> {
	const rows = getDb()
		.query(
			"SELECT event_id AS id, COUNT(*) AS n FROM orders WHERE event_id IS NOT NULL AND stage != 'cancelled' GROUP BY event_id",
		)
		.all() as { id: string; n: number }[];
	return Object.fromEntries(rows.map((row) => [row.id, row.n]));
}

/** An event's landing page, with the default for anything not saved. */
export function getEventLanding(id: string): LandingPage {
	const row = getDb()
		.query("SELECT landing FROM events WHERE id = $id")
		.get({ id }) as { landing: string } | null;
	try {
		return readLanding(row ? JSON.parse(row.landing) : {});
	} catch {
		return readLanding({});
	}
}

export function saveEventLanding(id: string, page: LandingPage) {
	const { changes } = getDb()
		.query(
			"UPDATE events SET landing = $landing, updated_at = $now WHERE id = $id",
		)
		.run({ id, landing: JSON.stringify(page), now: nowIso() });
	if (changes === 0) throw new Error("Event not found");
}
