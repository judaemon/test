import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * Each event numbers its orders from #1, and the last event's orders stay
 * there to look back on. Runs the real database code on a throwaway
 * database, never the shop's own.
 */
process.env.DATABASE_PATH = join(
	mkdtempSync(join(tmpdir(), "oraia-test-")),
	"test.sqlite",
);

let repo: typeof import("./orders-repo");
let events: typeof import("./events-repo");
let promos: typeof import("./order-promos-repo");
let pricing: typeof import("~/lib/pricing");
let catalog: typeof import("./catalog-repo");
let bouquet: { productId: string; variantId: string };

const DETAILS = {
	firstName: "Test",
	lastName: "Shopper",
	fullName: "Test Shopper",
	company: "",
	serialNumber: "12345",
	className: "Civilian",
	email: "shopper@example.com",
	notes: "",
	addDedication: false,
	dedicationFor: "",
	dedicationMessage: "",
};

function place(email = DETAILS.email) {
	const cart = pricing.priceCart(
		[{ ...bouquet, quantity: 1 }],
		catalog.listPublicProducts(),
	);
	return repo.createOrder({
		id: crypto.randomUUID(),
		details: { ...DETAILS, email },
		cart,
		payment: { method: "gcash", status: "on_hold" },
	});
}

const event = (name: string, status: "upcoming" | "current" | "done") => ({
	name,
	ordersOpenAt: "2026-11-01T09:00",
	ordersCloseAt: "2026-11-10T23:59",
	adminStartAt: "2026-11-01T09:00",
	adminEndAt: "2026-11-15T23:59",
	deliveryDates: ["2026-11-14"],
	status,
	notes: "",
	maxOrders: null,
});

beforeAll(async () => {
	expect(process.env.DATABASE_PATH).toContain("oraia-test-");
	const db = await import("./db");
	repo = await import("./orders-repo");
	events = await import("./events-repo");
	promos = await import("./order-promos-repo");
	pricing = await import("~/lib/pricing");
	catalog = await import("./catalog-repo");
	db.getDb();
	const product = catalog.listPublicProducts()[0];
	const variant = product?.variants[0];
	if (!product || !variant) throw new Error("The starter catalog is empty.");
	bouquet = { productId: product.id, variantId: variant.id };
	db.getDb()
		.query(
			`UPDATE bouquet_styles SET stock_quantity = 100, is_available = 1
			 WHERE bouquet_id = $productId AND slug = $variantId`,
		)
		.run(bouquet);
});

// Test files share one database connection: leave no event current behind.
afterAll(async () => {
	const db = await import("./db");
	db.getDb().query("UPDATE events SET status = 'done'").run();
});

