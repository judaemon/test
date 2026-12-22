import { lineHasWrapper, lineMadeByFlorist } from "~/lib/arrangements";
import { hasContent, lineKey, orderCards } from "~/lib/bouquet-messages";
import { CIVILIAN } from "~/lib/cadets";
import type { CheckoutDetails } from "~/lib/checkout";
import { CUSTOM_PRODUCT_ID } from "~/lib/custom-bouquet";
import { keepFlorists, withFlorist } from "~/lib/florists";
import {
	ORDER_EDIT_HOURS,
	ORDER_EDIT_LOCKED,
	orderEditState,
} from "~/lib/order-edit";
import {
	diffOrders,
	type OrderActor,
	type OrderLogAction,
	SYSTEM_ACTOR,
} from "~/lib/order-log";
import type { AppliedPromo } from "~/lib/order-promo";
import {
	type CardBrand,
	normalizeReferenceNumber,
	type PaymentMethod,
} from "~/lib/payment";
import type { PricedCart, PricedLine } from "~/lib/pricing";
import { cardSlot, planCardMoves } from "~/lib/print-cards";
import { formatPrice, lineName } from "~/lib/product";
import { discountAfterEdit } from "~/lib/voucher";
import {
	type BoardStage,
	type CancelledBouquet,
	type CustomerOrder,
	canStartMaking,
	isPaymentDue,
	isPaymentSettled,
	type Order,
	type OrderEvent,
	type OrderPayment,
	type OrderStage,
	type PaymentMethodChange,
	type PaymentStatus,
	type WrapperStatus,
} from "~/types/order";
import type { RecipeItem } from "~/types/product";
import { moveCardSlots } from "./card-links-repo";
import { adjustStyleStock } from "./catalog-repo";
import { fromCents, getDb, nowIso, toCents } from "./db";
import { floristNames } from "./florists-repo";
import { adjustFlowerStock } from "./flowers-repo";
import { writeOrderLog } from "./order-log-repo";
import { getPaymentAccount } from "./payments-repo";
import { voucherStillAvailable } from "./vouchers-repo";
import { adjustWrapperStock } from "./wrappers-repo";

interface OrderRow {
	id: string;
	/** The shop-wide count across every event; see `event_number`. */
	number: string;
	/** The number people see: each event's orders run #1, #2, … */
	event_number: number | null;
	event_id: string | null;
	created_at: string;
	stage: OrderStage;
	stage_updated_at: string;
	email: string;
	first_name: string;
	last_name: string;
	full_name: string;
	company: string;
	serial_number: string;
	delivery_date: string;
	class_name: string;
	notes: string;
	dedication_for: string;
	/** The dedication message (the card message on older orders). */
	gift_message: string;
	lines: string;
	subtotal_cents: number;
	delivery_fee_cents: number;
	total_cents: number;
	currency: string;
	payment_method: PaymentMethod;
	payment_status: PaymentStatus;
	reference_number: string | null;
	proof_file: string | null;
	card_brand: CardBrand | null;
	card_last4: string | null;
	payment_reviewed_by: string | null;
	payment_reviewed_at: string | null;
	customer_id: string | null;
	rider_name: string | null;
	rider_phone: string | null;
	delivery_photo: string | null;
	delivered_at: string | null;
	cancel_reason: string | null;
	cancelled_by: string | null;
	cancel_proof: string | null;
	customer_edited_at: string | null;
	cancelled_bouquets: string;
	payment_method_changes: string;
	amount_paid_cents: number | null;
	payment_notice: string | null;
	promo: string | null;
	promo_discount_cents: number;
}

function loadEvents(ids: string[]): Map<string, OrderEvent[]> {
	const events = new Map<string, OrderEvent[]>(ids.map((id) => [id, []]));
	if (ids.length === 0) return events;
	const params = Object.fromEntries(ids.map((id, i) => [`id${i}`, id]));
	const rows = getDb()
		.query(
			`SELECT order_id, stage, at FROM order_events
			 WHERE order_id IN (${ids.map((_, i) => `$id${i}`).join(", ")}) ORDER BY at`,
		)
		.all(params) as Array<{ order_id: string; stage: OrderStage; at: string }>;
	for (const row of rows) {
		events.get(row.order_id)?.push({ stage: row.stage, at: row.at });
	}
	return events;
}

function toOrders(rows: OrderRow[]): Order[] {
	const events = loadEvents(rows.map((row) => row.id));
	return rows.map((row) => toOrder(row, events.get(row.id) ?? []));
}

function toOrder(row: OrderRow, events: OrderEvent[]): Order {
	const lines = JSON.parse(row.lines) as PricedLine[];
	return {
		id: row.id,
		number: String(row.event_number ?? row.number),
		seq: Number(row.number),
		...(row.event_id ? { eventId: row.event_id } : {}),
		createdAt: row.created_at,
		stage: row.stage,
		stageUpdatedAt: row.stage_updated_at,
		details: {
			firstName: row.first_name,
			lastName: row.last_name,
			fullName: row.full_name,
			company: row.company,
			serialNumber: row.serial_number,
			className: row.class_name,
			email: row.email,
			notes: row.notes,
			addDedication: !!(row.dedication_for || row.gift_message),
			dedicationFor: row.dedication_for,
			dedicationMessage: row.gift_message,
			deliveryDate: row.delivery_date,
		},
		lines,
		subtotal: fromCents(row.subtotal_cents),
		deliveryFee: fromCents(row.delivery_fee_cents),
		total: fromCents(row.total_cents),
		...(row.promo
			? {
					promo: {
						...(JSON.parse(row.promo) as Omit<AppliedPromo, "amount">),
						amount: fromCents(row.promo_discount_cents),
					},
				}
			: {}),
		currency: row.currency,
		itemCount: lines.reduce((sum, line) => sum + line.quantity, 0),
		payment: {
			method: row.payment_method,
			status: row.payment_status,
			referenceNumber: row.reference_number ?? undefined,
			proofFile: row.proof_file ?? undefined,
			cardBrand: row.card_brand ?? undefined,
			cardLast4: row.card_last4 ?? undefined,
			reviewedBy: row.payment_reviewed_by ?? undefined,
			reviewedAt: row.payment_reviewed_at ?? undefined,
			...(row.amount_paid_cents === null
				? {}
				: { amountPaid: fromCents(row.amount_paid_cents) }),
			...(row.payment_notice ? { notice: row.payment_notice } : {}),
		},
		customerId: row.customer_id ?? undefined,
		delivery: {
			riderName: row.rider_name ?? undefined,
			riderPhone: row.rider_phone ?? undefined,
			photoFile: row.delivery_photo ?? undefined,
			deliveredAt: row.delivered_at ?? undefined,
		},
		events,
		cancelReason: row.cancel_reason ?? undefined,
		cancelledBy: row.cancelled_by ?? undefined,
		cancelProof: row.cancel_proof ?? undefined,
		customerEditedAt: row.customer_edited_at ?? undefined,
		cancelledBouquets: JSON.parse(row.cancelled_bouquets) as CancelledBouquet[],
		paymentMethodChanges: JSON.parse(
			row.payment_method_changes,
		) as PaymentMethodChange[],
	};
}

