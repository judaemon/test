import type { AppliedPromo } from "~/lib/order-promo";
import type { PaymentMethod } from "~/lib/payment";
import { formatPrice } from "~/lib/product";
import {
	allowsMethod,
	type ItemScope,
	type MethodScope,
	methodsText,
	type SaleKind,
	saleCovers,
	shopToday,
} from "~/lib/sale";

/** Codes are letters and digits only, stored in capitals: BXB5, FIRSTORDER100. */
export const VOUCHER_CODE = /^[A-Z0-9]{3,20}$/;
export const VOUCHER_CODE_MAX = 20;
export const VOUCHER_NAME_MAX = 60;
/** Biggest percent a voucher can take off, so a typo can't give bouquets away. */
export const VOUCHER_PERCENT_MAX = 90;

/**
 * A code shoppers type at checkout for money off their order, set up in
 * Admin → Vouchers. Only those who have the code can use it; it isn't listed
 * anywhere in the shop. One discount per order: a voucher doesn't add to an
 * order promo, and the bigger of the two is used.
 */
export interface Voucher extends ItemScope, MethodScope {
	id: string;
	/** What shoppers type, in capitals, e.g. "BXB5". Unique. */
	code: string;
	/** Staff's own label, e.g. "First 50 orders promo"; shoppers don't see it. */
	name: string;
	kind: SaleKind;
	/** Percent off (1–90), or pesos off the order. */
	value: number;
	/** Percent vouchers: the most pesos it takes off; 0 for no cap. */
	maxDiscount: number;
	/** The order's eligible bouquets must come to at least this; 0 for none. */
	minSpend: number;
	/**
	 * Only bouquets that cost more than this each (after sale prices) are
	 * eligible: they count toward the minimum and get the discount. 0 for any.
	 */
	minItemPrice: number;
	/** Only for someone ordering for the first time (cancelled orders aside). */
	firstOrderOnly: boolean;
	/** How many orders can use it in all, e.g. the first 50; 0 for no limit. */
	usageLimit: number;
	/** How many orders each customer can use it on; 0 for no limit. */
	perCustomerLimit: number;
	/** First day, `YYYY-MM-DD`, Manila time. */
	startsOn: string;
	/** Last day, `YYYY-MM-DD`, or empty for no end. */
	endsOn: string;
	enabled: boolean;
}

/** A voucher as staff see it: with how many orders used it (not cancelled). */
export interface AdminVoucher extends Voucher {
	used: number;
}

export type VoucherStatus = "off" | "scheduled" | "live" | "ended" | "used-up";

export const VOUCHER_STATUS_LABELS: Record<VoucherStatus, string> = {
	off: "Off",
	scheduled: "Scheduled",
	live: "Live",
	ended: "Expired",
	"used-up": "Limit reached",
};

/** "BXB5 " or "bxb 5" as typed → "BXB5". */
export function normalizeVoucherCode(raw: string) {
	return raw.replace(/\s+/g, "").toUpperCase();
}

export function voucherStatus(
	voucher: Pick<Voucher, "enabled" | "startsOn" | "endsOn" | "usageLimit">,
	used: number,
	today = shopToday(),
): VoucherStatus {
	if (!voucher.enabled) return "off";
	if (voucher.endsOn && today > voucher.endsOn) return "ended";
	if (voucher.usageLimit > 0 && used >= voucher.usageLimit) return "used-up";
	if (today < voucher.startsOn) return "scheduled";
	return "live";
}

const peso = (amount: number) => formatPrice(amount, "PHP");

/** "5% off" or "₱100 off", with its cap: "5% off, up to ₱100". */
export function voucherLabel(
	voucher: Pick<Voucher, "kind" | "value" | "maxDiscount">,
) {
	if (voucher.kind === "amount") return `${peso(voucher.value)} off`;
	return voucher.maxDiscount > 0
		? `${voucher.value}% off, up to ${peso(voucher.maxDiscount)}`
		: `${voucher.value}% off`;
}

const shortDay = (value: string) =>
	new Date(`${value}T00:00:00Z`).toLocaleDateString("en-PH", {
		timeZone: "UTC",
		month: "short",
		day: "numeric",
		year: "numeric",
	});

/**
 * Its rules, a short line each: "Min. spend ₱1,000", "Only bouquets over
 * ₱500", "First 50 orders"… `scopeText` names what it's on, when not everything.
 */
export function voucherRules(
	voucher: Omit<Voucher, "id" | "code" | "name" | "enabled">,
	scopeText?: string,
) {
	return [
		...(voucher.scope === "selected" && scopeText ? [`On ${scopeText}`] : []),
		...(voucher.minItemPrice > 0
			? [`Only bouquets over ${peso(voucher.minItemPrice)} each`]
			: []),
		...(voucher.minSpend > 0 ? [`Min. spend ${peso(voucher.minSpend)}`] : []),
		...(voucher.firstOrderOnly ? ["First-time customers only"] : []),
		...(voucher.usageLimit > 0
			? [`First ${voucher.usageLimit} orders only`]
			: []),
		voucher.perCustomerLimit === 0
			? "No limit per customer"
			: voucher.perCustomerLimit === 1
				? "Once per customer"
				: `Up to ${voucher.perCustomerLimit} times per customer`,
		...(voucher.paymentMethods.length
			? [`Only when paying with ${methodsText(voucher.paymentMethods)}`]
			: []),
		voucher.endsOn
			? `${shortDay(voucher.startsOn)} to ${shortDay(voucher.endsOn)}`
			: `From ${shortDay(voucher.startsOn)}, no end date`,
	];
}

