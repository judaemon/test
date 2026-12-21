import { createServerFn } from "@tanstack/solid-start";

import { CIVILIAN } from "~/lib/cadets";
import type { CollectOrder, CollectorPage } from "~/lib/collectors";
import { isPaymentSettled, type Order } from "~/types/order";
import { getStaffUser } from "./admin-auth";
import { collectorActor, getSignedInCollector } from "./collector-auth";
import type { Collector } from "./collectors-repo";
import { getSessionUser } from "./customer-auth";
import { getEvent } from "./events-repo";
import {
	getOrderById,
	listCompanyCashOrders,
	OrderRuleError,
	reviewPayment,
} from "./orders-repo";
import { asRecord, text } from "./validate";

const toCollectOrder = (order: Order): CollectOrder => {
	const received = isPaymentSettled(order.payment.status);
	return {
		id: order.id,
		number: order.number,
		name: order.details.fullName,
		className: order.details.className,
		serialNumber: order.details.serialNumber,
		total: order.total,
		currency: order.currency,
		received,
		receivedBy: received ? order.payment.reviewedBy : undefined,
		receivedAt: received ? order.payment.reviewedAt : undefined,
		cancelled: order.stage === "cancelled",
		locked: order.stage !== "new",
		createdAt: order.createdAt,
	};
};

function pageFor(collector: Collector): CollectorPage {
	const event = getEvent(collector.eventId);
	const orders = event
		? listCompanyCashOrders(event.id, collector.company)
				// A cancelled order matters only if its cash came in: it's owed back.
				.filter(
					(order) =>
						order.stage !== "cancelled" ||
						isPaymentSettled(order.payment.status),
				)
				.map(toCollectOrder)
		: [];
	return {
		collector: {
			name: collector.name,
			accountName: collector.accountName,
			company: collector.company,
		},
		event: event ? { id: event.id, name: event.name } : null,
		orders,
	};
}

/** The collector's own list; null when nobody (or not a collector) is signed in. */
export const getCollectPageFn = createServerFn({ method: "GET" }).handler(
	async (): Promise<CollectorPage | null> => {
		const collector = await getSignedInCollector();
		return collector ? pageFor(collector) : null;
	},
);

export type MarkCashResult =
	| { ok: true; page: CollectorPage }
	| { ok: false; message: string; page: CollectorPage | null };

/**
 * Marks one order's cash received, or takes that back. The order must still
 * be theirs right now (their event, their company, paid in cash), and still
 * in the state they saw: someone else may have marked it in the meantime.
 */
export const markCashFn = createServerFn({ method: "POST" })
	.validator((input: unknown) => {
		const source = asRecord(input);
		return {
			orderId: text(source, "orderId", { max: 64 }),
			received: source.received === true,
		};
	})
	.handler(async ({ data }): Promise<MarkCashResult> => {
		const collector = await getSignedInCollector();
		if (!collector)
			return {
				ok: false,
				message: "You’ve been signed out. Sign in again.",
				page: null,
			};
		const fail = (message: string): MarkCashResult => ({
			ok: false,
			message,
			page: pageFor(collector),
		});
		const order = getOrderById(data.orderId);
		if (
			!order ||
			order.eventId !== collector.eventId ||
			order.details.company !== collector.company ||
			order.details.className === CIVILIAN
		)
			return fail(
				"That order isn’t on your list anymore. Your list has been refreshed.",
			);
		if (order.payment.method !== "cash")
			return fail(
				`Order #${order.number} is no longer paid in cash, so there’s nothing to collect. Your list has been refreshed.`,
			);
		if (order.stage === "cancelled")
			return fail(
				`Order #${order.number} was cancelled, so it can’t be changed. Give back any cash you took for it.`,
			);
		const received = isPaymentSettled(order.payment.status);
		if (received === data.received)
			return fail(
				received
					? `Order #${order.number} is already marked received${order.payment.reviewedBy ? ` by ${order.payment.reviewedBy}` : ""}.`
					: `Order #${order.number} is already marked not paid.`,
			);
		if (!data.received && order.stage !== "new")
			return fail(
				`The shop has started on order #${order.number}, so ask the admin if the cash needs to be undone.`,
			);
		try {
			reviewPayment(
				order.id,
				data.received ? "verified" : "on_hold",
				collector.name,
				collectorActor(collector),
			);
		} catch (error) {
			if (error instanceof OrderRuleError) return fail(error.message);
			throw error;
		}
		return { ok: true, page: pageFor(collector) };
	});

/**
 * For the collector sign-in page: who else is signed in on this browser, if
 * anyone (staff opening it from the admin, say). Signing in as a collector
 * replaces that session.
 */
export const getCollectSignInStateFn = createServerFn({
	method: "GET",
}).handler(async () => {
	if (await getSignedInCollector()) return { collector: true, other: null };
	const staff = await getStaffUser();
	if (staff)
		return { collector: false, other: { name: staff.name, staff: true } };
	const shopper = await getSessionUser();
	return {
		collector: false,
		other: shopper ? { name: shopper.name, staff: false } : null,
	};
});
