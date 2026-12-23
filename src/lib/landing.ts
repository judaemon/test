import { tidyDates } from "./delivery-dates";
import {
	DEFAULT_SHOP_STATUS,
	SHOP_HEADING_MAX,
	SHOP_MESSAGE_MAX,
} from "./shop-status";

/**
 * An event's landing page: what shopping pages show while it's fully booked.
 * The left side thanks people; the right side is the form where they say
 * they'd like a bouquet at the event. Each event has its own, set in
 * Admin → Landing page while it's current.
 */
export interface LandingPage {
	/** Left side. */
	heading: string;
	message: string;
	/** Right side: the small tag above the form's title, e.g. "Extra bouquets". */
	label: string;
	title: string;
	intro: string;
	/** Short points in the shaded box, one each. A first sentence shows in bold. */
	points: string[];
	button: string;
	/** Under "Thank you, Ana!" once they've sent the form. */
	thanks: string;
	/** The days people can pick, `YYYY-MM-DD`. Empty: the event's delivery days. */
	days: string[];
}

export const LANDING_LIMITS = {
	heading: SHOP_HEADING_MAX,
	message: SHOP_MESSAGE_MAX,
	label: 40,
	title: 120,
	intro: 600,
	point: 200,
	points: 6,
	button: 40,
	thanks: 400,
	days: 10,
} as const;

/** The page as it was before it could be changed: where a new event starts. */
export const DEFAULT_LANDING: LandingPage = {
	heading: DEFAULT_SHOP_STATUS.heading,
	message: DEFAULT_SHOP_STATUS.message,
	label: "Extra bouquets",
	title: "Want to buy a bouquet at the event?",
	intro:
		"We’re bringing extra bouquets to the event, and you can buy one there. Signify your interest with your details and the day you’ll be there, so we know how many to bring.",
	points: [
		"This is not an order or a reservation.",
		"No payment now. Choose and pay at the event.",
	],
	button: "Signify my interest",
	thanks:
		"Your interest is noted. See you at the event, where you can choose and buy your bouquet ♡",
	days: [],
};

const TEXT_KEYS = [
	"heading",
	"message",
	"label",
	"title",
	"intro",
	"button",
	"thanks",
] as const;

/** A saved page, with anything missing or broken taken from the default. */
export function readLanding(raw: unknown): LandingPage {
	const source =
		typeof raw === "object" && raw !== null
			? (raw as Record<string, unknown>)
			: {};
	const page: LandingPage = { ...DEFAULT_LANDING };
	for (const key of TEXT_KEYS) {
		const value = source[key];
		if (typeof value === "string" && value.trim()) page[key] = value;
	}
	if (Array.isArray(source.points))
		page.points = source.points.filter(
			(p): p is string => typeof p === "string" && !!p.trim(),
		);
	if (Array.isArray(source.days))
		page.days = tidyDates(
			source.days.filter((d): d is string => typeof d === "string"),
		);
	return page;
}

/** The days the form offers: the page's own, else the event's delivery days. */
export const landingDays = (
	page: Pick<LandingPage, "days">,
	deliveryDates: readonly string[],
) => (page.days.length ? page.days : [...deliveryDates]);

/**
 * "No payment now. Choose and pay at the event." → bold "No payment now."
 * and the rest plain. One sentence stays plain.
 */
export function splitPoint(point: string): { bold: string; rest: string } {
	const match = /^(.+?[.!?])\s+(\S.*)$/s.exec(point.trim());
	return match
		? { bold: match[1], rest: match[2] }
		: { bold: "", rest: point.trim() };
}
