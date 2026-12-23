import { getCookie, setCookie } from "@tanstack/solid-start/server";

import { type ShopEvent, sortEvents } from "~/lib/events";
import { getDb } from "./db";
import { getDeliveryDates } from "./delivery-dates-repo";
import {
	currentEvent,
	eventOrderCounts,
	getEvent,
	listEvents,
} from "./events-repo";

/**
 * Which event the admin is looking at: orders, reports, cards and florists'
 * bouquets show only its orders, so a new event starts fresh while the last
 * one's stay there to look back on. Kept per browser in a cookie.
 */
const COOKIE = "oraia-admin-event";

/** The cookie's value for orders placed when no event was current. */
export const NO_EVENT = "none";

/**
 * The cookie's value for "whichever event is current": picked once, a
 * device moves on to the next event by itself instead of staying on one
 * that's done.
 */
export const FOLLOW_CURRENT = "current";

/**
 * The id in view before anything is chosen: no order has it, so event pages
 * load empty rather than show an event nobody picked.
 */
const NOTHING = "(nothing chosen)";

const UNCHOSEN: ViewedEvent = {
	id: NOTHING,
	event: null,
	picked: false,
	chosen: false,
};

export interface ViewedEvent {
	/**
	 * The event's id; null: orders placed when no event was current. Before
	 * anything is chosen, an id no order has.
	 */
	id: string | null;
	/** Null with `id` null. */
	event: ShopEvent | null;
	/** The staff member picked it, rather than it being the default. */
	picked: boolean;
	/**
	 * This device has chosen what to look at (an event, no event, or
	 * whichever is current). Not yet: event pages ask first, like picking a
	 * site before its settings, rather than guessing.
	 */
	chosen: boolean;
}

/** Orders placed when no event was current. */
export function eventlessOrderCount(): number {
	const { n } = getDb()
		.query(
			"SELECT COUNT(*) AS n FROM orders WHERE event_id IS NULL AND stage != 'cancelled'",
		)
		.get() as { n: number };
	return n;
}

function anyEventlessOrders(): boolean {
	return !!getDb().query("SELECT 1 FROM orders WHERE event_id IS NULL").get();
}

/**
 * The event in view: the one picked, if it's still there; or the current
 * event, for a device that follows it. Nothing chosen, what was chosen is
 * gone, or following the current event while none is: nothing, so event
 * pages ask which event instead of showing one nobody picked.
 */
export function viewedEvent(): ViewedEvent {
	const picked = getCookie(COOKIE);
	if (picked === NO_EVENT && anyEventlessOrders())
		return { id: null, event: null, picked: true, chosen: true };
	if (picked === FOLLOW_CURRENT) {
		const current = currentEvent();
		return current
			? { id: current.id, event: current, picked: false, chosen: true }
			: UNCHOSEN;
	}
	if (picked && picked !== NO_EVENT) {
		const event = getEvent(picked);
		if (event) return { id: event.id, event, picked: true, chosen: true };
	}
	return UNCHOSEN;
}

/** The event in view when none is picked, e.g. on a florist's own link. */
export function defaultEvent(): ViewedEvent {
	const first = sortEvents(listEvents())[0];
	return first
		? { id: first.id, event: first, picked: false, chosen: false }
		: { id: null, event: null, picked: false, chosen: false };
}

/** The days to offer for the event in view: its own, or checkout's. */
export const viewedDeliveryDates = (viewed: ViewedEvent) =>
	viewed.event?.deliveryDates ?? getDeliveryDates();

/**
 * Remembers what to look at, for a year: an event's id, `NO_EVENT` or
 * `FOLLOW_CURRENT`; null forgets it, so event pages ask again.
 */
export function setViewedEvent(id: string | null) {
	setCookie(COOKIE, id ?? "", {
		path: "/",
		httpOnly: true,
		sameSite: "lax",
		secure: process.env.NODE_ENV === "production",
		maxAge: id ? 60 * 60 * 24 * 365 : 0,
	});
}

/** Every event for the picker, with its orders counted, in `sortEvents` order. */
export function eventsForPicker() {
	const counts = eventOrderCounts();
	return sortEvents(listEvents()).map((event) => ({
		id: event.id,
		name: event.name,
		status: event.status,
		ordersOpenAt: event.ordersOpenAt,
		deliveryDates: event.deliveryDates,
		orders: counts[event.id] ?? 0,
	}));
}