/** Strips staff-only details before an order goes to its customer. */
export function toCustomerOrder(order: Order): CustomerOrder {
	const {
		customerId: _customer,
		seq: _seq,
		payment: { proofFile: _proof, reviewedBy: _reviewer, ...payment },
		delivery: { photoFile, ...delivery },
		cancelledBy: _cancelledBy,
		cancelProof: _cancelProof,
		cancelledBouquets,
		paymentMethodChanges: _paymentMethodChanges,
		...rest
	} = order;
	return {
		...rest,
		payKey: orderPayKey(order),
		cancelledBouquets: cancelledBouquets.map(
			({ cancelledBy: _by, proofFile: _file, ...bouquet }) => bouquet,
		),
		payment,
		delivery: { ...delivery, hasPhoto: !!photoFile },
	};
}

function addEvent(id: string, stage: OrderStage, at = nowIso()) {
	getDb()
		.query(
			"INSERT INTO order_events (order_id, stage, at) VALUES ($id, $stage, $at)",
		)
		.run({ id, stage, at });
}

/** A clear, user-facing reason an order action can't happen. */
export class OrderRuleError extends Error {}

/** The order's voucher can't be used after all, e.g. its last use just went. */
export class VoucherRuleError extends OrderRuleError {}

export interface NewOrder {
	id: string;
	details: CheckoutDetails;
	cart: PricedCart;
	payment: Omit<OrderPayment, "reviewedBy" | "reviewedAt">;
	/** The signed-in customer placing the order, if any. */
	customerId?: string;
}

/**
 * What an order keeps of its promo or voucher (the amount is its own column).
 * The payment methods it needs keep the pay page to them; a voucher's rules
 * let edits work its discount out again.
 */
function promoJson(promo: AppliedPromo | undefined) {
	if (!promo) return null;
	const { amount: _amount, ...kept } = promo;
	return JSON.stringify(kept);
}

/**
 * The order's discount once its bouquets are `lines`, written with them:
 * a voucher worked out again by its own rules, or taken off (its use given
 * back) when the order no longer qualifies.
 */
function rediscount(order: Order, lines: readonly PricedLine[]) {
	const { promo } = discountAfterEdit(order.promo, lines);
	return {
		promo: promoJson(promo),
		promoDiscount: promo ? toCents(promo.amount) : 0,
		voucherId: promo?.code ? promo.id : null,
	};
}

/**
 * Inserts the order, checking each bouquet style is still available and
 * taking custom bouquets' flowers and wrappers out of stock, atomically.
 */
export function createOrder(
	order: NewOrder,
	actor: OrderActor = SYSTEM_ACTOR,
): Order {
	const db = getDb();
	const isAvailable = db.query(
		`SELECT 1 FROM bouquet_styles
		 WHERE bouquet_id = $productId AND slug = $variantId AND is_available = 1`,
	);
	db.transaction(() => {
		for (const line of order.cart.lines) {
			// Built bouquets are checked against flower and wrapper stock below.
			if (line.productId === CUSTOM_PRODUCT_ID) continue;
			const available = isAvailable.get({
				productId: line.productId,
				variantId: line.variantId,
			});
			if (!available) {
				throw new OrderRuleError(
					`${lineName(line)} isn’t available right now. Remove it from your bag to continue.`,
				);
			}
		}
		// A voucher's limits, checked where no other checkout can slip in
		// between: the 50th use goes to one order only.
		const voucher = order.cart.promo?.code ? order.cart.promo : undefined;
		if (voucher) {
			const problem = voucherStillAvailable(db, voucher.id, {
				email: order.details.email,
				serialNumber: order.details.serialNumber,
				customerId: order.customerId,
			});
			if (problem) throw new VoucherRuleError(problem);
		}
		const outOfStyle = adjustStyleStock(order.cart.lines, -1);
		if (outOfStyle)
			throw new OrderRuleError(
				`There aren’t enough ${lineName(outOfStyle)} left. Lower the quantity to continue.`,
			);
		const outOfWrapper = adjustWrapperStock(order.cart.lines, -1);
		if (outOfWrapper)
			throw new OrderRuleError(
				`There aren’t enough ${outOfWrapper} wrappers left. Edit your custom bouquet to pick another, or lower the quantity.`,
			);
		const outOfFlower = adjustFlowerStock(order.cart.lines, -1);
		if (outOfFlower)
			throw new OrderRuleError(
				`There aren’t enough ${outOfFlower} left. Edit your custom bouquet to choose fewer, or lower the quantity.`,
			);
		const now = nowIso();
		// Each event's orders are numbered #1, #2, … in the order they were
		// placed, and `number` counts on across every event. Inside the
		// transaction, so two checkouts can never take the same number.
		const eventId =
			(
				db.query("SELECT id FROM events WHERE status = 'current'").get() as {
					id: string;
				} | null
			)?.id ?? null;
		const { nextNumber } = db
			.query(
				"SELECT COALESCE(MAX(CAST(number AS INTEGER)), 0) + 1 AS nextNumber FROM orders",
			)
			.get() as { nextNumber: number };
		const { nextEventNumber } = db
			.query(
				"SELECT COALESCE(MAX(event_number), 0) + 1 AS nextEventNumber FROM orders WHERE event_id IS $eventId",
			)
			.get({ eventId }) as { nextEventNumber: number };
		// The v1 address and delivery columns are NOT NULL, so new orders fill them with ''.
		db.query(
			`INSERT INTO orders (id, number, created_at, stage, stage_updated_at, email, phone, recipient_name,
			   address, city, postal_code, delivery_date, delivery_slot, first_name, last_name, full_name, company, serial_number, class_name, notes,
			   dedication_for, gift_message, lines, subtotal_cents, delivery_fee_cents, total_cents, currency,
			   payment_method, payment_status, reference_number, proof_file, card_brand, card_last4, customer_id,
			   amount_paid_cents, payment_notice, promo, promo_discount_cents, voucher_id, event_id, event_number)
			 VALUES ($id, $number, $now, 'new', $now, $email, '', $fullName, '', '', '', $deliveryDate, '', $firstName, $lastName, $fullName,
			   $company, $serialNumber, $className, $notes, $dedicationFor, $dedicationMessage, $lines, $subtotal,
			   $deliveryFee, $total, $currency, $method, $status, $reference, $proof, $cardBrand, $cardLast4,
			   $customerId, $amountPaid, $paymentNotice, $promo, $promoDiscount,
			   $voucherId, $eventId, $eventNumber)`,
		).run({
			id: order.id,
			number: String(nextNumber),
			eventId,
			eventNumber: nextEventNumber,
			now,
			firstName: order.details.firstName,
			lastName: order.details.lastName,
			fullName: order.details.fullName,
			company: order.details.company,
			serialNumber: order.details.serialNumber,
			className: order.details.className,
			email: order.details.email,
			notes: order.details.notes,
			dedicationFor: order.details.dedicationFor,
			dedicationMessage: order.details.dedicationMessage,
			deliveryDate: order.details.deliveryDate ?? "",
			lines: JSON.stringify(order.cart.lines),
			subtotal: toCents(order.cart.subtotal),
			deliveryFee: toCents(order.cart.deliveryFee),
			total: toCents(order.cart.total),
			currency: order.cart.currency,
			method: order.payment.method,
			status: order.payment.status,
			reference: order.payment.referenceNumber ?? null,
			proof: order.payment.proofFile ?? null,
			cardBrand: order.payment.cardBrand ?? null,
			cardLast4: order.payment.cardLast4 ?? null,
			customerId: order.customerId ?? null,
			amountPaid:
				order.payment.amountPaid === undefined
					? null
					: toCents(order.payment.amountPaid),
			paymentNotice: order.payment.notice ?? null,
			promo: promoJson(order.cart.promo),
			promoDiscount: order.cart.promo ? toCents(order.cart.promo.amount) : 0,
			voucherId: voucher?.id ?? null,
		});
		addEvent(order.id, "new", now);
		writeOrderLog(order.id, actor, "placed", [
			{ field: "stage", to: "new" },
			{ field: "payment_method", to: order.payment.method },
			{ field: "payment_status", to: order.payment.status },
			{
				field: "total",
				to: formatPrice(order.cart.total, order.cart.currency),
			},
		]);
	})();
	return getOrderById(order.id) as Order;
}

