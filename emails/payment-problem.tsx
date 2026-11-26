/** @jsxImportSource react */
import {
	CallToAction,
	Layout,
	LinkFallback,
	Notice,
	P,
	Title,
} from "./_shared/layout";
import { type OrderEmailData, SAMPLE_ORDER } from "./_shared/order";
import { peso } from "./_shared/theme";

/** Sent when staff couldn't match the reference number the shopper sent. */
export interface PaymentProblemProps {
	order: OrderEmailData;
	/** What staff wrote, if anything. */
	reason?: string;
}

export const subject = ({ order }: PaymentProblemProps) =>
	`We couldn't confirm the payment for order #${order.number}`;

export default function PaymentProblem({ order, reason }: PaymentProblemProps) {
	return (
		<Layout
			preview={`Please check the payment for order #${order.number}.`}
			siteUrl={order.siteUrl}
		>
			<Title>Please check your payment</Title>
			<P>
				Hi {order.firstName}, we couldn't match the payment you sent for order #
				{order.number} ({peso(order.total, order.currency)} by{" "}
				{order.paymentMethod}).
			</P>
			{reason ? <Notice tone="warn">{reason}</Notice> : null}
			<P>
				Please check the reference number and send it again. Your order is saved
				while you do.
			</P>
			<CallToAction href={order.payUrl}>Send payment again</CallToAction>
			<LinkFallback href={order.payUrl} />
		</Layout>
	);
}

PaymentProblem.PreviewProps = {
	order: SAMPLE_ORDER,
	reason: "The reference number didn't match any GCash payment we received.",
} satisfies PaymentProblemProps;
