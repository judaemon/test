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

/** What every event's page starts as, with its name and days filled in. */
export const DEFAULT_LANDING: LandingPage = {
	heading: DEFAULT_SHOP_STATUS.heading,
	message:
		"Your love for ORAIA filled our orders faster than we ever imagined, so we’ve closed online ordering to give every bouquet the care it deserves.\n\nTo everyone who ordered: thank you, we can’t wait for you to see them.\n\nMissed out? Don’t worry. We’re bringing extra bouquets to {event}. Come find us on {days}!",
	label: "Extra bouquets",
	title: "Want to buy a bouquet at the event?",
	intro:
		"We’re bringing extra bouquets to {event}, and you can buy one there. Signify your interest with your details and the day you’ll be there, so we know how many to bring.",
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

/** What the page's words can name, filled in where they show. */
export const LANDING_PLACEHOLDERS = {
	event: "the event’s name",
	days: "the days on the form",
} as const;

const MONTH = (date: string) =>
	new Date(`${date}T00:00:00Z`).toLocaleDateString("en-PH", {
		timeZone: "UTC",
		month: "long",
	});
const DAY = (date: string) => String(Number(date.slice(8, 10)));

/**
 * The days as people say them: "January 7", "January 7 and 8",
 * "January 31 and February 1", "November 13, 14 and 15".
 */
export function spokenDays(dates: readonly string[]) {
	const sorted = tidyDates(dates);
	if (!sorted.length) return "the event";
	const parts: string[] = [];
	sorted.forEach((date, i) => {
		const sameMonth = i > 0 && MONTH(sorted[i - 1]) === MONTH(date);
		parts.push(sameMonth ? DAY(date) : `${MONTH(date)} ${DAY(date)}`);
	});
	return parts.length === 1
		? parts[0]
		: `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

/** Fills `{event}` and `{days}` in. Anything else in braces stays as typed. */
export function fillLanding(
	text: string,
	values: { event: string; days: readonly string[] },
) {
	return text
		.replace(/\{event\}/gi, values.event || "the event")
		.replace(/\{days\}/gi, () => spokenDays(values.days));
}