/**
 * Runs a change to an order in one transaction and logs, field by field,
 * what it changed and who changed it. A change that changed nothing isn't
 * logged.
 */
function tracked(
	id: string,
	actor: OrderActor,
	action: OrderLogAction,
	change: () => void,
	reason?: string,
): Order {
	const db = getDb();
	db.transaction(() => {
		const before = getOrderById(id);
		change();
		const after = getOrderById(id);
		if (!after) return;
		// Printed QR codes keep showing their own card when bouquets move.
		if (before) followCards(id, before, after);
		const names = floristNames();
		const changes = diffOrders(
			before,
			after,
			(floristId) => names.get(floristId) ?? "Removed florist",
		);
		if (changes.length) writeOrderLog(id, actor, action, changes, reason);
	})();
	return getOrderById(id) as Order;
}

/** Moves card links and print records when an order's cards change places. */
function followCards(id: string, before: Order, after: Order) {
	const placed = (order: Order) =>
		orderCards(order).map((card) => ({
			slot: cardSlot(card),
			to: card.to,
			message: card.message,
		}));
	moveCardSlots(id, planCardMoves(placed(before), placed(after)));
}

export function getOrderById(id: string): Order | undefined {
	const row = getDb()
		.query("SELECT * FROM orders WHERE id = $id")
		.get({ id }) as OrderRow | null;
	return row ? toOrders([row])[0] : undefined;
}

/**
 * The order people know by this number, e.g. from a /pay/12 link. Each event
 * has its own #12, so: the current event's, else the newest one's. With an
 * email, an order of theirs comes first.
 */
export function getOrderByNumber(
	number: string,
	email?: string,
): Order | undefined {
	const row = getDb()
		.query(
			`SELECT * FROM orders
			  WHERE event_number = CAST($number AS INTEGER)
			  ORDER BY ($email != '' AND lower(email) = lower($email)) DESC,
			    event_id IS (SELECT id FROM events WHERE status = 'current') DESC,
			    created_at DESC
			  LIMIT 1`,
		)
		.get({ number, email: email?.trim() ?? "" }) as OrderRow | null;
	return row ? toOrders([row])[0] : undefined;
}

/** "o304": the shop-wide count, for an order its plain number won't find. */
const SEQ_KEY = /^o(\d{1,9})$/;

/** A key in a /pay link: the order's number, "o" + its shop-wide count, or its id. */
export const isPayKey = (value: unknown): value is string =>
	typeof value === "string" &&
	(/^\d{1,9}$/.test(value) ||
		SEQ_KEY.test(value) ||
		/^[0-9a-f-]{36}$/.test(value));

/**
 * The order a /pay link or "Check your order" means. A plain number is the
 * current event's (see `getOrderByNumber`); "o304" and an order id are exact.
 */
export function getOrderByPayKey(
	key: string,
	email?: string,
): Order | undefined {
	const seq = SEQ_KEY.exec(key)?.[1];
	if (seq) {
		const row = getDb()
			.query("SELECT * FROM orders WHERE number = $seq")
			.get({ seq }) as OrderRow | null;
		return row ? toOrders([row])[0] : undefined;
	}
	if (key.includes("-")) return getOrderById(key);
	return getOrderByNumber(key, email);
}

/**
 * What a /pay link for this order carries: its number, short and familiar,
 * when that finds it; else (an older event's order) "o" + its shop-wide count.
 */
export function orderPayKey(order: Order): string {
	return getOrderByNumber(order.number)?.id === order.id
		? order.number
		: `o${order.seq}`;
}

/**
 * The highest shop-wide count so far (`Order.seq`); 0 before the first
 * order. It keeps counting across events, for the order printer.
 */
export function latestOrderNumber(): number {
	const row = getDb()
		.query(
			"SELECT COALESCE(MAX(CAST(number AS INTEGER)), 0) AS latest FROM orders",
		)
		.get() as { latest: number };
	return row.latest;
}

