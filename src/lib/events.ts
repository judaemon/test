import { isCalendarDate, shortDeliveryDate } from "./delivery-dates";

/** Where an event is in the shop's year, in the order it goes through them. */
export const EVENT_STATUSES = {
	upcoming: {
		label: "Upcoming",
		text: "Before its admin start. The shop isn’t working on it yet.",
	},
	current: {
		label: "Current",
		text: "Between its admin start and end: the shop works on it now. Only one at a time.",
	},
	done: {
		label: "Done",
		text: "Past its admin end. Its orders stay to look back on.",
	},
} as const;
export type EventStatus = keyof typeof EVENT_STATUSES;
export const EVENT_STATUS_KEYS = Object.keys(EVENT_STATUSES) as EventStatus[];

export const isEventStatus = (value: unknown): value is EventStatus =>
	typeof value === "string" && value in EVENT_STATUSES;

/** Most delivery days one event can have. */
export const EVENT_DELIVERY_DATES_MAX = 10;

export interface ShopEvent {
	id: string;
	name: string;
	/**
	 * Online ordering runs from this moment to that one, shop time (Manila),
	 * `YYYY-MM-DDTHH:MM`.
	 */
	ordersOpenAt: string;
	ordersCloseAt: string;
	/**
	 * The event runs in the admin from this moment to that one (shop time,
	 * `YYYY-MM-DDTHH:MM`): it's current between them, so staff can still
	 * fulfill orders after customers stop ordering. Sets its status.
	 */
	adminStartAt: string;
	adminEndAt: string;
	/** The days bouquets are delivered, earliest first. */
	deliveryDates: string[];
	status: EventStatus;
	notes: string;
	/**
	 * Once this many orders are in (cancelled ones aside), the shop
	 * is fully booked. Null: no limit.
	 */
	maxOrders: number | null;
}

/** The highest "most orders" an event can be given. */
export const EVENT_MAX_ORDERS_LIMIT = 100_000;

const year = (date: string) => date.slice(0, 4);

const DATE_TIME = /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):[0-5]\d$/;

/** A real shop-local moment written `YYYY-MM-DDTHH:MM`. */
export function isDateTime(value: string) {
	const match = DATE_TIME.exec(value);
	return !!match && isCalendarDate(match[1]);
}

/** "9:00 AM" from `YYYY-MM-DDTHH:MM`. */
export function timeOfDay(dateTime: string) {
	return new Date(`${dateTime.slice(0, 16)}:00Z`).toLocaleTimeString("en-PH", {
		timeZone: "UTC",
		hour: "numeric",
		minute: "2-digit",
	});
}

/** "Sat, Nov 14, 2026, 9:00 AM" from `YYYY-MM-DDTHH:MM`. */
export function dateTimeLabel(dateTime: string) {
	const date = dateTime.slice(0, 10);
	return `${shortDeliveryDate(date)}, ${year(date)}, ${timeOfDay(dateTime)}`;
}

/**
 * When ordering runs: "Sun, Nov 1, 9:00 AM – Tue, Nov 10, 2026, 11:59 PM",
 * on one day: "Sat, Nov 14, 2026, 9:00 AM – 5:00 PM".
 */
export function dateTimeSpan(first: string, last: string) {
	const [firstDay, lastDay] = [first.slice(0, 10), last.slice(0, 10)];
	if (firstDay === lastDay)
		return `${dateTimeLabel(first)} – ${timeOfDay(last)}`;
	const start =
		year(firstDay) === year(lastDay)
			? `${shortDeliveryDate(firstDay)}, ${timeOfDay(first)}`
			: dateTimeLabel(first);
	return `${start} – ${dateTimeLabel(last)}`;
}

/** "Sat, Nov 14 and Sun, Nov 15, 2026", or "No delivery days yet". */
export function deliveryDays(dates: readonly string[]) {
	if (!dates.length) return "No delivery days yet";
	const days = dates.map(shortDeliveryDate);
	const list =
		days.length === 1
			? days[0]
			: `${days.slice(0, -1).join(", ")} and ${days[days.length - 1]}`;
	return `${list}, ${year(dates[dates.length - 1])}`;
}

/** Days the admin keeps an event running after its ordering closes. */
export const ADMIN_DAYS_AFTER_CLOSE = 5;

/** `YYYY-MM-DDTHH:MM` moved by whole days. */
export function addDays(dateTime: string, days: number) {
	const moved = new Date(`${dateTime.slice(0, 16)}:00Z`);
	moved.setUTCDate(moved.getUTCDate() + days);
	return moved.toISOString().slice(0, 16);
}

/** The admin start and end an event gets unless they're set: see `ShopEvent`. */
export function defaultAdminWindow(
	ordersOpenAt: string,
	ordersCloseAt: string,
) {
	return {
		adminStartAt: ordersOpenAt,
		adminEndAt: isDateTime(ordersCloseAt)
			? addDays(ordersCloseAt, ADMIN_DAYS_AFTER_CLOSE)
			: "",
	};
}

type Windowed = Pick<
	ShopEvent,
	"id" | "adminStartAt" | "adminEndAt" | "ordersOpenAt" | "ordersCloseAt"
>;

/**
 * Each event's status at `now` (shop time), from its admin start and end.
 * Only one can be current: if admin times overlap, the one taking orders
 * wins, else the one that started last; the others count as done (started
 * earlier) or upcoming (started later).
 */
export function statusesAt(
	events: readonly Windowed[],
	now: string,
): Record<string, EventStatus> {
	const running = events.filter(
		(e) => e.adminStartAt <= now && now < e.adminEndAt,
	);
	const ordering = (e: Windowed) =>
		e.ordersOpenAt <= now && now < e.ordersCloseAt;
	const current = [...running].sort(
		(a, b) =>
			Number(ordering(b)) - Number(ordering(a)) ||
			b.adminStartAt.localeCompare(a.adminStartAt),
	)[0];
	const statuses: Record<string, EventStatus> = {};
	for (const e of events)
		statuses[e.id] =
			e.id === current?.id
				? "current"
				: now < e.adminStartAt ||
						(current &&
							running.includes(e) &&
							e.adminStartAt > current.adminStartAt)
					? "upcoming"
					: "done";
	return statuses;
}

/** When the event happens: its first delivery day, else ordering's last day. */
const happensOn = (event: ShopEvent) =>
	event.deliveryDates[0] ?? event.ordersCloseAt.slice(0, 10);

/** Current first, then upcoming (soonest first), then done (latest first). */
export function sortEvents<T extends ShopEvent>(events: readonly T[]): T[] {
	const rank = { current: 0, upcoming: 1, done: 2 } as const;
	return [...events].sort((a, b) => {
		if (a.status !== b.status) return rank[a.status] - rank[b.status];
		const byDate = happensOn(a).localeCompare(happensOn(b));
		return a.status === "done" ? -byDate : byDate;
	});
}
