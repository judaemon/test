import { createServerFn } from "@tanstack/solid-start";
import { diffSnapshots } from "~/lib/activity-log";
import { isCalendarDate, tidyDates } from "~/lib/delivery-dates";
import {
	EVENT_DELIVERY_DATES_MAX,
	EVENT_MAX_ORDERS_LIMIT,
	isDateTime,
} from "~/lib/events";
import { writeActivity } from "../activity-log-repo";
import { eventSnapshot } from "../activity-snapshots";
import { requirePermission, requireStaff } from "../admin-auth";
import { getDb, recheckEventStatuses } from "../db";
import { syncEventStatuses } from "../event-status-sync";
import {
	currentEvent,
	deleteEvent,
	eventNameTaken,
	eventOrderCount,
	eventOrderCounts,
	eventOrderTotal,
	getEvent,
	listEvents,
	saveEvent,
} from "../events-repo";
import { staffActor } from "../order-actor";
import { asRecord, InputError, text } from "../validate";
import {
	eventlessOrderCount,
	eventsForPicker,
	FOLLOW_CURRENT,
	NO_EVENT,
	setViewedEvent,
	viewedEvent,
} from "../viewed-event";

const oneSpace = (value: string) => value.replace(/\s+/g, " ");

export const listEventsAdmin = createServerFn({ method: "GET" }).handler(
	async () => {
		await requirePermission("events.view");
		const counts = eventOrderCounts();
		return listEvents().map((event) => ({
			...event,
			orders: counts[event.id] ?? 0,
		}));
	},
);

export const getEventAdmin = createServerFn({ method: "GET" })
	.validator((id: unknown) => text({ id }, "id", { max: 64 }))
	.handler(async ({ data }) => {
		await requirePermission("events.view");
		const event = getEvent(data);
		return event
			? {
					...event,
					orders: eventOrderCount(event.id),
					/** Cancelled ones too: any order keeps the event from being deleted. */
					ordersTotal: eventOrderTotal(event.id),
				}
			: null;
	});

export const saveEventFn = createServerFn({ method: "POST" })
	.validator((input: unknown) => {
		const source = asRecord(input);
		const event = asRecord(source.event);
		const id = text(source, "id", { max: 64, required: false });
		// A browser may add seconds ("09:00:00"): ordering runs to the minute.
		const ordersOpenAt = text(event, "ordersOpenAt", {
			label: "Ordering opens",
			max: 19,
		}).slice(0, 16);
		const ordersCloseAt = text(event, "ordersCloseAt", {
			label: "Ordering closes",
			max: 19,
		}).slice(0, 16);
		if (!isDateTime(ordersOpenAt))
			throw new InputError("Ordering opens needs a day and a time.");
		if (!isDateTime(ordersCloseAt))
			throw new InputError("Ordering closes needs a day and a time.");
		if (ordersCloseAt <= ordersOpenAt)
			throw new InputError("Ordering has to close after it opens.");
		const rawDates = Array.isArray(event.deliveryDates)
			? event.deliveryDates
			: [];
		if (!rawDates.every((d) => typeof d === "string" && isCalendarDate(d)))
			throw new InputError("A delivery day doesn’t look like a date.");
		const deliveryDates = tidyDates(rawDates as string[]);
		if (!deliveryDates.length)
			throw new InputError("Add at least one delivery day.");
		if (deliveryDates.length > EVENT_DELIVERY_DATES_MAX)
			throw new InputError(
				`An event can have up to ${EVENT_DELIVERY_DATES_MAX} delivery days.`,
			);
		if (deliveryDates[0] < ordersOpenAt.slice(0, 10))
			throw new InputError("Delivery days can’t be before ordering opens.");
		const rawMax = event.maxOrders;
		let maxOrders: number | null = null;
		if (rawMax !== null && rawMax !== undefined && rawMax !== "") {
			const value = Number(rawMax);
			if (!Number.isInteger(value) || value < 1)
				throw new InputError("Most orders must be a whole number, 1 or more.");
			if (value > EVENT_MAX_ORDERS_LIMIT)
				throw new InputError(
					`Most orders can be up to ${EVENT_MAX_ORDERS_LIMIT.toLocaleString()}.`,
				);
			maxOrders = value;
		}
		const adminStartAt = text(event, "adminStartAt", {
			label: "Admin starts",
			max: 19,
		}).slice(0, 16);
		const adminEndAt = text(event, "adminEndAt", {
			label: "Admin ends",
			max: 19,
		}).slice(0, 16);
		if (!isDateTime(adminStartAt))
			throw new InputError("Admin starts needs a day and a time.");
		if (!isDateTime(adminEndAt))
			throw new InputError("Admin ends needs a day and a time.");
		// The shop only takes orders for the current event.
		if (adminStartAt > ordersOpenAt)
			throw new InputError(
				"Admin has to start by the time ordering opens, so the event is current to take orders.",
			);
		if (adminEndAt < ordersCloseAt)
			throw new InputError("Admin can’t end before ordering closes.");
		return {
			id: id || null,
			event: {
				name: oneSpace(text(event, "name", { label: "Name", max: 80 })),
				ordersOpenAt,
				ordersCloseAt,
				adminStartAt,
				adminEndAt,
				deliveryDates,
				maxOrders,
				notes: text(event, "notes", {
					label: "Notes",
					max: 1000,
					required: false,
				}),
			},
		};
	})
	.handler(async ({ data }) => {
		const user = await requirePermission("events.manage");
		const before = data.id ? getEvent(data.id) : null;
		if (data.id && !before) throw new InputError("That event was deleted.");
		if (eventNameTaken(data.event.name, data.id ?? undefined))
			throw new InputError(
				`There’s already an event called “${data.event.name}”.`,
			);
		const db = getDb();
		// Its status follows its admin start and end, and may move another
		// event's (a new current event makes the last one done).
		const after = db.transaction(() => {
			const id = saveEvent(data.id, {
				...data.event,
				status: before?.status ?? "upcoming",
			});
			syncEventStatuses(db);
			return getEvent(id);
		})();
		recheckEventStatuses();
		const changes = before
			? diffSnapshots(eventSnapshot(before), eventSnapshot(after))
			: [];
		if (after && (!before || changes.length))
			writeActivity(
				"events",
				{ id: after.id, name: after.name },
				staffActor(user),
				before ? "edited" : "added",
				changes,
			);
		return after;
	});