/** Orders counted above `after` (`Order.seq`), oldest first, at most `limit`. */
export function listOrdersAfterNumber(after: number, limit = 20): Order[] {
	const rows = getDb()
		.query(
			`SELECT * FROM orders WHERE CAST(number AS INTEGER) > $after
			 ORDER BY CAST(number AS INTEGER) LIMIT $limit`,
		)
		.all({ after, limit }) as OrderRow[];
	return toOrders(rows);
}

/** Shortest thing the public order search will look up. */
export const ORDER_SEARCH_MIN = 3;

/**
 * Orders for the public "Check your order" page, newest first: a whole email,
 * a whole serial number (with or without "C-"), a whole payment reference
 * number, or a name, where each word typed starts a word of the name. Order
 * numbers aren't searched: they run 1, 2, 3…, so anyone could read through
 * every order.
 */
export function findOrders(query: string): Order[] {
	const text = query.trim().toLowerCase();
	if (text.length < ORDER_SEARCH_MIN) return [];
	const params: Record<string, string> = { email: text };
	const matches = ["lower(email) = $email"];
	const reference = normalizeReferenceNumber(text);
	if (reference.length >= ORDER_SEARCH_MIN) {
		matches.push("upper(reference_number) = upper($reference)");
		params.reference = reference;
	}
	const serial = /^(?:c\s*-?\s*)?(\d+)$/.exec(text)?.[1];
	if (serial) {
		matches.push("serial_number = $serial");
		params.serial = serial;
	}
	const words = text.replace(/,/g, " ").split(/\s+/).filter(Boolean);
	if (!text.includes("@") && !serial) {
		matches.push(
			`(${words
				.map((word, i) => {
					params[`word${i}`] = `% ${word.replace(/[\\%_]/g, "\\$&")}%`;
					return `' ' || lower(full_name) LIKE $word${i} ESCAPE '\\'`;
				})
				.join(" AND ")})`,
		);
	}
	const rows = getDb()
		.query(
			`SELECT * FROM orders WHERE ${matches.join(" OR ")}
			 ORDER BY created_at DESC LIMIT 30`,
		)
		.all(params) as OrderRow[];
	return toOrders(rows);
}

/** Everything a customer has ordered while signed in, newest first. */
/**
 * A cash collector's list: one company's cash orders in one event, oldest
 * first. Civilians have no company, so they never show up.
 */
export function listCompanyCashOrders(
	eventId: string,
	company: string,
): Order[] {
	const rows = getDb()
		.query(
			`SELECT * FROM orders
			  WHERE event_id = $eventId AND company = $company
			    AND class_name != $civilian AND payment_method = 'cash'
			  ORDER BY created_at`,
		)
		.all({ eventId, company, civilian: CIVILIAN }) as OrderRow[];
	return toOrders(rows);
}

export function listCustomerOrders(customerId: string): Order[] {
	const rows = getDb()
		.query(
			"SELECT * FROM orders WHERE customer_id = $customerId ORDER BY created_at DESC LIMIT 200",
		)
		.all({ customerId }) as OrderRow[];
	return toOrders(rows);
}

export interface OrderFilter {
	/**
	 * One event's orders: its id, or null for orders placed when no event
	 * was current. Left out: every order.
	 */
	eventId?: string | null;
	/** Exact shop-local date the order was placed. */
	date?: string;
	/** Placed on or after this shop-local date. */
	fromDate?: string;
	stages?: OrderStage[];
	needsVerification?: boolean;
	onHold?: boolean;
	search?: string;
	limit?: number;
}

/** Shop-local (Asia/Manila, UTC+8 with no DST) date an order was placed. */
const PLACED_DAY = "date(created_at, '+8 hours')";

/** Newest first. */
export function listOrders(filter: OrderFilter = {}): Order[] {
	const where: string[] = [];
	const params: Record<string, string | number | null> = {};
	if (filter.eventId !== undefined) {
		where.push("event_id IS $eventId");
		params.eventId = filter.eventId;
	}
	if (filter.date) {
		where.push(`${PLACED_DAY} = $date`);
		params.date = filter.date;
	}
	if (filter.fromDate) {
		where.push(`${PLACED_DAY} >= $fromDate`);
		params.fromDate = filter.fromDate;
	}
	if (filter.stages?.length) {
		const keys = filter.stages.map((stage, i) => {
			params[`stage${i}`] = stage;
			return `$stage${i}`;
		});
		where.push(`stage IN (${keys.join(", ")})`);
	}
	if (filter.needsVerification) {
		where.push("payment_status = 'pending' AND stage != 'cancelled'");
	}
	if (filter.onHold) {
		where.push("payment_status = 'on_hold' AND stage != 'cancelled'");
	}
	if (filter.search) {
		where.push(
			`(CAST(event_number AS TEXT) LIKE $q OR full_name LIKE $q OR company LIKE $q OR class_name LIKE $q
			  OR dedication_for LIKE $q OR reference_number LIKE $q
			  OR EXISTS (SELECT 1 FROM json_each(lines) AS line, json_each(line.value, '$.messages') AS card
			             WHERE json_extract(card.value, '$.to') LIKE $q)
			  OR EXISTS (SELECT 1 FROM json_each(lines) AS line
			             WHERE json_extract(line.value, '$.title') LIKE $q
			                OR json_extract(line.value, '$.sku') LIKE $q
			                OR json_extract(line.value, '$.colorName') LIKE $q))`,
		);
		params.q = `%${filter.search.replace(/[%_]/g, "")}%`;
	}
	params.limit = filter.limit ?? 500;
	const rows = getDb()
		.query(
			`SELECT * FROM orders ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
			 ORDER BY created_at DESC LIMIT $limit`,
		)
		.all(params) as OrderRow[];
	return toOrders(rows);
}

/**
 * Moves an order through the workflow. Unpaid QR orders stay in "New" until
 * their payment is verified. Cancelling has its own step: `cancelOrder`.
 */
export function setOrderStage(
	id: string,
	stage: BoardStage,
	actor: OrderActor = SYSTEM_ACTOR,
): Order {
	const db = getDb();
	return tracked(id, actor, "stage", () => {
		const order = getOrderById(id);
		if (!order) throw new OrderRuleError("Order not found.");
		if (order.stage === stage) return;
		if (order.stage === "cancelled")
			throw new OrderRuleError("Cancelled orders can’t be moved.");
		if (stage !== "new") {
			if (!canStartMaking(order.payment)) {
				throw new OrderRuleError(
					order.payment.status === "rejected"
						? "This payment was rejected. Sort it out with the customer, then verify it."
						: "Verify the payment first.",
				);
			}
		}
		const now = nowIso();
		db.query(
			`UPDATE orders SET stage = $stage, stage_updated_at = $now,
			   delivered_at = CASE WHEN $stage = 'done' THEN $now ELSE NULL END
			 WHERE id = $id`,
		).run({ id, stage, now });
		addEvent(id, stage, now);
	});
}

