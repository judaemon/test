import { createServerFn } from "@tanstack/solid-start";
import { diffSnapshots } from "~/lib/activity-log";
import { isCalendarDate, tidyDates } from "~/lib/delivery-dates";
import { LANDING_LIMITS, type LandingPage } from "~/lib/landing";
import { checkWish, type WishField } from "~/lib/shop-status";
import { writeActivity } from "./activity-log-repo";
import { landingSnapshot } from "./activity-snapshots";
import { requirePermission } from "./admin-auth";
import { dedicationCardsOn } from "./dedication-cards-repo";
import {
	eventOrderCount,
	getEvent,
	getEventLanding,
	saveEventLanding,
	shopEvent,
} from "./events-repo";
import { staffActor } from "./order-actor";
import {
	addShopWish,
	deleteShopWish,
	getShopStatus,
	listShopWishes,
	setFullyBooked,
} from "./shop-status-repo";
import { asRecord, InputError, text } from "./validate";
import { viewedEvent } from "./viewed-event";

/**
 * Admin → Interested buyers: the names left on the fully booked page for the
 * event in view (none chosen: nothing, as the page asks which event first).
 */
export const listShopWishesFn = createServerFn({ method: "GET" }).handler(
	async () => {
		await requirePermission("interested.view");
		const viewed = viewedEvent();
		if (!viewed.chosen) return [];
		return listShopWishes().filter((wish) =>
			viewed.id === null ? !wish.eventId : wish.eventId === viewed.id,
		);
	},
);

/**
 * Admin → Shop and Landing page: how the shop runs, and the names left. The
 * event is the current one, else the one the shop would turn to next (see
 * `shopEvent`), marked with its status.
 */
export const getShopAdminFn = createServerFn({ method: "GET" }).handler(
	async () => {
		await requirePermission("shop.view");
		const event = shopEvent();
		return {
			status: getShopStatus(),
			wishes: listShopWishes(),
			dedicationCards: dedicationCardsOn(),
			event: event
				? {
						id: event.id,
						name: event.name,
						status: event.status,
						maxOrders: event.maxOrders,
						orders: eventOrderCount(event.id),
						deliveryDates: event.deliveryDates,
					}
				: null,
			/** That event's landing page, to edit. */
			landing: event ? getEventLanding(event.id) : null,
		};
	},
);

/**
 * Saves the current event's landing page (Admin → Landing page): the fully
 * booked message on the left, the interest form's words and days on the right.
 */
export const saveLandingFn = createServerFn({ method: "POST" })
	.validator((input: unknown) => {
		const source = asRecord(input);
		const page = asRecord(source.landing);
		const L = LANDING_LIMITS;
		const message = text(
			{
				message:
					typeof page.message === "string"
						? page.message.replace(/\r\n?/g, "\n")
						: "",
			},
			"message",
			{ label: "The message", max: L.message },
		);
		const rawPoints = Array.isArray(page.points) ? page.points : [];
		const points = rawPoints
			.filter((p): p is string => typeof p === "string")
			.map((p) => p.replace(/\s+/g, " ").trim())
			.filter(Boolean);
		if (points.length > L.points)
			throw new InputError(`Keep it to ${L.points} points or fewer.`);
		if (points.some((p) => p.length > L.point))
			throw new InputError(
				`Each point must be ${L.point} characters or fewer.`,
			);
		const rawDays = Array.isArray(page.days) ? page.days : [];
		if (!rawDays.every((d) => typeof d === "string" && isCalendarDate(d)))
			throw new InputError("A day doesn’t look like a date.");
		const days = tidyDates(rawDays as string[]);
		if (days.length > L.days)
			throw new InputError(`The form can offer up to ${L.days} days.`);
		const landing: LandingPage = {
			heading: text(page, "heading", { label: "The heading", max: L.heading }),
			message,
			label: text(page, "label", { label: "The tag", max: L.label }),
			title: text(page, "title", { label: "The form title", max: L.title }),
			intro: text(page, "intro", { label: "The form text", max: L.intro }),
			points,
			button: text(page, "button", { label: "The button", max: L.button }),
			thanks: text(page, "thanks", {
				label: "The thank-you note",
				max: L.thanks,
			}),
			days,
		};
		return { eventId: text(source, "eventId", { max: 64 }), landing };
	})
	.handler(async ({ data }) => {
		const user = await requirePermission("shop.manage");
		const event = getEvent(data.eventId);
		if (!event) throw new InputError("That event was deleted.");
		const before = getEventLanding(event.id);
		saveEventLanding(event.id, data.landing);
		const after = getEventLanding(event.id);
		const changes = diffSnapshots(
			landingSnapshot(before),
			landingSnapshot(after),
		);
		if (changes.length)
			writeActivity(
				"events",
				{ id: event.id, name: event.name },
				staffActor(user),
				"edited",
				changes,
			);
		return after;
	});

/** Admin → Shop: turns fully booked on or off by hand, anytime. */
export const setFullyBookedFn = createServerFn({ method: "POST" })
	.validator((input: unknown) => ({ on: asRecord(input).on === true }))
	.handler(async ({ data }) => {
		await requirePermission("shop.manage");
		return setFullyBooked(data.on);
	});

export type WishResult =
	| { ok: true; name: string }
	| {
			ok: false;
			message: string;
			errors?: Partial<Record<WishField, string>>;
	  };

/**
 * Public, while the shop is closed: someone signifies interest in buying a
 * bouquet at the event (not an order or a reservation). `website` is a field people never see; bots fill it in.
 */
export const addShopWishFn = createServerFn({ method: "POST" })
	.validator((input: unknown) => {
		const source = asRecord(input);
		const short = (key: string) =>
			typeof source[key] === "string"
				? (source[key] as string).slice(0, 200)
				: "";
		return {
			name: short("name"),
			company: short("company"),
			serialNumber: short("serialNumber"),
			date: short("date"),
			website: short("website"),
		};
	})
	.handler(async ({ data }): Promise<WishResult> => {
		const status = getShopStatus();
		const checked = checkWish(data, status.days);
		if (!checked.ok)
			return {
				ok: false,
				message: "Please check the details above.",
				errors: checked.errors,
			};
		const { wish } = checked;
		// Looks fine to a bot, but nothing is kept.
		if (data.website) return { ok: true, name: wish.name };
		const { mode } = status;
		if (mode !== "closed")
			return {
				ok: false,
				message:
					mode === "open"
						? "We’re taking orders again! Order your bouquet in the shop."
						: "The event is over. Thank you! Message us to order a bouquet.",
			};
		addShopWish(wish);
		return { ok: true, name: wish.name };
	});

export const deleteShopWishFn = createServerFn({ method: "POST" })
	.validator((input: unknown) => text(asRecord(input), "id", { max: 64 }))
	.handler(async ({ data }) => {
		await requirePermission("interested.manage");
		deleteShopWish(data);
		return listShopWishes();
	});
