import { createServerFn } from "@tanstack/solid-start";
import { PAYMENT_METHODS, type PaymentMethod } from "~/lib/payment";
import { type ItemScope, SALE_KINDS, SALE_SCOPES } from "~/lib/sale";
import {
	type AdminVoucher,
	normalizeVoucherCode,
	VOUCHER_CODE,
	VOUCHER_NAME_MAX,
	VOUCHER_PERCENT_MAX,
} from "~/lib/voucher";
import { requirePermission } from "../admin-auth";
import { listArrangementTypes } from "../arrangement-types-repo";
import { listAdminProducts } from "../catalog-repo";
import { asRecord, InputError, oneOf, text } from "../validate";
import {
	deleteVoucher,
	getVoucher,
	listVoucherOrders,
	listVouchers,
	saveVoucher,
	VoucherCodeTaken,
	type VoucherInput,
} from "../vouchers-repo";

const isDay = (value: string) =>
	/^\d{4}-\d{2}-\d{2}$/.test(value) &&
	new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;

const ids = (value: unknown) =>
	Array.isArray(value)
		? [
				...new Set(
					value.filter(
						(id): id is string =>
							typeof id === "string" && id.length > 0 && id.length <= 64,
					),
				),
			].slice(0, 500)
		: [];

/** A whole number of pesos or uses; empty means 0 (none). */
function wholeNumber(value: unknown, message: string, max = 1_000_000) {
	if (value === "" || value === undefined || value === null) return 0;
	const number = Number(value);
	if (!Number.isInteger(number) || number < 0 || number > max)
		throw new InputError(message);
	return number;
}

/** Checks a voucher from the form; throws InputError with what to fix. */
export function parseVoucherInput(input: unknown): VoucherInput {
	const source = asRecord(input);
	const code = normalizeVoucherCode(
		typeof source.code === "string" ? source.code : "",
	);
	if (!code) throw new InputError("Enter the code shoppers will type.");
	if (!VOUCHER_CODE.test(code))
		throw new InputError(
			"Use 3 to 20 letters and numbers for the code, no spaces or symbols, e.g. BXB5.",
		);
	const kind = oneOf(source.kind, SALE_KINDS, "Discount type");
	const value = Number(source.value);
	if (!Number.isInteger(value) || value < 1)
		throw new InputError(
			kind === "percent"
				? "Enter a whole percent, like 5."
				: "Enter a whole peso amount, like 100.",
		);
	if (kind === "percent" && value > VOUCHER_PERCENT_MAX)
		throw new InputError(
			`A voucher can take up to ${VOUCHER_PERCENT_MAX}% off. For more, use a peso amount.`,
		);
	if (kind === "amount" && value > 100_000)
		throw new InputError("That amount is too large.");
	const maxDiscount =
		kind === "percent"
			? wholeNumber(
					source.maxDiscount,
					"Enter the most it can take off in whole pesos, or leave it empty for no cap.",
				)
			: 0;
	const minSpend = wholeNumber(
		source.minSpend,
		"Enter the minimum spend in whole pesos, or leave it empty for none.",
	);
	const minItemPrice = wholeNumber(
		source.minItemPrice,
		"Enter the bouquet price in whole pesos, or leave it empty for any price.",
	);
	const usageLimit = wholeNumber(
		source.usageLimit,
		"Enter how many orders can use it, or leave it empty for no limit.",
		100_000,
	);
	const perCustomerLimit = wholeNumber(
		source.perCustomerLimit,
		"Enter how many times each customer can use it, or 0 for no limit.",
		1000,
	);
	if (usageLimit > 0 && perCustomerLimit > usageLimit)
		throw new InputError(
			"Each customer can’t use it more times than all orders together.",
		);
	const startsOn = text(source, "startsOn", { label: "First day", max: 10 });
	const endsOn = text(source, "endsOn", {
		label: "Last day",
		max: 10,
		required: false,
	});
	if (!isDay(startsOn)) throw new InputError("Choose the first day.");
	if (endsOn && !isDay(endsOn)) throw new InputError("Check the last day.");
	if (endsOn && endsOn < startsOn)
		throw new InputError("The last day can’t be before the first day.");
	return {
		code,
		name: text(source, "name", {
			label: "Name",
			max: VOUCHER_NAME_MAX,
			required: false,
		}),
		kind,
		value,
		maxDiscount,
		minSpend,
		minItemPrice,
		...parseScope(source),
		paymentMethods: parseMethods(source.paymentMethods),
		firstOrderOnly: source.firstOrderOnly === true,
		usageLimit,
		perCustomerLimit,
		startsOn,
		endsOn,
		enabled: source.enabled !== false,
	};
}

