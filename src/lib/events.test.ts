import { describe, expect, test } from "bun:test";

import { type ShopEvent, sortEvents } from "./events";

const event = (
	name: string,
	status: ShopEvent["status"],
	day: string,
): ShopEvent => ({
	id: name,
	name,
	status,
	ordersOpenAt: "2026-01-01T00:00",
	ordersCloseAt: `${day}T23:59`,
	deliveryDates: [day],
	notes: "",
	maxOrders: null,
});

/**
 * The admin shows the first of these when nobody has picked an event: the
 * one under way, else the next one being prepared, else the last one done.
 */
describe("sortEvents", () => {
	const hop = event("Hop", "done", "2026-11-14");
	const spring = event("Spring", "done", "2026-04-10");
	const ball = event("Ball", "current", "2027-02-27");
	const june = event("June", "upcoming", "2027-06-01");
	const march = event("March", "upcoming", "2027-03-15");

	test("the current event comes first", () => {
		expect(sortEvents([hop, june, ball, march])[0]?.name).toBe("Ball");
	});

	test("then upcoming ones, soonest first", () => {
		expect(sortEvents([june, hop, march]).map((e) => e.name)).toEqual([
			"March",
			"June",
			"Hop",
		]);
	});

	test("then done ones, latest first", () => {
		expect(sortEvents([spring, hop]).map((e) => e.name)).toEqual([
			"Hop",
			"Spring",
		]);
	});

	test("it leaves the list it was given alone", () => {
		const list = [hop, ball];
		sortEvents(list);
		expect(list.map((e) => e.name)).toEqual(["Hop", "Ball"]);
	});
});
