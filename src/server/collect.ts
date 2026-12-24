import { createServerFn } from "@tanstack/solid-start";

import { CIVILIAN, COMPANIES } from "~/lib/cadets";
import type { CollectOrder, CollectorPage } from "~/lib/collectors";
import type { OrderActor } from "~/lib/order-log";
import { can } from "~/lib/permissions";
import { isPaymentSettled, type Order } from "~/types/order";
import { getStaffUser, type StaffUser } from "./admin-auth";
import { collectorActor, getSignedInCollector } from "./collector-auth";
import type { Collector } from "./collectors-repo";
import { getSessionUser } from "./customer-auth";
import { currentEvent, getEvent } from "./events-repo";
import { staffActor } from "./order-actor";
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

/** Staff can use the collector page if they can check payments. */
const staffCanCollect = (staff: StaffUser | null) =>
	Boolean(staff && can(staff, "orders.payments"));

/** Who is collecting on this request, and as whom changes are logged. */
interface Collecting {
	collector: Collector;
	actor: OrderActor;
	/** Staff only: the companies they may switch between. */
	staffCompanies?: string[];
}

/**
 * A collector account, or staff signed in to the admin who can check
 * payments: those get the current event and one of their companies
 * (`company` when it's one of theirs), with no second sign-in.
 */
async function whoCollects(company?: string): Promise<Collecting | null> {
	const collector = await getSignedInCollector();
	if (collector) return { collector, actor: collectorActor(collector) };
	const staff = await getStaffUser();
	if (!staff || !staffCanCollect(staff)) return null;
	const allowed = staff.orderCompanies ?? COMPANIES.map((each) => each.name);
	if (!allowed.length) return null;
	const chosen = company && allowed.includes(company) ? company : allowed[0];
	return {
		collector: {
			userId: staff.id,
			accountName: staff.email,
			name: staff.name,
			company: chosen,
			eventId: currentEvent()?.id ?? "",
			createdAt: "",
			updatedAt: "",
		},
		actor: { ...staffActor(staff), source: "/collect" },
		staffCompanies: allowed,
	};
}

const companyInput = (input: unknown) => {
	const company = asRecord(input ?? {}).company;
	return typeof company === "string" ? company.slice(0, 40) : undefined;
};

function pageOf(who: Collecting): CollectorPage {
	const page = pageFor(who.collector);
	return who.staffCompanies
		? {
				...page,
				staff: {
					companies: who.staffCompanies.length > 1 ? who.staffCompanies : [],
				},
			}
		: page;
}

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

/** The collector's own list; null when nobody who can collect is signed in. */
export const getCollectPageFn = createServerFn({ method: "GET" })
	.validator((input: unknown) => ({ company: companyInput(input) }))
	.handler(async ({ data }): Promise<CollectorPage | null> => {
		const who = await whoCollects(data.company);
		return who ? pageOf(who) : null;
	});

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
			company: companyInput(source),
		};
	})
	.handler(async ({ data }): Promise<MarkCashResult> => {
		const who = await whoCollects(data.company);
		if (!who)
			return {
				ok: false,
				message: "You’ve been signed out. Sign in again.",
				page: null,
			};
		const { collector } = who;
		const fail = (message: string): MarkCashResult => ({
			ok: false,
			message,
			page: pageOf(who),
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
				who.actor,
			);
		} catch (error) {
			if (error instanceof OrderRuleError) return fail(error.message);
			throw error;
		}
		return { ok: true, page: pageOf(who) };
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
	// Staff who can check payments use the page as they are.
	if (staffCanCollect(staff)) return { collector: true, other: null };
	if (staff)
		return { collector: false, other: { name: staff.name, staff: true } };
	const shopper = await getSessionUser();
	return {
		collector: false,
		other: shopper ? { name: shopper.name, staff: false } : null,
	};
});
