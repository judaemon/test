/** @jsxImportSource react */
import {
	CallToAction,
	Divider,
	Layout,
	LinkFallback,
	Notice,
	P,
	Title,
} from "./_shared/layout";
import {
	type OrderEmailData,
	OrderSummary,
	SAMPLE_ORDER,
} from "./_shared/order";

/**
 * Sent when an order is placed. What it asks for next depends on the payment:
 * `due` they still have to send it, `checking` staff are matching it, `paid`
 * nothing (card payments).
 */
export interface OrderReceivedProps {
	order: OrderEmailData;
	payment: "due" | "checking" | "paid";
	/** The payment method's warning from Admin → Payments, if any. */
	paymentNotice?: string;
}

export const subject = ({ order }: OrderReceivedProps) =>
	`We got your order #${order.number}`;

export default function OrderReceived({
	order,
	payment,
	paymentNotice,
}: OrderReceivedProps) {
	return (
		<Layout
			preview={`Order #${order.number} is in. Here's what you ordered.`}
			siteUrl={order.siteUrl}
		>
			<Title>Thank you, {order.firstName}!</Title>
			<P>
				We got your order #{order.number}. Keep this email: it has your order
				link.
			</P>
			{payment === "due" ? (
				<Notice tone="warn">
					<strong>One more step:</strong> send your payment's reference number
					so we can start on your bouquets.
				</Notice>
			) : payment === "checking" ? (
				<Notice>
					We're checking your payment now. We'll email you once it's confirmed.
				</Notice>
			) : (
				<Notice>
					Your payment went through. Your bouquets are in line to be made.
				</Notice>
			)}
			{paymentNotice ? <Notice tone="warn">{paymentNotice}</Notice> : null}
			{payment === "due" ? (
				<>
					<CallToAction href={order.payUrl}>Send payment</CallToAction>
					<LinkFallback href={order.payUrl} />
				</>
			) : (
				<>
					<CallToAction href={order.orderUrl}>See your order</CallToAction>
					<LinkFallback href={order.orderUrl} />
				</>
			)}
			<Divider />
			<OrderSummary order={order} />
		</Layout>
	);
}

OrderReceived.PreviewProps = {
	order: SAMPLE_ORDER,
	payment: "due",
	paymentNotice: "Please pay before February 10.",
} satisfies OrderReceivedProps;
