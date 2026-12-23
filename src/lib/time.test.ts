import { describe, expect, test } from "bun:test";

import { shopStamp } from "./time";

describe("shopStamp", () => {
	test("is the time on the shop's clock (Manila, UTC+8)", () => {
		expect(shopStamp(new Date("2027-02-01T01:05:00Z"))).toBe(
			"2027-02-01T09:05",
		);
	});
	test("rolls over to the next day past Manila midnight", () => {
		expect(shopStamp(new Date("2027-02-27T16:30:00Z"))).toBe(
			"2027-02-28T00:30",
		);
	});
});