export const deleteEventFn = createServerFn({ method: "POST" })
	.validator((input: unknown) => ({
		id: text(asRecord(input), "id", { max: 64 }),
	}))
	.handler(async ({ data }) => {
		const user = await requirePermission("events.manage");
		const event = getEvent(data.id);
		if (!event) throw new InputError("That event was already deleted.");
		// Its orders would lose their event: keep it, marked done, instead.
		const orders = eventOrderTotal(data.id);
		if (orders)
			throw new InputError(
				`“${event.name}” has ${orders.toLocaleString()} ${orders === 1 ? "order" : "orders"}, so it stays to keep them together. It turns done after its admin end.`,
			);
		if (!deleteEvent(data.id))
			throw new InputError("That event was already deleted.");
		writeActivity(
			"events",
			{ id: data.id, name: event.name },
			staffActor(user),
			"deleted",
		);
		return { ok: true as const };
	});

/** The top bar's event picker: every event, and the one in view. */
export const getEventPickerFn = createServerFn({ method: "GET" }).handler(
	async () => {
		await requireStaff();
		const viewed = viewedEvent();
		const events = eventsForPicker();
		const eventless = eventlessOrderCount();
		return {
			events,
			viewingId: viewed.chosen ? viewed.id : null,
			currentId: currentEvent()?.id ?? null,
			/** Orders placed when no event was current, cancelled ones aside. */
			eventless,
			/**
			 * Nothing chosen on this device (or it follows the current event and
			 * none is): event pages show no data, and ask which event first.
			 */
			needsChoice: !viewed.chosen,
		};
	},
);

/** Looks at another event's orders, reports and cards (`NO_EVENT`: none's). */
export const viewEventFn = createServerFn({ method: "POST" })
	.validator((input: unknown) => ({
		id: text(asRecord(input), "id", { max: 64 }),
	}))
	.handler(async ({ data }) => {
		await requireStaff();
		if (data.id !== NO_EVENT && !getEvent(data.id))
			throw new InputError("That event was deleted.");
		// Back on the current event: follow whichever is current from now on,
		// so a device isn't left on this one once it's done.
		setViewedEvent(data.id === currentEvent()?.id ? FOLLOW_CURRENT : data.id);
		return { ok: true as const };
	});

/** Forgets the event this device looks at: event pages ask again, empty. */
export const clearViewedEventFn = createServerFn({ method: "POST" }).handler(
	async () => {
		await requireStaff();
		setViewedEvent(null);
		return { ok: true as const };
	},
);