/**
 * The shopper edits their own order: details, cards and notes, and which
 * bouquets and how many. The rule is checked here, in the transaction, so a payment sent or a deadline passed
 * while the page was open still stops it. Stock follows the new quantities.
 */
export function updateCustomerOrder(
	id: string,
	update: { details: CheckoutDetails; lines: PricedLine[] },
	actor: OrderActor = SYSTEM_ACTOR,
): Order {
	const db = getDb();
	return tracked(id, actor, "customer_edit", () => {
		const order = getOrderById(id);
		if (!order) throw new OrderRuleError("Order not found.");
		const state = orderEditState(order);
		if (!state.editable)
			throw new OrderRuleError(ORDER_EDIT_LOCKED[state.lock ?? "progress"]);
		const before = (line: PricedLine) =>
			order.lines.find(
				(old) =>
					old.productId === line.productId && old.variantId === line.variantId,
			)?.quantity ?? 0;
		for (const line of update.lines) {
			if (line.productId === CUSTOM_PRODUCT_ID || line.quantity <= before(line))
				continue;
			const available = db
				.query(
					`SELECT 1 FROM bouquet_styles
					 WHERE bouquet_id = $productId AND slug = $variantId AND is_available = 1`,
				)
				.get({ productId: line.productId, variantId: line.variantId });
			if (!available)
				throw new OrderRuleError(
					`${lineName(line)} isn’t available right now. Choose another bouquet.`,
				);
		}
		// Failing partway rolls all of this back.
		adjustStyleStock(order.lines, 1);
		adjustWrapperStock(order.lines, 1);
		adjustFlowerStock(order.lines, 1);
		const short = adjustStyleStock(update.lines, -1);
		if (short)
			throw new OrderRuleError(
				`There aren’t enough ${lineName(short)} left. Lower the quantity to continue.`,
			);
		const wrapper = adjustWrapperStock(update.lines, -1);
		if (wrapper)
			throw new OrderRuleError(
				`There aren’t enough ${wrapper} wrappers left. Lower the quantity to continue.`,
			);
		const flower = adjustFlowerStock(update.lines, -1);
		if (flower)
			throw new OrderRuleError(
				`There aren’t enough ${flower} left. Lower the quantity to continue.`,
			);

		const subtotal = update.lines.reduce(
			(sum, line) => sum + toCents(line.lineTotal),
			0,
		);
		// Bouquets still on the order keep their florists.
		const lines = update.lines.map((line) => {
			const { florists: _, ...rest } = line;
			const kept = keepFlorists(
				order.lines.find((old) => lineKey(old) === lineKey(line))?.florists,
				line.quantity,
			);
			return kept ? { ...rest, florists: kept } : rest;
		});
		db.query(
			`UPDATE orders SET email = $email, recipient_name = $fullName, first_name = $firstName,
			   last_name = $lastName, full_name = $fullName, company = $company,
			   serial_number = $serialNumber, class_name = $className, lines = $lines,
			   subtotal_cents = $subtotal, promo = $promo, promo_discount_cents = $promoDiscount,
			   voucher_id = $voucherId,
			   total_cents = $subtotal - $promoDiscount + delivery_fee_cents,
			   customer_edited_at = $now
			 WHERE id = $id`,
		).run({
			id,
			...rediscount(order, lines),
			email: update.details.email,
			firstName: update.details.firstName,
			lastName: update.details.lastName,
			fullName: update.details.fullName,
			company: update.details.company,
			serialNumber: update.details.serialNumber,
			className: update.details.className,
			lines: JSON.stringify(lines),
			subtotal,
			now: nowIso(),
		});
	});
}

/**
 * Staff cancel one bouquet: it goes back in stock and off the total, its card
 * and note go with it, and the rest of the order carries on. Only while the
 * shopper could still edit the order: within the time limit and before payment.
 */
export function cancelBouquet(
	id: string,
	cancellation: {
		lineKey: string;
		unit: number;
		reason: string;
		cancelledBy: string;
		proofFile?: string;
	},
	actor: OrderActor = SYSTEM_ACTOR,
): Order {
	const db = getDb();
	return tracked(
		id,
		actor,
		"bouquet_cancelled",
		() => {
			const order = getOrderById(id);
			if (!order) throw new OrderRuleError("Order not found.");
			const state = orderEditState(order);
			if (!state.editable)
				throw new OrderRuleError(
					`A single bouquet can only be cancelled within ${ORDER_EDIT_HOURS} hours and before payment is sent. You can still cancel the whole order.`,
				);
			const line = order.lines.find(
				(candidate) => lineKey(candidate) === cancellation.lineKey,
			);
			if (
				!line ||
				!Number.isInteger(cancellation.unit) ||
				cancellation.unit < 0 ||
				cancellation.unit >= line.quantity
			)
				throw new OrderRuleError("That bouquet isn’t on this order anymore.");
			if (order.itemCount <= 1)
				throw new OrderRuleError(
					"This is the order’s only bouquet. Cancel the whole order instead.",
				);
			const one = [{ ...line, quantity: 1 }];
			adjustStyleStock(one, 1);
			adjustWrapperStock(one, 1);
			adjustFlowerStock(one, 1);

			const lines = order.lines.flatMap((candidate) => {
				if (candidate !== line) return [candidate];
				if (candidate.quantity === 1) return [];
				const { messages, florists, ...rest } = candidate;
				const kept = messages?.filter((_, unit) => unit !== cancellation.unit);
				const keptFlorists = keepFlorists(
					florists?.filter((_, unit) => unit !== cancellation.unit),
					candidate.quantity - 1,
				);
				return [
					{
						...rest,
						...(keptFlorists ? { florists: keptFlorists } : {}),
						quantity: candidate.quantity - 1,
						lineTotal: fromCents(
							toCents(candidate.unitPrice) * (candidate.quantity - 1),
						),
						...(kept?.some(hasContent) ? { messages: kept } : {}),
					},
				];
			});
			const subtotal = lines.reduce(
				(sum, candidate) => sum + toCents(candidate.lineTotal),
				0,
			);
			const cancelled: CancelledBouquet = {
				name: lineName(line),
				...(line.image ? { image: line.image } : {}),
				price: line.unitPrice,
				reason: cancellation.reason,
				at: nowIso(),
				cancelledBy: cancellation.cancelledBy,
				...(cancellation.proofFile
					? { proofFile: cancellation.proofFile }
					: {}),
			};
			db.query(
				`UPDATE orders SET lines = $lines, subtotal_cents = $subtotal,
			   promo = $promo, promo_discount_cents = $promoDiscount, voucher_id = $voucherId,
			   total_cents = $subtotal - $promoDiscount + delivery_fee_cents,
			   cancelled_bouquets = $cancelled
			 WHERE id = $id`,
			).run({
				id,
				...rediscount(order, lines),
				lines: JSON.stringify(lines),
				subtotal,
				cancelled: JSON.stringify([...order.cancelledBouquets, cancelled]),
			});
		},
		cancellation.reason,
	);
}

