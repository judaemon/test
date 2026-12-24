import { describe, expect, test } from "bun:test";

import {
	addDays,
	defaultAdminWindow,
	type ShopEvent,
	sortEvents,
	statusesAt,
} from "./events";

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
	adminStartAt: "2026-01-01T00:00",
	adminEndAt: `${day}T23:59`,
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

describe("admin times", () => {
	test("by default the admin runs from ordering's open to 5 days after it closes", () => {
		expect(defaultAdminWindow("2026-12-01T09:00", "2026-12-23T23:59")).toEqual({
			adminStartAt: "2026-12-01T09:00",
			adminEndAt: "2026-12-28T23:59",
		});
		expect(addDays("2026-12-30T10:00", 5)).toBe("2027-01-04T10:00");
	});

	const hop = {
		id: "hop",
		ordersOpenAt: "2026-12-01T09:00",
		ordersCloseAt: "2026-12-23T23:59",
		adminStartAt: "2026-12-01T09:00",
		adminEndAt: "2026-12-28T23:59",
	};
	test("an event is upcoming, then current, then done", () => {
		expect(statusesAt([hop], "2026-11-30T23:59").hop).toBe("upcoming");
		expect(statusesAt([hop], "2026-12-01T09:00").hop).toBe("current");
		// Ordering over, but staff still fulfill it.
		expect(statusesAt([hop], "2026-12-25T12:00").hop).toBe("current");
		expect(statusesAt([hop], "2026-12-28T23:59").hop).toBe("done");
	});

	test("with overlapping admin times, the one taking orders is current", () => {
		const ball = {
			id: "ball",
			ordersOpenAt: "2026-12-26T09:00",
			ordersCloseAt: "2027-01-05T23:59",
			adminStartAt: "2026-12-26T09:00",
			adminEndAt: "2027-01-10T23:59",
		};
		expect(statusesAt([hop, ball], "2026-12-25T12:00")).toEqual({
			hop: "current",
			ball: "upcoming",
		});
		expect(statusesAt([hop, ball], "2026-12-26T10:00")).toEqual({
			hop: "done",
			ball: "current",
		});
		expect(statusesAt([hop, ball], "2027-01-11T00:00")).toEqual({
			hop: "done",
			ball: "done",
		});
	});
});
