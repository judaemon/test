import { beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * Vouchers on the real database code, on a throwaway database: uses are
 * counted from orders, cancelling gives one back, and the limits are checked
 * again where two checkouts can't both take the last use.
 */
process.env.DATABASE_PATH = join(
	mkdtempSync(join(tmpdir(), "oraia-test-")),
	"test.sqlite",
);

let repo: typeof import("./orders-repo");
let vouchers: typeof import("./vouchers-repo");
let pricing: typeof import("~/lib/pricing");
let lib: typeof import("~/lib/voucher");
let catalog: typeof import("./catalog-repo");
let bouquet: { productId: string; variantId: string };

const DETAILS = {
	firstName: "Test",
	lastName: "Shopper",
	fullName: "Test Shopper",
	company: "",
	serialNumber: "",
	className: "Civilian",
	email: "shopper@example.com",
	notes: "",
	addDedication: false,
	dedicationFor: "",
	dedicationMessage: "",
};

const INPUT = {
	code: "FIRST50",
	name: "First 50",
	kind: "amount" as const,
	value: 100,
	maxDiscount: 0,
	minSpend: 0,
	minItemPrice: 0,
	scope: "all" as const,
	arrangementTypes: [],
	products: [],
	includeCustom: false,
	paymentMethods: [],
	firstOrderOnly: false,
	usageLimit: 2,
	perCustomerLimit: 1,
	startsOn: "2026-01-01",
	endsOn: "",
	enabled: true,
};

/** Places an order, with the voucher when one is given. */
function place(email: string, voucher?: { id: string; code: string }) {
	const cart = pricing.priceCart(
		[{ ...bouquet, quantity: 1 }],
		catalog.listPublicProducts(),
	);
	return repo.createOrder({
		id: crypto.randomUUID(),
		details: { ...DETAILS, email },
		cart: pricing.withPromo(
			cart,
			voucher
				? lib.appliedVoucher({ ...voucher, paymentMethods: [] }, 100)
				: undefined,
		),
		payment: { method: "gcash", status: "on_hold" },
	});
}

beforeAll(async () => {
	expect(process.env.DATABASE_PATH).toContain("oraia-test-");
	const db = await import("./db");
	repo = await import("./orders-repo");
	vouchers = await import("./vouchers-repo");
	pricing = await import("~/lib/pricing");
	lib = await import("~/lib/voucher");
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

describe("vouchers", () => {
	test("codes are unique", () => {
		vouchers.saveVoucher(INPUT);
		expect(() => vouchers.saveVoucher(INPUT)).toThrow(
			"There’s already a voucher with the code FIRST50.",
		);
	});

	test("an order keeps the voucher, and uses are counted from orders", () => {
		const voucher = vouchers.findVoucherByCode("FIRST50");
		if (!voucher) throw new Error("missing");
		const order = place("a@example.com", voucher);
		expect(order.promo).toMatchObject({
			id: voucher.id,
			code: "FIRST50",
			name: "Voucher FIRST50",
			amount: 100,
		});
		expect(order.total).toBe(order.subtotal - 100);
		expect(vouchers.getVoucher(voucher.id)?.used).toBe(1);
		expect(vouchers.listVoucherOrders(voucher.id)).toHaveLength(1);
	});

	test("once per customer, matched by email in any case", () => {
		const voucher = vouchers.findVoucherByCode("FIRST50");
		if (!voucher) throw new Error("missing");
		expect(() => place("A@Example.com", voucher)).toThrow(
			"You’ve already used that voucher.",
		);
	});

	test("the last use goes to one order only, and cancelling gives it back", () => {
		const voucher = vouchers.findVoucherByCode("FIRST50");
		if (!voucher) throw new Error("missing");
		const second = place("b@example.com", voucher);
		expect(vouchers.getVoucher(voucher.id)?.used).toBe(2);
		expect(() => place("c@example.com", voucher)).toThrow(
			"the last use of that voucher was just taken",
		);
		repo.cancelOrder(second.id, {
			reason: "Changed mind",
			cancelledBy: "Test",
		});
		expect(vouchers.getVoucher(voucher.id)?.used).toBe(1);
		expect(place("c@example.com", voucher).promo?.code).toBe("FIRST50");
	});

	test("first-time customers only", () => {
		const first = vouchers.saveVoucher({
			...INPUT,
			code: "FIRSTORDER100",
			usageLimit: 0,
			firstOrderOnly: true,
		});
		place("returning@example.com");
		expect(() => place("returning@example.com", first)).toThrow(
			"first-time customers only",
		);
		const check = vouchers.checkVoucherCode("FIRSTORDER100", {
			who: { email: "returning@example.com", serialNumber: "" },
			lines: [{ productId: "x", unitPrice: 900, lineTotal: 900 }],
			method: null,
		});
		expect(check.check).toEqual({
			ok: false,
			message: "This voucher is for first-time customers only.",
		});
		expect(place("brand-new@example.com", first).promo?.amount).toBe(100);
	});

	test("an unknown code says so", () => {
		expect(
			vouchers.checkVoucherCode("NOPE", {
				who: { email: "", serialNumber: "" },
				lines: [],
				method: null,
			}).check,
		).toEqual({
			ok: false,
			message: "We don’t have a voucher with that code. Check the spelling.",
		});
	});

	test("a used voucher can't be deleted; an unused one can", () => {
		const used = vouchers.findVoucherByCode("FIRST50");
		if (!used) throw new Error("missing");
		expect(() => vouchers.deleteVoucher(used.id)).toThrow("Switch it off");
		const unused = vouchers.saveVoucher({ ...INPUT, code: "UNUSED1" });
		vouchers.deleteVoucher(unused.id);
		expect(vouchers.getVoucher(unused.id)).toBeUndefined();
	});
});