function parseMethods(value: unknown): PaymentMethod[] {
	if (!Array.isArray(value)) return [];
	return PAYMENT_METHODS.filter((method) => value.includes(method));
}

function parseScope(source: Record<string, unknown>): ItemScope {
	const scope = oneOf(source.scope ?? "all", SALE_SCOPES, "Applies to");
	const chosen: ItemScope = {
		scope,
		arrangementTypes: scope === "selected" ? ids(source.arrangementTypes) : [],
		products: scope === "selected" ? ids(source.products) : [],
		includeCustom: scope === "selected" && source.includeCustom === true,
	};
	if (
		scope === "selected" &&
		!chosen.arrangementTypes.length &&
		!chosen.products.length &&
		!chosen.includeCustom
	)
		throw new InputError("Choose what the voucher is for.");
	return chosen;
}

/** What a voucher can be put on, for the scope picker and summaries. */
function scopeOptions() {
	return {
		arrangementTypes: listArrangementTypes().map(({ id, pluralName }) => ({
			id,
			name: pluralName,
		})),
		products: listAdminProducts().map((product) => ({
			id: product.id,
			name: product.title,
			arrangement: product.arrangement,
			hidden: !product.isVisible,
		})),
	};
}

export const listVouchersAdmin = createServerFn({ method: "GET" }).handler(
	async () => {
		await requirePermission("sales.view");
		return { vouchers: listVouchers(), ...scopeOptions() };
	},
);

/** One voucher ("new" for none), what it can be on, and the orders that used it. */
export const getVoucherAdmin = createServerFn({ method: "GET" })
	.validator((id: unknown) => {
		if (typeof id !== "string" || !id || id.length > 64)
			throw new Error("Invalid voucher id");
		return id;
	})
	.handler(async ({ data }) => {
		await requirePermission("sales.view");
		const voucher = data === "new" ? undefined : getVoucher(data);
		if (data !== "new" && !voucher) return null;
		return {
			voucher,
			orders: voucher ? listVoucherOrders(voucher.id) : [],
			...scopeOptions(),
		};
	});

export type VoucherResult =
	| { ok: true; voucher: AdminVoucher }
	| { ok: false; message: string };

export const saveVoucherFn = createServerFn({ method: "POST" })
	.validator((input: unknown) => {
		const source = asRecord(input);
		const id =
			typeof source.id === "string" && source.id ? source.id.slice(0, 64) : "";
		try {
			return { id, voucher: parseVoucherInput(source.voucher), error: "" };
		} catch (error) {
			if (error instanceof InputError)
				return { id, voucher: null, error: error.message };
			throw error;
		}
	})
	.handler(async ({ data }): Promise<VoucherResult> => {
		await requirePermission("sales.manage");
		if (!data.voucher) return { ok: false, message: data.error };
		try {
			return {
				ok: true,
				voucher: saveVoucher(data.voucher, data.id || undefined),
			};
		} catch (error) {
			if (error instanceof VoucherCodeTaken)
				return { ok: false, message: error.message };
			throw error;
		}
	});

export const deleteVoucherFn = createServerFn({ method: "POST" })
	.validator((input: unknown) => text(asRecord(input), "id", { max: 64 }))
	.handler(async ({ data }) => {
		await requirePermission("sales.manage");
		deleteVoucher(data);
		return { ok: true as const };
	});
