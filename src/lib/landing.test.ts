import { describe, expect, test } from "bun:test";

import {
	DEFAULT_LANDING,
	fillLanding,
	landingDays,
	readLanding,
	splitPoint,
	spokenDays,
} from "./landing";

describe("readLanding", () => {
	test("nothing saved: the original page", () => {
		expect(readLanding({})).toEqual(DEFAULT_LANDING);
		expect(readLanding(null)).toEqual(DEFAULT_LANDING);
	});
	test("keeps what's saved, and fills blanks from the original", () => {
		const page = readLanding({
			heading: "Sold out!",
			message: "",
			points: ["We hold it for you.", "", 3],
			days: ["2027-02-28", "nope", "2027-02-27", "2027-02-28"],
		});
		expect(page.heading).toBe("Sold out!");
		expect(page.message).toBe(DEFAULT_LANDING.message);
		expect(page.points).toEqual(["We hold it for you."]);
		expect(page.days).toEqual(["2027-02-27", "2027-02-28"]);
	});
});

describe("landingDays", () => {
	test("its own days, else the event's delivery days", () => {
		expect(landingDays({ days: ["2027-03-01"] }, ["2027-02-27"])).toEqual([
			"2027-03-01",
		]);
		expect(landingDays({ days: [] }, ["2027-02-27"])).toEqual(["2027-02-27"]);
	});
});

describe("splitPoint", () => {
	test("two sentences: the first is bold", () => {
		expect(splitPoint("No payment now. Pay when you pick it up.")).toEqual({
			bold: "No payment now.",
			rest: "Pay when you pick it up.",
		});
	});
	test("one sentence stays plain", () => {
		expect(splitPoint("We’ll hold one for you.")).toEqual({
			bold: "",
			rest: "We’ll hold one for you.",
		});
	});
});

describe("spokenDays", () => {
	test("as people say them", () => {
		expect(spokenDays(["2027-01-07"])).toBe("January 7");
		expect(spokenDays(["2027-01-08", "2027-01-07"])).toBe("January 7 and 8");
		expect(spokenDays(["2026-11-13", "2026-11-14", "2026-11-15"])).toBe(
			"November 13, 14 and 15",
		);
		expect(spokenDays(["2027-01-31", "2027-02-01"])).toBe(
			"January 31 and February 1",
		);
	});
});

describe("fillLanding", () => {
	test("names the event and its days", () => {
		expect(
			fillLanding("Find us at {event} on {days}!", {
				event: "Sec Ball",
				days: ["2027-01-07", "2027-01-08"],
			}),
		).toBe("Find us at Sec Ball on January 7 and 8!");
	});
	test("other braces stay as typed", () => {
		expect(fillLanding("{name} ♡", { event: "Hop", days: [] })).toBe(
			"{name} ♡",
		);
	});
	test("the default page names no fixed date", () => {
		expect(DEFAULT_LANDING.message).not.toContain("November");
		expect(DEFAULT_LANDING.message).toContain("{days}");
	});
});