/**
 * Staff cancel an order, saying why (and optionally attaching a photo). Its
 * bouquets go back in stock. Finished orders can't be cancelled.
 */
export function cancelOrder(
	id: string,
	cancellation: { reason: string; cancelledBy: string; proofFile?: string },
	actor: OrderActor = SYSTEM_ACTOR,
): Order {
	const db = getDb();
	return tracked(
		id,
		actor,
		"cancelled",
		() => {
			const order = getOrderById(id);
			if (!order) throw new OrderRuleError("Order not found.");
			if (order.stage === "cancelled")
				throw new OrderRuleError("This order was already cancelled.");
			if (order.stage === "done")
				throw new OrderRuleError("Done orders can’t be cancelled.");
			adjustStyleStock(order.lines, 1);
			adjustWrapperStock(order.lines, 1);
			adjustFlowerStock(order.lines, 1);

			const now = nowIso();
			db.query(
				`UPDATE orders SET stage = 'cancelled', stage_updated_at = $now,
			   delivered_at = NULL, cancel_reason = $reason,
			   cancelled_by = $cancelledBy, cancel_proof = $proofFile
			 WHERE id = $id`,
			).run({
				id,
				now,
				reason: cancellation.reason,
				cancelledBy: cancellation.cancelledBy,
				proofFile: cancellation.proofFile ?? null,
			});
			addEvent(id, "cancelled", now);
		},
		cancellation.reason,
	);
}

/**
 * The shopper sends the payment for an order that's on hold or wasn't matched,
 * which puts it back in front of staff. Signing in links a guest order.
 */
export function submitPayment(
	id: string,
	payment: {
		method: PaymentMethod;
		referenceNumber: string;
		proofFile?: string;
		customerId?: string;
	},
	actor: OrderActor = SYSTEM_ACTOR,
): Order {
	return tracked(id, actor, "payment_sent", () => {
		const order = getOrderById(id);
		if (!order) throw new OrderRuleError("Order not found.");
		if (order.stage !== "new" || !isPaymentDue(order.payment.status))
			throw new OrderRuleError("This order doesn’t need a payment right now.");
		getDb()
			.query(
				`UPDATE orders SET payment_method = $method, payment_status = 'pending',
				   reference_number = $reference, proof_file = $proof,
				   payment_reviewed_by = NULL, payment_reviewed_at = NULL, payment_notice = NULL,
				   customer_id = COALESCE(customer_id, $customerId)
				 WHERE id = $id`,
			)
			.run({
				id,
				method: payment.method,
				reference: payment.referenceNumber,
				proof: payment.proofFile ?? null,
				customerId: payment.customerId ?? null,
			});
	});
}

/**
 * The payment status once staff record a reference number: one that was still
 * owed (on hold, or rejected) now waits for staff to check it, like a payment
 * the customer sends. Anything else stays as staff left it.
 */
export function statusWithReference(
	status: PaymentStatus,
	referenceNumber: string | undefined,
): PaymentStatus {
	return referenceNumber && isPaymentDue(status) ? "pending" : status;
}

/**
 * Staff add, fix or remove an order's reference number, e.g. one the customer
 * sent over chat. It works at any stage, so a balance paid later can be noted.
 */
export function setReferenceNumber(
	id: string,
	referenceNumber: string | undefined,
	actor: OrderActor = SYSTEM_ACTOR,
): Order {
	return tracked(id, actor, "payment_reference", () => {
		const order = getOrderById(id);
		if (!order) throw new OrderRuleError("Order not found.");
		if (order.stage === "cancelled")
			throw new OrderRuleError("Cancelled orders can’t be changed.");
		if (order.payment.method === "card")
			throw new OrderRuleError("Card payments don’t have a reference number.");
		getDb()
			.query(
				`UPDATE orders SET reference_number = $reference, payment_status = $status
				 WHERE id = $id`,
			)
			.run({
				id,
				reference: referenceNumber || null,
				status: statusWithReference(order.payment.status, referenceNumber),
			});
	});
}

/**
 * Staff switch how an order is paid, saying why and attaching a photo as
 * proof (e.g. the bank receipt when the shopper picked GCash). The payment's status and anything the shopper sent stay as they
 * were, so staff still verify it as usual. Card payments are only taken at
 * checkout, so card is neither switched from nor to.
 */
export function changePaymentMethod(
	id: string,
	change: {
		method: PaymentMethod;
		reason: string;
		changedBy: string;
		proofFile: string;
	},
	actor: OrderActor = SYSTEM_ACTOR,
): Order {
	const db = getDb();
	return tracked(
		id,
		actor,
		"payment_method",
		() => {
			const order = getOrderById(id);
			if (!order) throw new OrderRuleError("Order not found.");
			if (order.stage === "cancelled")
				throw new OrderRuleError("This order was cancelled.");
			if (order.payment.method === "card")
				throw new OrderRuleError(
					"Card payments were taken at checkout and can’t be switched.",
				);
			if (change.method === "card")
				throw new OrderRuleError("Card payments can only be made at checkout.");
			if (change.method === order.payment.method)
				throw new OrderRuleError("The order is already paid this way.");
			const entry: PaymentMethodChange = {
				from: order.payment.method,
				to: change.method,
				reason: change.reason,
				changedBy: change.changedBy,
				at: nowIso(),
				proofFile: change.proofFile,
			};
			db.query(
				`UPDATE orders SET payment_method = $method, payment_method_changes = $changes,
				   payment_notice = $notice
				 WHERE id = $id`,
			).run({
				id,
				method: change.method,
				// The new method's warning, as it reads now.
				notice: getPaymentAccount(change.method)?.notice || null,
				changes: JSON.stringify([...order.paymentMethodChanges, entry]),
			});
		},
		change.reason,
	);
}

