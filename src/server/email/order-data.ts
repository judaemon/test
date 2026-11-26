import { PAYMENT_METHOD_LABELS } from "~/lib/payment";
import type { Order } from "~/types/order";

import type { OrderEmailData } from "../../../emails/_shared/order";

/**
 * What an order email shows, from an order. `payKey` is `orderPayKey(order)`,
 * passed in so this stays free of the database.
 */
export function orderEmailData(
	order: Order,
	payKey: string,
	siteUrl: string,
): OrderEmailData {
	const base = siteUrl.replace(/\/+$/, "");
	return {
		number: order.number,
		firstName:
			order.details.firstName ||
			order.details.fullName.split(" ")[0] ||
			"there",
		lines: order.lines.map((line) => ({
			title: line.title,
			detail: [
				line.sizeName,
				line.colorName,
				line.wrapperColor && `${line.wrapperColor} wrapper`,
			]
				.filter(Boolean)
				.join(" · "),
			quantity: line.quantity,
			lineTotal: line.lineTotal,
			preorder: line.preorder,
		})),
		subtotal: order.subtotal,
		deliveryFee: order.deliveryFee,
		promo: order.promo
			? { label: order.promo.name, amount: order.promo.amount }
			: undefined,
		total: order.total,
		currency: order.currency,
		paymentMethod: PAYMENT_METHOD_LABELS[order.payment.method],
		deliveryDate: order.details.deliveryDate,
		orderUrl: `${base}/order/${order.id}`,
		payUrl: `${base}/pay/${payKey}`,
		siteUrl: base,
	};
}
