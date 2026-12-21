import { describe, expect, test } from "bun:test";
import {
	appliedVoucher,
	betterDiscount,
	checkVoucher,
	discountAfterEdit,
	normalizeVoucherCode,
	type Voucher,
	voucherDiscount,
	voucherLabel,
	voucherStatus,
} from "./voucher";

const base: Voucher = {
	id: "v1",
	code: "BXB5",
	name: "",
	kind: "percent",
	value: 5,
	maxDiscount: 0,
	minSpend: 0,
	minItemPrice: 0,
	scope: "all",
	arrangementTypes: [],
	products: [],
	includeCustom: false,
	paymentMethods: [],
	firstOrderOnly: false,
	usageLimit: 0,
	perCustomerLimit: 1,
	startsOn: "2026-12-01",
	endsOn: "",
	enabled: true,
};

const line = (unitPrice: number, quantity = 1, productId = "odette") => ({
	productId,
	arrangement: "bouquet",
	unitPrice,
	lineTotal: unitPrice * quantity,
});

const TODAY = "2026-12-21";
const check = (
	voucher: Partial<Voucher>,
	lines = [line(1000)],
	extra: Partial<Parameters<typeof checkVoucher>[1]> = {},
) =>
	checkVoucher(
		{ ...base, ...voucher },
		{ used: 0, lines, method: null, ...extra },
		TODAY,
	);

describe("codes", () => {
	test("are trimmed, spaces dropped and capitalised", () => {
		expect(normalizeVoucherCode(" bxb 5 ")).toBe("BXB5");
	});
});

describe("discount", () => {
	test("a peso voucher takes its amount, never more than the bouquets", () => {
		expect(voucherDiscount({ ...base, kind: "amount", value: 100 }, 1000)).toBe(
			100,
		);
		expect(voucherDiscount({ ...base, kind: "amount", value: 100 }, 80)).toBe(
			80,
		);
	});
	test("a percent rounds up to whole pesos, without float error", () => {
		expect(voucherDiscount(base, 1250)).toBe(63);
		expect(voucherDiscount({ ...base, value: 7 }, 1100)).toBe(77);
	});
	test("a percent stops at its cap", () => {
		expect(voucherDiscount({ ...base, maxDiscount: 100 }, 5000)).toBe(100);
		expect(voucherLabel({ ...base, maxDiscount: 100 })).toBe(
			"5% off, up to ₱100",
		);
	});
});

describe("status", () => {
	test("off, scheduled, live, expired, limit reached", () => {
		expect(voucherStatus({ ...base, enabled: false }, 0, TODAY)).toBe("off");
		expect(voucherStatus({ ...base, startsOn: "2026-12-25" }, 0, TODAY)).toBe(
			"scheduled",
		);
		expect(voucherStatus(base, 0, TODAY)).toBe("live");
		expect(voucherStatus({ ...base, endsOn: "2026-12-20" }, 0, TODAY)).toBe(
			"ended",
		);
		expect(voucherStatus({ ...base, usageLimit: 50 }, 50, TODAY)).toBe(
			"used-up",
		);
		// Its last day still counts, Manila time.
		expect(voucherStatus({ ...base, endsOn: TODAY }, 0, TODAY)).toBe("live");
	});
});

describe("the owner's examples", () => {
	test("FIRSTORDER100: ₱100 off a first order only", () => {
		const first = { kind: "amount" as const, value: 100, firstOrderOnly: true };
		expect(
			check(first, [line(1000)], {
				customer: { ordersBefore: 0, usedBefore: 0 },
			}),
		).toEqual({ ok: true, amount: 100 });
		expect(
			check(first, [line(1000)], {
				customer: { ordersBefore: 2, usedBefore: 0 },
			}),
		).toEqual({
			ok: false,
			message: "This voucher is for first-time customers only.",
		});
	});

	test("BXB5: 5% off the first 50 orders, only bouquets over ₱500", () => {
		const bxb5 = { usageLimit: 50, minItemPrice: 500 };
		// The ₱500 one doesn't count; the ₱1,200 one gets 5%.
		expect(check(bxb5, [line(500), line(1200)])).toEqual({
			ok: true,
			amount: 60,
		});
		expect(check(bxb5, [line(500, 3)])).toEqual({
			ok: false,
			message: "It’s only for bouquets over ₱500 each, and your bag has none.",
		});
		expect(check(bxb5, [line(1200)], { used: 50 })).toEqual({
			ok: false,
			message: "This voucher has been fully claimed.",
		});
	});
});

