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
let logs: typeof import("./order-log-repo");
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

/** Places an order of `quantity` bouquets, with the voucher when one is given. */
function place(
	email: string,
	voucher?: import("~/lib/voucher").Voucher,
	quantity = 1,
) {
	const cart = pricing.priceCart(
		[{ ...bouquet, quantity }],
		catalog.listPublicProducts(),
	);
	const check = voucher ? lib.checkTerms(voucher, cart.lines) : undefined;
	if (check && !check.ok) throw new Error(check.message);
	return repo.createOrder({
		id: crypto.randomUUID(),
		details: { ...DETAILS, email },
		cart: pricing.withPromo(
			cart,
			voucher && check?.ok
				? lib.appliedVoucher(voucher, check.amount)
				: undefined,
		),
		payment: { method: "gcash", status: "on_hold" },
	});
}

/** The shopper changes how many bouquets the order has. */
function editQuantity(order: import("~/types/order").Order, quantity: number) {
	const [line] = order.lines;
	if (!line) throw new Error("no line");
	return repo.updateCustomerOrder(order.id, {
		details: order.details,
		lines: [
			{
				...line,
				quantity,
				lineTotal: pricing.roundMoney(line.unitPrice * quantity),
				messages: undefined,
			},
		],
	});
}

/** What one of the test bouquets costs. */
const price = () =>
	pricing.priceCart([{ ...bouquet, quantity: 1 }], catalog.listPublicProducts())
		.lines[0]?.unitPrice ?? 0;

beforeAll(async () => {
	expect(process.env.DATABASE_PATH).toContain("oraia-test-");
	const db = await import("./db");
	repo = await import("./orders-repo");
	vouchers = await import("./vouchers-repo");
	pricing = await import("~/lib/pricing");
	lib = await import("~/lib/voucher");
	catalog = await import("./catalog-repo");
	logs = await import("./order-log-repo");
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
			terms: { kind: "amount", value: 100 },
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

	test("a voucher for chosen payment methods keeps the pay page to them", () => {
		const gcash = vouchers.saveVoucher({
			...INPUT,
			code: "GCASHONLY",
			usageLimit: 0,
			perCustomerLimit: 0,
			paymentMethods: ["gcash"],
		});
		const order = place("gcash@example.com", gcash);
		expect(order.promo?.paymentMethods).toEqual(["gcash"]);
	});
});

describe("editing an order with a voucher", () => {
	test("a percent is worked out again: more bouquets, more off, up to its cap", () => {
		const unit = price();
		const tenPct = vouchers.saveVoucher({
			...INPUT,
			code: "TENPCT",
			kind: "percent",
			value: 10,
			maxDiscount: Math.ceil(unit * 0.25),
			usageLimit: 0,
			perCustomerLimit: 0,
		});
		const order = place("grow@example.com", tenPct, 1);
		expect(order.promo?.amount).toBe(Math.ceil(unit / 10));
		const two = editQuantity(order, 2);
		expect(two.promo?.amount).toBe(Math.ceil((unit * 2) / 10));
		expect(two.total).toBe(two.subtotal - (two.promo?.amount ?? 0));
		// Five bouquets would be 50%: the cap stops it at a quarter of one.
		const five = editQuantity(two, 5);
		expect(five.promo?.amount).toBe(Math.ceil(unit * 0.25));
	});

	test("it keeps the rules it was placed with, whatever happens to the voucher", () => {
		const unit = price();
		const v = vouchers.saveVoucher({
			...INPUT,
			code: "KEEPRULES",
			kind: "percent",
			value: 10,
			usageLimit: 1,
			perCustomerLimit: 0,
		});
		const order = place("rules@example.com", v, 1);
		// The owner changes it to 50%, ends it and switches it off: the order
		// is still worked out at 10%, and its limit (now reached) doesn't matter.
		vouchers.saveVoucher(
			{ ...v, value: 50, endsOn: "2026-01-01", enabled: false },
			v.id,
		);
		const edited = editQuantity(order, 2);
		expect(edited.promo?.amount).toBe(Math.ceil((unit * 2) / 10));
		expect(edited.promo?.code).toBe("KEEPRULES");
	});

	test("below its min. spend it comes off, and its use is given back", () => {
		const unit = price();
		const v = vouchers.saveVoucher({
			...INPUT,
			code: "MINSPEND",
			minSpend: unit * 2,
			usageLimit: 1,
		});
		const order = place("drop@example.com", v, 2);
		expect(order.promo?.amount).toBe(100);
		expect(vouchers.getVoucher(v.id)?.used).toBe(1);
		const edited = editQuantity(order, 1);
		expect(edited.promo).toBeUndefined();
		expect(edited.total).toBe(edited.subtotal);
		// Given back: someone else can now take the only use.
		expect(vouchers.getVoucher(v.id)?.used).toBe(0);
		expect(place("next@example.com", v, 2).promo?.code).toBe("MINSPEND");
		// Adding bouquets back doesn't bring it back: it was given up.
		expect(editQuantity(edited, 2).promo).toBeUndefined();
	});

	test("the order log says the discount changed", () => {
		const unit = price();
		const v = vouchers.saveVoucher({
			...INPUT,
			code: "LOGGED",
			minSpend: unit * 2,
			usageLimit: 0,
		});
		const order = place("log@example.com", v, 2);
		editQuantity(order, 1);
		const log = logs.listOrderLog({ orderId: order.id }).entries;
		expect(
			log.some(
				(entry) =>
					entry.field === "discount" &&
					entry.from?.startsWith("Voucher LOGGED") &&
					!entry.to,
			),
		).toBe(true);
	});

	test("staff cancelling a bouquet works the voucher out again too", () => {
		const unit = price();
		const v = vouchers.saveVoucher({
			...INPUT,
			code: "CANCELONE",
			minSpend: unit * 2,
			usageLimit: 0,
		});
		const order = place("cancel@example.com", v, 2);
		const [line] = order.lines;
		if (!line) throw new Error("no line");
		const after = repo.cancelBouquet(order.id, {
			lineKey: `${line.productId}::${line.variantId}`,
			unit: 0,
			reason: "Out of roses",
			cancelledBy: "Test",
		});
		expect(after.promo).toBeUndefined();
		expect(after.total).toBe(unit);
	});
});
