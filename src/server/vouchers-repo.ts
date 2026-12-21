import type { Database } from "bun:sqlite";
import type { PaymentMethod } from "~/lib/payment";
import { type SaleKind, type SaleScope, shopToday } from "~/lib/sale";
import {
	type AdminVoucher,
	checkVoucher,
	type Voucher,
	type VoucherCheck,
	type VoucherCustomer,
	voucherStatus,
} from "~/lib/voucher";
import { getDb, nowIso } from "./db";

interface VoucherRow {
	id: string;
	code: string;
	name: string;
	kind: SaleKind;
	value: number;
	max_discount: number;
	min_spend: number;
	min_item_price: number;
	scope: SaleScope;
	arrangement_types: string;
	products: string;
	include_custom: number;
	payment_methods: string;
	first_order_only: number;
	usage_limit: number;
	per_customer_limit: number;
	starts_on: string;
	ends_on: string;
	enabled: number;
	used: number;
}

const toVoucher = (row: VoucherRow): AdminVoucher => ({
	id: row.id,
	code: row.code,
	name: row.name,
	kind: row.kind,
	value: row.value,
	maxDiscount: row.max_discount,
	minSpend: row.min_spend,
	minItemPrice: row.min_item_price,
	scope: row.scope,
	arrangementTypes: JSON.parse(row.arrangement_types) as string[],
	products: JSON.parse(row.products) as string[],
	includeCustom: row.include_custom === 1,
	paymentMethods: JSON.parse(row.payment_methods) as PaymentMethod[],
	firstOrderOnly: row.first_order_only === 1,
	usageLimit: row.usage_limit,
	perCustomerLimit: row.per_customer_limit,
	startsOn: row.starts_on,
	endsOn: row.ends_on,
	enabled: row.enabled === 1,
	used: row.used,
});

/** Each voucher with how many orders used it; cancelled ones don't count. */
const SELECT_VOUCHERS = `
	SELECT v.*, (
		SELECT COUNT(*) FROM orders o
		WHERE o.voucher_id = v.id AND o.stage != 'cancelled'
	) AS used
	FROM vouchers v`;

export function listVouchers(): AdminVoucher[] {
	return (
		getDb()
			.query(`${SELECT_VOUCHERS} ORDER BY v.created_at DESC`)
			.all() as VoucherRow[]
	).map(toVoucher);
}

export function getVoucher(id: string, db = getDb()): AdminVoucher | undefined {
	const row = db
		.query(`${SELECT_VOUCHERS} WHERE v.id = $id`)
		.get({ id }) as VoucherRow | null;
	return row ? toVoucher(row) : undefined;
}

export function findVoucherByCode(
	code: string,
	db = getDb(),
): AdminVoucher | undefined {
	const row = db
		.query(`${SELECT_VOUCHERS} WHERE v.code = $code`)
		.get({ code }) as VoucherRow | null;
	return row ? toVoucher(row) : undefined;
}

export type VoucherInput = Omit<Voucher, "id">;

export class VoucherCodeTaken extends Error {}

export function saveVoucher(input: VoucherInput, id?: string): AdminVoucher {
	const db = getDb();
	const voucherId = id ?? crypto.randomUUID();
	const taken = db
		.query("SELECT id FROM vouchers WHERE code = $code AND id != $id")
		.get({ code: input.code, id: voucherId });
	if (taken)
		throw new VoucherCodeTaken(
			`There’s already a voucher with the code ${input.code}.`,
		);
	const values = {
		id: voucherId,
		code: input.code,
		name: input.name,
		kind: input.kind,
		value: input.value,
		maxDiscount: input.maxDiscount,
		minSpend: input.minSpend,
		minItemPrice: input.minItemPrice,
		scope: input.scope,
		arrangementTypes: JSON.stringify(input.arrangementTypes),
		products: JSON.stringify(input.products),
		includeCustom: input.includeCustom ? 1 : 0,
		paymentMethods: JSON.stringify(input.paymentMethods),
		firstOrderOnly: input.firstOrderOnly ? 1 : 0,
		usageLimit: input.usageLimit,
		perCustomerLimit: input.perCustomerLimit,
		startsOn: input.startsOn,
		endsOn: input.endsOn,
		enabled: input.enabled ? 1 : 0,
		now: nowIso(),
	};
	if (id) {
		const result = db
			.query(
				`UPDATE vouchers SET code = $code, name = $name, kind = $kind, value = $value,
				   max_discount = $maxDiscount, min_spend = $minSpend, min_item_price = $minItemPrice,
				   scope = $scope, arrangement_types = $arrangementTypes, products = $products,
				   include_custom = $includeCustom, payment_methods = $paymentMethods,
				   first_order_only = $firstOrderOnly, usage_limit = $usageLimit,
				   per_customer_limit = $perCustomerLimit, starts_on = $startsOn, ends_on = $endsOn,
				   enabled = $enabled, updated_at = $now
				 WHERE id = $id`,
			)
			.run(values);
		if (result.changes === 0) throw new Error("That voucher was deleted.");
	} else {
		db.query(
			`INSERT INTO vouchers (id, code, name, kind, value, max_discount, min_spend, min_item_price,
			   scope, arrangement_types, products, include_custom, payment_methods, first_order_only,
			   usage_limit, per_customer_limit, starts_on, ends_on, enabled, created_at, updated_at)
			 VALUES ($id, $code, $name, $kind, $value, $maxDiscount, $minSpend, $minItemPrice,
			   $scope, $arrangementTypes, $products, $includeCustom, $paymentMethods, $firstOrderOnly,
			   $usageLimit, $perCustomerLimit, $startsOn, $endsOn, $enabled, $now, $now)`,
		).run(values);
	}
	return getVoucher(voucherId) as AdminVoucher;
}