describe("conditions", () => {
	test("min. spend goes by eligible bouquets and says how much more", () => {
		expect(check({ minSpend: 1500 }, [line(1000)])).toEqual({
			ok: false,
			message: "Min. spend ₱1,500. Add ₱500 more to use it.",
		});
		expect(check({ minSpend: 1500 }, [line(1500)]).ok).toBe(true);
	});
	test("once per customer", () => {
		expect(
			check({}, [line(1000)], { customer: { ordersBefore: 3, usedBefore: 1 } }),
		).toEqual({ ok: false, message: "You’ve already used this voucher." });
		expect(
			check({ perCustomerLimit: 0 }, [line(1000)], {
				customer: { ordersBefore: 3, usedBefore: 4 },
			}).ok,
		).toBe(true);
	});
	test("for chosen payment methods", () => {
		const gcash = { paymentMethods: ["gcash" as const] };
		expect(check(gcash, [line(1000)], { method: "cash" })).toEqual({
			ok: false,
			message: "Only when you pay with GCash.",
		});
		expect(check(gcash, [line(1000)], { method: "gcash" }).ok).toBe(true);
	});
	test("for chosen items", () => {
		expect(
			check({ scope: "selected", products: ["celeste"] }, [line(1000)]),
		).toEqual({
			ok: false,
			message: "This voucher isn’t for the items in your bag.",
		});
	});
	test("expired and not yet started", () => {
		expect(check({ endsOn: "2026-12-01" })).toEqual({
			ok: false,
			message: "This voucher has expired.",
		});
		expect(check({ startsOn: "2026-12-25" }).ok).toBe(false);
	});
});

describe("one discount per order", () => {
	const promo = { id: "p", name: "10th Flower Promo", amount: 500 };
	const voucher = { id: "v", name: "Voucher BXB5", code: "BXB5", amount: 60 };
	test("the bigger one wins; a tie keeps the promo", () => {
		expect(betterDiscount(promo, voucher)).toBe(promo);
		expect(betterDiscount({ ...promo, amount: 20 }, voucher)).toBe(voucher);
		expect(betterDiscount({ ...promo, amount: 60 }, voucher)?.id).toBe("p");
		expect(betterDiscount(undefined, voucher)).toBe(voucher);
	});
});

describe("after an order is edited", () => {
	const placed = (voucher: Partial<Voucher>, lines = [line(1000)]) => {
		const full = { ...base, ...voucher };
		const check = checkVoucher(full, { used: 0, lines, method: null }, TODAY);
		if (!check.ok) throw new Error(check.message);
		return appliedVoucher(full, check.amount);
	};

	test("a percent follows the eligible bouquets, up to its cap", () => {
		const promo = placed({ maxDiscount: 120 });
		expect(promo.amount).toBe(50);
		expect(discountAfterEdit(promo, [line(1000, 2)]).promo?.amount).toBe(100);
		expect(discountAfterEdit(promo, [line(1000, 5)]).promo?.amount).toBe(120);
	});

	test("BXB5 comes off when only ₱500-and-below bouquets are left", () => {
		const promo = placed({ minItemPrice: 500 }, [line(500), line(1200)]);
		expect(promo.amount).toBe(60);
		expect(discountAfterEdit(promo, [line(500), line(450)])).toEqual({
			lost: "Voucher BXB5 comes off. It’s only for bouquets over ₱500 each, and the order has none.",
		});
	});

	test("below the min. spend it comes off and says how much would keep it", () => {
		const promo = placed({ kind: "amount", value: 100, minSpend: 1500 }, [
			line(1600),
		]);
		expect(discountAfterEdit(promo, [line(1000)]).lost).toBe(
			"Voucher BXB5 comes off. Min. spend ₱1,500. Add ₱500 more to keep it.",
		);
	});

	test("its own rules, not the voucher as it is now", () => {
		const promo = placed({});
		// The owner later turns BXB5 into 50% off and switches it off: the
		// order's copy is untouched.
		expect(promo.terms?.value).toBe(5);
		expect(discountAfterEdit(promo, [line(2000)]).promo?.amount).toBe(100);
	});

	test("a peso voucher never takes off more than what's left", () => {
		const promo = placed({ kind: "amount", value: 300 });
		expect(discountAfterEdit(promo, [line(200)]).promo?.amount).toBe(200);
	});

	test("an order promo (not a voucher) stays, capped at the bouquets", () => {
		const promo = { id: "p", name: "10th Flower Promo", amount: 500 };
		expect(discountAfterEdit(promo, [line(300)]).promo?.amount).toBe(300);
		expect(discountAfterEdit(undefined, [line(300)])).toEqual({});
	});
});