/** Staff set a payment's status; going back to unreviewed clears the reviewer. */
export function reviewPayment(
	id: string,
	status: PaymentStatus,
	reviewer: string,
	actor: OrderActor = SYSTEM_ACTOR,
): Order {
	return tracked(id, actor, "payment_review", () => {
		const order = getOrderById(id);
		if (!order) throw new OrderRuleError("Order not found.");
		if (order.payment.method === "card")
			throw new OrderRuleError("Card payments don’t need review.");
		if (order.stage === "cancelled")
			throw new OrderRuleError("This order was cancelled.");
		if (!isPaymentSettled(status) && order.stage !== "new")
			throw new OrderRuleError(
				"This order is already being made. Move it back to New first.",
			);
		const reviewed = status !== "pending" && status !== "on_hold";
		getDb()
			.query(
				`UPDATE orders SET payment_status = $status, payment_reviewed_by = $reviewer,
				 payment_reviewed_at = $now WHERE id = $id`,
			)
			.run({
				id,
				status,
				reviewer: reviewed ? reviewer : null,
				now: reviewed ? nowIso() : null,
			});
	});
}

/** Records how far the wrapper of one of the order's bouquets has got. */
/**
 * Replaces the details, bouquet line, total and payment of an order staff
 * added from a chat. A changed wrapper goes back to stock and the new one is
 * taken, unless the order holds no stock (test or cancelled).
 */
export function updateChatOrder(
	id: string,
	update: {
		details: CheckoutDetails;
		line: PricedLine;
		payment: Pick<
			OrderPayment,
			"method" | "status" | "amountPaid" | "referenceNumber"
		>;
	},
	actor: OrderActor = SYSTEM_ACTOR,
): Order {
	const db = getDb();
	return tracked(id, actor, "staff_edit", () => {
		const order = getOrderById(id);
		if (!order) throw new OrderRuleError("Order not found.");
		if (order.stage === "cancelled")
			throw new OrderRuleError("Cancelled orders can’t be changed.");
		const { florists: _, ...line } = update.line;
		// The bouquet keeps its florist through an edit.
		const kept = keepFlorists(order.lines[0]?.florists, line.quantity);
		const lines = [kept ? { ...line, florists: kept } : line];
		adjustWrapperStock(order.lines, 1);
		const short = adjustWrapperStock(lines, -1);
		if (short)
			throw new OrderRuleError(
				`${short} wrappers are out of stock. Pick another, or add stock in Wrappers.`,
			);

		const total = toCents(update.line.lineTotal);
		db.query(
			`UPDATE orders SET email = $email, recipient_name = $fullName, first_name = $firstName,
			   last_name = $lastName, full_name = $fullName, company = $company,
			   serial_number = $serialNumber, class_name = $className, notes = $notes,
			   dedication_for = $dedicationFor, gift_message = $dedicationMessage, lines = $lines,
			   subtotal_cents = $total, total_cents = $total, payment_method = $method,
			   payment_status = $status, amount_paid_cents = $amountPaid,
			   reference_number = $reference
			 WHERE id = $id`,
		).run({
			id,
			email: update.details.email,
			firstName: update.details.firstName,
			lastName: update.details.lastName,
			fullName: update.details.fullName,
			company: update.details.company,
			serialNumber: update.details.serialNumber,
			className: update.details.className,
			notes: update.details.notes,
			dedicationFor: update.details.dedicationFor,
			dedicationMessage: update.details.dedicationMessage,
			lines: JSON.stringify(lines),
			total,
			method: update.payment.method,
			status: update.payment.status,
			reference: update.payment.referenceNumber || null,
			amountPaid:
				update.payment.amountPaid === undefined
					? null
					: toCents(update.payment.amountPaid),
		});
	});
}

/**
 * Staff change a shop order's customer details, notes and cards. The bouquets,
 * prices and payment stay as they are, so stock and totals don't move.
 */
export function updateShopOrderDetails(
	id: string,
	update: { details: CheckoutDetails; lines: PricedLine[] },
	actor: OrderActor = SYSTEM_ACTOR,
): Order {
	return tracked(id, actor, "staff_edit", () => {
		const order = getOrderById(id);
		if (!order) throw new OrderRuleError("Order not found.");
		if (order.stage === "cancelled")
			throw new OrderRuleError("Cancelled orders can’t be changed.");
		const same = (a: PricedLine[], b: PricedLine[]) =>
			a.length === b.length &&
			a.every(
				(line, index) =>
					lineKey(line) === lineKey(b[index] as PricedLine) &&
					line.quantity === b[index]?.quantity,
			);
		if (!same(order.lines, update.lines))
			throw new OrderRuleError(
				"This order’s bouquets changed while you were editing. Reload and try again.",
			);
		getDb()
			.query(
				`UPDATE orders SET email = $email, recipient_name = $fullName, first_name = $firstName,
				   last_name = $lastName, full_name = $fullName, company = $company,
				   serial_number = $serialNumber, class_name = $className, notes = $notes,
				   dedication_for = $dedicationFor, gift_message = $dedicationMessage, lines = $lines
				 WHERE id = $id`,
			)
			.run({
				id,
				email: update.details.email,
				firstName: update.details.firstName,
				lastName: update.details.lastName,
				fullName: update.details.fullName,
				company: update.details.company,
				serialNumber: update.details.serialNumber,
				className: update.details.className,
				notes: update.details.notes,
				dedicationFor: update.details.dedicationFor,
				dedicationMessage: update.details.dedicationMessage,
				// Florists are given from the orders list; keep whatever's there now.
				lines: JSON.stringify(
					update.lines.map((line, index) => {
						const { florists: _, ...rest } = line;
						const current = order.lines[index]?.florists;
						return current ? { ...rest, florists: current } : rest;
					}),
				),
			});
	});
}

/** A recipe as text that ignores how it was stored, to compare two. */
const recipeKey = (recipe: RecipeItem[]) =>
	JSON.stringify(
		recipe.map((item) => [
			item.flower,
			item.color ?? "",
			item.count ?? 0,
			!!item.filler,
		]),
	);

/** What an arrangement's style has now, for bringing orders up to date. */
export interface StyleNow {
	recipe: RecipeItem[];
	/** Its wrapper names, "" for none. */
	wrapperColor: string;
}