/**
 * Deletes a voucher no order has used. One that has been used is switched
 * off instead, so its orders still point at it and its code can't be reused.
 */
export function deleteVoucher(id: string) {
	const db = getDb();
	const used = db
		.query("SELECT 1 FROM orders WHERE voucher_id = $id LIMIT 1")
		.get({ id });
	if (used)
		throw new Error(
			"Orders have used this voucher, so it can’t be deleted. Switch it off instead.",
		);
	db.query("DELETE FROM vouchers WHERE id = $id").run({ id });
}

/** Who is ordering: any one of these matching an earlier order is them. */
export interface VoucherIdentity {
	email: string;
	/** Cadets only. */
	serialNumber: string;
	/** Signed-in shoppers. */
	customerId?: string;
}

/**
 * The customer's orders so far, and those that used this voucher; cancelled
 * orders don't count. Matched by email, serial number or account, whichever
 * they have, so a second email doesn't make a cadet a new customer.
 */
export function voucherCustomer(
	voucherId: string,
	who: VoucherIdentity,
	db = getDb(),
): VoucherCustomer {
	const row = db
		.query(
			`SELECT COUNT(*) AS ordersBefore,
			   COALESCE(SUM(voucher_id IS $voucherId), 0) AS usedBefore
			 FROM orders
			 WHERE stage != 'cancelled' AND (
			   ($email != '' AND lower(email) = $email)
			   OR ($serial != '' AND serial_number = $serial)
			   OR ($customerId IS NOT NULL AND customer_id = $customerId)
			 )`,
		)
		.get({
			voucherId,
			email: who.email.trim().toLowerCase(),
			serial: who.serialNumber,
			customerId: who.customerId ?? null,
		}) as VoucherCustomer;
	return row;
}

/** Whether the shopper has said who they are, so their history can be checked. */
const knows = (who: VoucherIdentity) =>
	!!(who.email.trim() || who.serialNumber || who.customerId);

/**
 * Checks a code for an order: whether it exists and works, and how much it
 * takes off. `undefined` customer checks wait until checkout knows who it is.
 */
export function checkVoucherCode(
	code: string,
	order: {
		who: VoucherIdentity;
		lines: Parameters<typeof checkVoucher>[1]["lines"];
		method: PaymentMethod | null;
	},
	today = shopToday(),
): { voucher?: Voucher; check: VoucherCheck } {
	const voucher = code ? findVoucherByCode(code) : undefined;
	if (!voucher)
		return {
			check: {
				ok: false,
				message: "We don’t have a voucher with that code. Check the spelling.",
			},
		};
	return {
		voucher,
		check: checkVoucher(
			voucher,
			{
				used: voucher.used,
				customer: knows(order.who)
					? voucherCustomer(voucher.id, order.who)
					: undefined,
				lines: order.lines,
				method: order.method,
			},
			today,
		),
	};
}

/**
 * Checked again inside the transaction that saves the order, so two
 * checkouts at once can't both take the last use: what's wrong, if anything.
 */
export function voucherStillAvailable(
	db: Database,
	voucherId: string,
	who: VoucherIdentity,
	today = shopToday(),
): string | undefined {
	const voucher = getVoucher(voucherId, db);
	if (!voucher)
		return "That voucher was just removed. Place the order without it.";
	const status = voucherStatus(voucher, voucher.used, today);
	if (status === "used-up")
		return "Sorry, the last use of that voucher was just taken. Remove it to place your order.";
	if (status !== "live")
		return "That voucher can’t be used right now. Remove it to place your order.";
	const customer = voucherCustomer(voucherId, who, db);
	if (voucher.firstOrderOnly && customer.ordersBefore > 0)
		return "That voucher is for first-time customers only. Remove it to place your order.";
	if (
		voucher.perCustomerLimit > 0 &&
		customer.usedBefore >= voucher.perCustomerLimit
	)
		return "You’ve already used that voucher. Remove it to place your order.";
	return undefined;
}

/** The orders that used a voucher, newest first, for its page in the admin. */
export function listVoucherOrders(voucherId: string) {
	return (
		getDb()
			.query(
				`SELECT o.id, o.number, o.event_number AS eventNumber, e.name AS eventName,
				   o.created_at AS createdAt, o.full_name AS customer, o.email, o.stage,
				   o.promo_discount_cents AS discountCents, o.total_cents AS totalCents
				 FROM orders o LEFT JOIN events e ON e.id = o.event_id
				 WHERE o.voucher_id = $voucherId
				 ORDER BY o.created_at DESC`,
			)
			.all({ voucherId }) as {
			id: string;
			number: string;
			eventNumber: number | null;
			eventName: string | null;
			createdAt: string;
			customer: string;
			email: string;
			stage: string;
			discountCents: number;
			totalCents: number;
		}[]
	).map(({ discountCents, totalCents, ...order }) => ({
		...order,
		discount: discountCents / 100,
		total: totalCents / 100,
		cancelled: order.stage === "cancelled",
	}));
}