describe("orders numbered per event", () => {
	let hop: string;
	let ball: string;
	let hopFirst: import("~/types/order").Order;
	let ballFirst: import("~/types/order").Order;

	// Other test files may have placed orders with no event already.
	let looseBefore = 0;
	test("with no event, orders count on among themselves", () => {
		looseBefore = repo.listOrders({ eventId: null }).length;
		const loose = place();
		expect(loose.number).toBe(String(looseBefore + 1));
		expect(loose.eventId).toBeUndefined();
	});

	test("the current event's orders start at #1", () => {
		hop = events.saveEvent(null, event("Hop", "current"));
		hopFirst = place();
		const second = place();
		expect(hopFirst.number).toBe("1");
		expect(second.number).toBe("2");
		expect(hopFirst.eventId).toBe(hop);
		expect(second.seq).toBe(hopFirst.seq + 1);
	});

	test("a new current event starts again at #1; the shop-wide count goes on", () => {
		const before = repo.latestOrderNumber();
		events.saveEvent(hop, event("Hop", "done"));
		ball = events.saveEvent(null, event("Ball", "current"));
		ballFirst = place("other@example.com");
		expect(ballFirst.number).toBe("1");
		expect(ballFirst.eventId).toBe(ball);
		expect(ballFirst.seq).toBe(before + 1);
		expect(repo.latestOrderNumber()).toBe(ballFirst.seq);
	});

	test("each event's orders stay its own", () => {
		expect(repo.listOrders({ eventId: hop })).toHaveLength(2);
		expect(repo.listOrders({ eventId: ball })).toHaveLength(1);
		expect(repo.listOrders({ eventId: null })).toHaveLength(looseBefore + 1);
		expect(repo.listOrders()).toHaveLength(looseBefore + 4);
		expect(events.eventOrderCount(hop)).toBe(2);
	});

	test("an older order with no email doesn't win a plain number", () => {
		const db = require("./db") as typeof import("./db");
		db.getDb()
			.query("UPDATE orders SET email = '' WHERE id = $id")
			.run({ id: hopFirst.id });
		expect(repo.getOrderByNumber("1")?.id).toBe(ballFirst.id);
		expect(repo.orderPayKey(ballFirst)).toBe("1");
		db.getDb()
			.query("UPDATE orders SET email = $email WHERE id = $id")
			.run({ id: hopFirst.id, email: DETAILS.email });
	});

	test("a plain number finds the current event's order", () => {
		expect(repo.getOrderByNumber("1")?.id).toBe(ballFirst.id);
		expect(repo.getOrderByPayKey("1")?.id).toBe(ballFirst.id);
	});

	test("with their email, a plain number finds their own order", () => {
		expect(repo.getOrderByNumber("1", DETAILS.email)?.details.email).toBe(
			DETAILS.email,
		);
		expect(repo.getOrderByNumber("1", "other@example.com")?.id).toBe(
			ballFirst.id,
		);
	});

	test("an older event's order gets a pay key that finds exactly it", () => {
		const key = repo.orderPayKey(hopFirst);
		expect(key).toBe(`o${hopFirst.seq}`);
		expect(repo.isPayKey(key)).toBe(true);
		expect(repo.getOrderByPayKey(key)?.id).toBe(hopFirst.id);
		expect(repo.orderPayKey(ballFirst)).toBe("1");
		expect(repo.getOrderByPayKey(hopFirst.id)?.id).toBe(hopFirst.id);
		expect(repo.isPayKey("1; DROP")).toBe(false);
	});

	test("the printer follows the shop-wide count across events", () => {
		const after = repo.listOrdersAfterNumber(hopFirst.seq);
		expect(after.map((o) => o.id)).toContain(ballFirst.id);
	});

	test("searching a number finds the event's own number", () => {
		const found = repo.listOrders({ eventId: ball, search: "1" });
		expect(found.map((o) => o.id)).toEqual([ballFirst.id]);
	});

	test("promo order counts start again each event", () => {
		expect(promos.countSerialOrders(DETAILS.serialNumber)).toBe(1);
	});

	test("the order log keeps each event's orders apart, by their own numbers", async () => {
		const log = await import("./order-log-repo");
		const hopLog = log.listOrderLog({ eventId: hop }).entries;
		const hopIds = repo.listOrders({ eventId: hop }).map((o) => o.id);
		expect(hopLog.length).toBeGreaterThan(0);
		expect(hopLog.every((entry) => hopIds.includes(entry.orderId))).toBe(true);
		const ballLog = log.listOrderLog({ eventId: ball }).entries;
		expect([...new Set(ballLog.map((entry) => entry.orderId))]).toEqual([
			ballFirst.id,
		]);
		expect(ballLog[0]?.orderNumber).toBe("1");
		// Left out, every event's changes show.
		const all = log.listOrderLog({ pageSize: 200 }).entries;
		expect(all.map((e) => e.orderId)).toEqual(
			expect.arrayContaining([hopFirst.id, ballFirst.id]),
		);
	});

	test("Logs shows only the event's order changes, and everything else", async () => {
		const logs = await import("./activity-log-repo");
		const orderNames = (eventId: string | null) =>
			logs
				.listLogs({ eventId, area: "orders", pageSize: 200 })
				.entries.map((entry) => entry.itemId)
				.filter((id, i, ids) => ids.indexOf(id) === i);
		expect(orderNames(ball)).toEqual([ballFirst.id]);
		expect(orderNames(hop)).toContain(hopFirst.id);
		expect(orderNames(hop)).not.toContain(ballFirst.id);
		// The order shows by its event's number.
		const [entry] = logs.listLogs({ eventId: ball, area: "orders" }).entries;
		expect(entry?.itemName).toBe("#1");
	});

	test("an event's numbers can't repeat", () => {
		const db = require("./db") as typeof import("./db");
		expect(() =>
			db
				.getDb()
				.query("UPDATE orders SET event_number = 2 WHERE id = $id")
				.run({ id: hopFirst.id }),
		).toThrow();
	});
});
