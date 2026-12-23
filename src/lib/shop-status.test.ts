import { describe, expect, test } from "bun:test";

import {
	checkWish,
	cleanWishName,
	isOrderingPath,
	isShoppingPath,
	orderingPhase,
	shopModeForEvent,
} from "./shop-status";

describe("isOrderingPath", () => {
	test("ordering pages go home while the shop is view only", () => {
		for (const path of ["/custom", "/checkout/", "/promos"])
			expect(isOrderingPath(path)).toBe(true);
	});
	test("the home page, bouquets and orders stay", () => {
		for (const path of [
			"/",
			"/shop",
			"/products/fiona",
			"/order/abc",
			"/active-orders",
			"/customer",
		])
			expect(isOrderingPath(path)).toBe(false);
	});
});

describe("isShoppingPath", () => {
	test("shopping pages close with the shop", () => {
		for (const path of [
			"/",
			"/shop",
			"/shop/",
			"/products/fiona",
			"/custom",
			"/checkout",
			"/promos",
		])
			expect(isShoppingPath(path)).toBe(true);
	});
	test("orders, payment, accounts and card pages stay open", () => {
		for (const path of [
			"/order/abc",
			"/pay/1043",
			"/active-orders",
			"/account",
			"/sign-in",
			"/hello",
			"/b/Ab3dE9xYz1",
			"/admin/orders",
			"/shopping-bag",
		])
			expect(isShoppingPath(path)).toBe(false);
	});
});

describe("cleanWishName", () => {
	test("tidies spaces", () => {
		expect(cleanWishName("  Ana   Cruz ")).toBe("Ana Cruz");
		expect(cleanWishName("José\nRizal")).toBe("José Rizal");
	});
	test("rejects empty, too short, too long, or no letters", () => {
		expect(cleanWishName("")).toBeUndefined();
		expect(cleanWishName("A")).toBeUndefined();
		expect(cleanWishName("x".repeat(61))).toBeUndefined();
		expect(cleanWishName("12345")).toBeUndefined();
		expect(cleanWishName(42)).toBeUndefined();
	});
});

describe("checkWish", () => {
	const cadet = {
		name: "Ana Cruz",
		company: "Alfa",
		serialNumber: "C-12345",
		date: "2026-11-14",
	};
	test("a cadet needs company, serial number and day", () => {
		expect(checkWish(cadet)).toEqual({
			ok: true,
			wish: { ...cadet, serialNumber: "12345" },
		});
		const result = checkWish({ ...cadet, serialNumber: "" });
		expect(!result.ok && Object.keys(result.errors)).toEqual(["serialNumber"]);
		const unknown = checkWish({ ...cadet, company: "Zulu" });
		expect(!unknown.ok && unknown.errors.company).toBeTruthy();
	});
	test("civilians leave the serial number out", () => {
		const result = checkWish({ ...cadet, company: "Civilian" });
		expect(result.ok && result.wish).toMatchObject({
			company: "Civilian",
			serialNumber: "",
		});
	});
	test("only November 14 or 15", () => {
		for (const date of ["", "2026-11-16", "tomorrow"]) {
			const result = checkWish({ ...cadet, date });
			expect(!result.ok && result.errors.date).toBeTruthy();
		}
		expect(checkWish({ ...cadet, date: "2026-11-15" }).ok).toBe(true);
	});
	test("needs a company and a name", () => {
		const result = checkWish({ date: "2026-11-14" });
		expect(!result.ok && Object.keys(result.errors).sort()).toEqual([
			"company",
			"name",
		]);
	});
});

describe("shopModeForEvent", () => {
	const NOW = "2027-02-20T12:00";
	const event = (maxOrders: number | null) => ({
		maxOrders,
		ordersOpenAt: "2027-02-01T09:00",
		ordersCloseAt: "2027-02-27T17:00",
	});
	test("no current event: view only", () => {
		expect(shopModeForEvent(null, 0, NOW)).toBe("view");
	});
	test("a current event takes orders, with or without a most", () => {
		expect(shopModeForEvent(event(null), 5000, NOW)).toBe("open");
		expect(shopModeForEvent(event(300), 299, NOW)).toBe("open");
	});
	test("at its most orders, it's fully booked", () => {
		expect(shopModeForEvent(event(300), 300, NOW)).toBe("closed");
		expect(shopModeForEvent(event(300), 301, NOW)).toBe("closed");
	});
	test("it opens at its opening time, not a minute before", () => {
		expect(shopModeForEvent(event(null), 0, "2027-02-01T08:59")).toBe("view");
		expect(shopModeForEvent(event(null), 0, "2027-02-01T09:00")).toBe("open");
	});
	test("it stops at its closing time, full or not", () => {
		expect(shopModeForEvent(event(null), 0, "2027-02-27T16:59")).toBe("open");
		expect(shopModeForEvent(event(null), 0, "2027-02-27T17:00")).toBe("view");
		expect(shopModeForEvent(event(300), 300, "2027-03-01T00:00")).toBe("view");
	});
});

describe("orderingPhase", () => {
	const event = {
		ordersOpenAt: "2027-02-01T09:00",
		ordersCloseAt: "2027-02-27T17:00",
	};
	test("soon, open, then over", () => {
		expect(orderingPhase(event, "2027-01-31T23:59")).toBe("soon");
		expect(orderingPhase(event, "2027-02-01T09:00")).toBe("open");
		expect(orderingPhase(event, "2027-02-27T17:00")).toBe("over");
	});
});

describe("checkWish days", () => {
	test("takes the event's days when given", () => {
		const wish = { name: "Ana Cruz", company: "Civilian", date: "2027-03-06" };
		expect(checkWish(wish, ["2027-03-06"]).ok).toBe(true);
		expect(checkWish(wish).ok).toBe(false);
	});
});