/**
 * Gives the bouquets on open orders (new or being made) the flowers their
 * arrangement's style has now, and its wrapper where they were ordered with
 * none (a wrapper they already have is kept: a changed wrapper is for new
 * orders). From `styles` by `lineKey`. Done and cancelled orders keep what
 * they were made with; custom bouquets keep their own. Each order changed is
 * logged. Returns how many orders and bouquets changed.
 */
export function syncOrderRecipes(
	styles: ReadonlyMap<string, StyleNow>,
	actor: OrderActor = SYSTEM_ACTOR,
) {
	let orders = 0;
	let bouquets = 0;
	getDb().transaction(() => {
		for (const order of listOrders({
			stages: ["new", "making"],
			limit: 1_000_000,
		})) {
			let changedHere = 0;
			const lines = order.lines.map((line) => {
				const style = styles.get(lineKey(line));
				// Ready-made items, as ordered, have no flowers to follow.
				if (!style || !lineMadeByFlorist(line)) return line;
				const newRecipe =
					style.recipe.length > 0 &&
					recipeKey(style.recipe) !== recipeKey(line.recipe ?? []);
				const newWrapper =
					!line.wrapperColor && !!style.wrapperColor && lineHasWrapper(line);
				if (!newRecipe && !newWrapper) return line;
				changedHere += line.quantity;
				return {
					...line,
					...(newRecipe ? { recipe: style.recipe } : {}),
					...(newWrapper ? { wrapperColor: style.wrapperColor } : {}),
				};
			});
			if (!changedHere) continue;
			orders += 1;
			bouquets += changedHere;
			tracked(order.id, actor, "recipe_sync", () => {
				getDb()
					.query("UPDATE orders SET lines = $lines WHERE id = $id")
					.run({ id: order.id, lines: JSON.stringify(lines) });
			});
		}
	})();
	return { orders, bouquets };
}

/** One bouquet of an order: its line (by `lineKey`) and which of its kind. */
export interface BouquetRef {
	orderId: string;
	lineKey: string;
	unit: number;
}

/**
 * Gives bouquets to a florist ("" takes them off whoever has them). Each
 * order's change is logged on its own. Cancelled orders, and bouquets no
 * longer on their order, are skipped and counted.
 */
export function assignFlorist(
	bouquets: readonly BouquetRef[],
	floristId: string,
	actor: OrderActor = SYSTEM_ACTOR,
) {
	const byOrder = new Map<string, BouquetRef[]>();
	for (const ref of bouquets)
		byOrder.set(ref.orderId, [...(byOrder.get(ref.orderId) ?? []), ref]);
	let changed = 0;
	let skipped = 0;
	getDb().transaction(() => {
		for (const [orderId, refs] of byOrder) {
			const order = getOrderById(orderId);
			if (!order || order.stage === "cancelled") {
				skipped += refs.length;
				continue;
			}
			let lines = order.lines;
			let changedHere = 0;
			for (const ref of refs) {
				const index = lines.findIndex((line) => lineKey(line) === ref.lineKey);
				const line = lines[index];
				// Ready-made items are picked from stock: no florist makes them.
				if (
					!line ||
					ref.unit < 0 ||
					ref.unit >= line.quantity ||
					(!!floristId && !lineMadeByFlorist(line))
				) {
					skipped += 1;
					continue;
				}
				if ((line.florists?.[ref.unit] ?? "") === floristId) continue;
				const { florists: _, ...rest } = line;
				const next = withFlorist(line, ref.unit, floristId);
				lines = lines.map((candidate, i) =>
					i === index ? (next ? { ...rest, florists: next } : rest) : candidate,
				);
				changedHere += 1;
			}
			if (!changedHere) continue;
			changed += changedHere;
			tracked(orderId, actor, "florist", () => {
				getDb()
					.query("UPDATE orders SET lines = $lines WHERE id = $id")
					.run({ id: orderId, lines: JSON.stringify(lines) });
			});
		}
	})();
	return { changed, skipped };
}

export function setWrapperStatus(
	id: string,
	lineIndex: number,
	status: WrapperStatus,
	actor: OrderActor = SYSTEM_ACTOR,
): Order {
	const db = getDb();
	return tracked(id, actor, "wrapper", () => {
		const order = getOrderById(id);
		if (!order) throw new OrderRuleError("Order not found.");
		if (order.stage === "cancelled")
			throw new OrderRuleError("This order was cancelled.");
		if (!order.lines[lineIndex])
			throw new OrderRuleError("That bouquet isn’t on this order.");
		const lines = order.lines.map((line, index) =>
			index === lineIndex ? { ...line, wrapperStatus: status } : line,
		);
		db.query("UPDATE orders SET lines = $lines WHERE id = $id").run({
			id,
			lines: JSON.stringify(lines),
		});
	});
}

/** Moves an order to another delivery day, or "" for none. */
export function setDeliveryDate(
	id: string,
	date: string,
	actor: OrderActor = SYSTEM_ACTOR,
): Order {
	return tracked(id, actor, "delivery_date", () => {
		const order = getOrderById(id);
		if (!order) throw new OrderRuleError("Order not found.");
		if (order.stage === "cancelled")
			throw new OrderRuleError("This order was cancelled.");
		getDb()
			.query("UPDATE orders SET delivery_date = $date WHERE id = $id")
			.run({ id, date });
	});
}

export function setRider(
	id: string,
	rider: { name: string; phone: string },
	actor: OrderActor = SYSTEM_ACTOR,
): Order {
	return tracked(id, actor, "rider", () => {
		const result = getDb()
			.query(
				"UPDATE orders SET rider_name = $name, rider_phone = $phone WHERE id = $id",
			)
			.run({ id, name: rider.name || null, phone: rider.phone || null });
		if (result.changes === 0) throw new OrderRuleError("Order not found.");
	});
}

/** Records the proof-of-delivery photo; returns the file it replaced, if any. */
export function setDeliveryPhoto(
	id: string,
	fileName: string,
	actor: OrderActor = SYSTEM_ACTOR,
) {
	const order = getOrderById(id);
	if (!order) throw new OrderRuleError("Order not found.");
	if (order.stage !== "done")
		throw new OrderRuleError("Add the delivery photo once the order is done.");
	const updated = tracked(id, actor, "delivery_photo", () => {
		getDb()
			.query("UPDATE orders SET delivery_photo = $file WHERE id = $id")
			.run({ id, file: fileName });
	});
	return { order: updated, replaced: order.delivery.photoFile };
}
