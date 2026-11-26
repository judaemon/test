/** @jsxImportSource react */
import {
	CallToAction,
	Divider,
	Layout,
	LinkFallback,
	P,
	Title,
} from "./_shared/layout";
import {
	type OrderEmailData,
	OrderSummary,
	SAMPLE_ORDER,
} from "./_shared/order";

/** Sent when staff match a QR payment's reference number. */
export interface PaymentConfirmedProps {
	order: OrderEmailData;
}

export const subject = ({ order }: PaymentConfirmedProps) =>
	`Payment confirmed for order #${order.number}`;

export default function PaymentConfirmed({ order }: PaymentConfirmedProps) {
	return (
		<Layout
			preview={`Your payment for order #${order.number} is confirmed.`}
			siteUrl={order.siteUrl}
		>
			<Title>Payment confirmed</Title>
			<P>
				Thanks, {order.firstName}. We matched your payment for order #
				{order.number}, so your bouquets are in line to be made.
			</P>
			<CallToAction href={order.orderUrl}>See your order</CallToAction>
			<LinkFallback href={order.orderUrl} />
			<Divider />
			<OrderSummary order={order} />
		</Layout>
	);
}

PaymentConfirmed.PreviewProps = {
	order: SAMPLE_ORDER,
} satisfies PaymentConfirmedProps;
