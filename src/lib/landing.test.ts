import { describe, expect, test } from "bun:test";

import {
	DEFAULT_LANDING,
	landingDays,
	readLanding,
	splitPoint,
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
