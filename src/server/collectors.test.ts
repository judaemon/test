import { beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * Cash collectors on the real database code, on a throwaway database: they
 * see one company's cash orders in one event, and what they mark is logged
 * under their name.
 */
process.env.DATABASE_PATH = join(
	mkdtempSync(join(tmpdir(), "oraia-test-")),
	"test.sqlite",
);

let db: typeof import("./db");
let repo: typeof import("./orders-repo");
let collectors: typeof import("./collectors-repo");
let logs: typeof import("./order-log-repo");
let pricing: typeof import("~/lib/pricing");
let catalog: typeof import("./catalog-repo");
let bouquet: { productId: string; variantId: string };

function place(opts: {
	company: string;
	className?: string;
	method?: "cash" | "gcash";
	eventId: string;
}) {
	const cart = pricing.priceCart(
		[{ ...bouquet, quantity: 1 }],
		catalog.listPublicProducts(),
	);
	const order = repo.createOrder({
		id: crypto.randomUUID(),
		details: {
			firstName: "Juan",
			lastName: opts.company || "Civ",
			fullName: `Juan ${opts.company}`,
			company: opts.company,
			serialNumber: "55001",
			className: opts.className ?? "1CL",
			email: "juan@example.com",
			notes: "",
			addDedication: false,
			dedicationFor: "",
			dedicationMessage: "",
		},
		cart,
		payment: { method: opts.method ?? "cash", status: "on_hold" },
	});
	db.getDb()
		.query(
			"UPDATE orders SET event_id = $eventId, event_number = number WHERE id = $id",
		)
		.run({ id: order.id, eventId: opts.eventId });
	return order;
}

beforeAll(async () => {
	expect(process.env.DATABASE_PATH).toContain("oraia-test-");
	db = await import("./db");
	repo = await import("./orders-repo");
	collectors = await import("./collectors-repo");
	logs = await import("./order-log-repo");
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

describe("cash collectors", () => {
	test("see only their company's cash orders in their event", () => {
		const mine = place({ company: "Alfa", eventId: "ev-a" });
		place({ company: "Alfa", method: "gcash", eventId: "ev-a" });
		place({ company: "Bravo", eventId: "ev-a" });
		place({ company: "Alfa", eventId: "ev-b" });
		place({ company: "", className: "Civilian", eventId: "ev-a" });
		const list = repo.listCompanyCashOrders("ev-a", "Alfa");
		expect(list.map((order) => order.id)).toEqual([mine.id]);
	});

	test("account names are unique", () => {
		collectors.insertCollector({
			userId: "u1",
			accountName: "alfasupshop2030",
			name: "Alfa S4/R4",
			company: "Alfa",
			eventId: "ev-a",
		});
		expect(collectors.accountNameTaken("alfasupshop2030")).toBe(true);
		expect(collectors.accountNameTaken("alfasupshop2030", "u1")).toBe(false);
		expect(() =>
			collectors.insertCollector({
				userId: "u2",
				accountName: "alfasupshop2030",
				name: "Other",
				company: "Bravo",
				eventId: "ev-a",
			}),
		).toThrow();
	});

	test("marking cash is logged as the collector", () => {
		const order = place({ company: "Charlie", eventId: "ev-a" });
		const actor = {
			type: "collector" as const,
			name: "Charlie S4/R4",
			userId: "u3",
			source: "/collect",
		};
		const after = repo.reviewPayment(order.id, "verified", actor.name, actor);
		expect(after.payment.status).toBe("verified");
		expect(after.payment.reviewedBy).toBe("Charlie S4/R4");
		const entry = logs
			.listOrderLog({ orderId: order.id })
			.entries.find((log) => log.action === "payment_review");
		expect(entry?.actor).toMatchObject({
			type: "collector",
			name: "Charlie S4/R4",
		});
	});
});