/** What's known about the customer placing the order. */
export interface VoucherCustomer {
	/** Their orders so far, cancelled ones aside. */
	ordersBefore: number;
	/** Their orders so far that used this voucher, cancelled ones aside. */
	usedBefore: number;
}

interface VoucherLine {
	productId: string;
	arrangement?: string;
	unitPrice: number;
	lineTotal: number;
}

/** The bag's bouquets the voucher is for: on its items and over its price. */
export function eligibleSubtotal(
	voucher: ItemScope & Pick<Voucher, "minItemPrice">,
	lines: readonly VoucherLine[],
) {
	const cents = lines
		.filter(
			(line) =>
				saleCovers(voucher, line) && line.unitPrice > voucher.minItemPrice,
		)
		.reduce((sum, line) => sum + Math.round(line.lineTotal * 100), 0);
	return cents / 100;
}

/**
 * Pesos off for bouquets worth `eligible`: a percent rounds up to whole pesos,
 * the way sale prices round in the shopper's favour, then any cap applies. It
 * never comes to more than the bouquets cost.
 */
export function voucherDiscount(
	voucher: Pick<Voucher, "kind" | "value" | "maxDiscount">,
	eligible: number,
) {
	if (eligible <= 0) return 0;
	let amount =
		voucher.kind === "percent"
			? Math.ceil(
					Math.round(Math.round(eligible * 100) * voucher.value) / 10_000,
				)
			: voucher.value;
	if (voucher.kind === "percent" && voucher.maxDiscount > 0)
		amount = Math.min(amount, voucher.maxDiscount);
	return Math.min(amount, eligible);
}

export type VoucherCheck =
	| { ok: true; amount: number }
	| { ok: false; message: string };

/**
 * Whether the voucher takes money off this order, and how much; or why not,
 * in words for the shopper. The server checks it again when the order is placed.
 */
export function checkVoucher(
	voucher: Voucher,
	order: {
		/** Orders that used it so far, cancelled ones aside. */
		used: number;
		/** Undefined until the shopper has typed who they are. */
		customer?: VoucherCustomer;
		lines: readonly VoucherLine[];
		method: PaymentMethod | null;
	},
	today = shopToday(),
): VoucherCheck {
	const fail = (message: string): VoucherCheck => ({ ok: false, message });
	switch (voucherStatus(voucher, order.used, today)) {
		case "off":
			return fail("This voucher isn’t available right now.");
		case "ended":
			return fail("This voucher has expired.");
		case "used-up":
			return fail("This voucher has been fully claimed.");
		case "scheduled":
			return fail(
				`This voucher can be used from ${shortDay(voucher.startsOn)}.`,
			);
	}
	if (order.customer) {
		if (voucher.firstOrderOnly && order.customer.ordersBefore > 0)
			return fail("This voucher is for first-time customers only.");
		if (
			voucher.perCustomerLimit > 0 &&
			order.customer.usedBefore >= voucher.perCustomerLimit
		)
			return fail(
				voucher.perCustomerLimit === 1
					? "You’ve already used this voucher."
					: `You’ve used this voucher ${voucher.perCustomerLimit} times, its limit.`,
			);
	}
	if (!allowsMethod(voucher, order.method))
		return fail(
			`Only when you pay with ${methodsText(voucher.paymentMethods)}.`,
		);
	const eligible = eligibleSubtotal(voucher, order.lines);
	if (eligible <= 0) {
		if (voucher.minItemPrice > 0)
			return fail(
				voucher.scope === "selected"
					? `Only for the voucher’s items over ${peso(voucher.minItemPrice)} each, and your bag has none.`
					: `Only for bouquets over ${peso(voucher.minItemPrice)} each, and your bag has none.`,
			);
		return fail("This voucher isn’t for the items in your bag.");
	}
	if (eligible < voucher.minSpend) {
		const short = roundUp(voucher.minSpend - eligible);
		return fail(
			voucher.scope === "selected" || voucher.minItemPrice > 0
				? `Min. spend ${peso(voucher.minSpend)} on eligible bouquets. Add ${peso(short)} more to use it.`
				: `Min. spend ${peso(voucher.minSpend)}. Add ${peso(short)} more to use it.`,
		);
	}
	return { ok: true, amount: voucherDiscount(voucher, eligible) };
}

const roundUp = (amount: number) => Math.ceil(amount * 100) / 100;

/** How an order shows the voucher it got: "Voucher BXB5". */
export const appliedVoucher = (
	voucher: Pick<Voucher, "id" | "code" | "paymentMethods">,
	amount: number,
): AppliedPromo => ({
	id: voucher.id,
	name: `Voucher ${voucher.code}`,
	code: voucher.code,
	amount,
	...(voucher.paymentMethods.length
		? { paymentMethods: [...voucher.paymentMethods] }
		: {}),
});

/**
 * One discount per order: the bigger of the order promo and the voucher. On
 * a tie the promo stays, so the voucher isn't used up for nothing.
 */
export function betterDiscount(
	promo: AppliedPromo | undefined,
	voucher: AppliedPromo | undefined,
) {
	if (!voucher) return promo;
	if (!promo) return voucher;
	return voucher.amount > promo.amount ? voucher : promo;
}
