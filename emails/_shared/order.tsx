/** @jsxImportSource react */
import { Column, Row, Section, Text } from "react-email";
import { color, peso, serif } from "./theme";

/**
 * What an order email shows. Built from an `Order` by
 * `src/server/email/order-data.ts`, so the templates don't depend on the app.
 */
export interface OrderEmailData {
	/** The per-event number, without the `#`. */
	number: string;
	firstName: string;
	lines: {
		title: string;
		/** e.g. "Classic · Blush pink"; empty when there's nothing to add. */
		detail: string;
		quantity: number;
		lineTotal: number;
		preorder?: boolean;
	}[];
	subtotal: number;
	deliveryFee: number;
	promo?: { label: string; amount: number };
	total: number;
	currency: string;
	/** e.g. "GCash"; how they chose to pay. */
	paymentMethod: string;
	/** `YYYY-MM-DD`, Manila, if they chose a day. */
	deliveryDate?: string;
	/** The private order page. */
	orderUrl: string;
	/** Where they send or resend the payment reference. */
	payUrl: string;
	siteUrl?: string;
}

export function formatDate(ymd: string) {
	const [y, m, d] = ymd.split("-").map(Number);
	return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-PH", {
		weekday: "long",
		month: "long",
		day: "numeric",
		timeZone: "UTC",
	});
}

const cell = { fontSize: 14, lineHeight: "20px", margin: 0 } as const;

export function OrderSummary({ order }: { order: OrderEmailData }) {
	return (
		<Section>
			<Text
				style={{
					fontFamily: serif,
					fontSize: 17,
					fontWeight: 600,
					color: color.petal900,
					margin: "0 0 10px",
				}}
			>
				Order #{order.number}
			</Text>
			{order.lines.map((line, i) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: rendered once to static HTML; lines never reorder.
				<Row key={i} style={{ borderTop: `1px solid ${color.petal100}` }}>
					<Column style={{ padding: "10px 0" }}>
						<Text style={{ ...cell, fontWeight: 600 }}>
							{line.quantity > 1 ? `${line.quantity} × ` : ""}
							{line.title}
						</Text>
						{line.detail || line.preorder ? (
							<Text style={{ ...cell, fontSize: 13, color: color.muted }}>
								{[line.detail, line.preorder ? "Pre-order" : ""]
									.filter(Boolean)
									.join(" · ")}
							</Text>
						) : null}
					</Column>
					<Column
						align="right"
						style={{ padding: "10px 0", verticalAlign: "top", width: 110 }}
					>
						<Text style={cell}>{peso(line.lineTotal, order.currency)}</Text>
					</Column>
				</Row>
			))}
			<Section
				style={{ borderTop: `1px solid ${color.petal200}`, paddingTop: 10 }}
			>
				<Amount label="Subtotal" value={peso(order.subtotal, order.currency)} />
				{order.promo ? (
					<Amount
						label={order.promo.label}
						value={`−${peso(order.promo.amount, order.currency)}`}
					/>
				) : null}
				<Amount
					label="Delivery"
					value={
						order.deliveryFee ? peso(order.deliveryFee, order.currency) : "Free"
					}
				/>
				<Amount
					label="Total"
					value={peso(order.total, order.currency)}
					strong
				/>
			</Section>
			<Text style={{ ...cell, color: color.muted, marginTop: 12 }}>
				Paying by {order.paymentMethod}
				{order.deliveryDate
					? ` · Delivery on ${formatDate(order.deliveryDate)}`
					: ""}
			</Text>
		</Section>
	);
}

function Amount({
	label,
	value,
	strong,
}: {
	label: string;
	value: string;
	strong?: boolean;
}) {
	const style = {
		...cell,
		padding: "3px 0",
		fontWeight: strong ? 700 : 400,
		color: strong ? color.petal900 : color.ink,
		fontSize: strong ? 16 : 14,
	};
	return (
		<Row>
			<Column>
				<Text style={style}>{label}</Text>
			</Column>
			<Column align="right">
				<Text style={style}>{value}</Text>
			</Column>
		</Row>
	);
}

/** Fake order for previews and Mailpit tests. Never a real customer. */
export const SAMPLE_ORDER: OrderEmailData = {
	number: "12",
	firstName: "Maria",
	lines: [
		{
			title: "Odette",
			detail: "Classic · Blush pink",
			quantity: 1,
			lineTotal: 1899,
		},
		{
			title: "Your own bouquet",
			detail: "Grand · Ivory wrapper",
			quantity: 2,
			lineTotal: 5600,
			preorder: true,
		},
	],
	subtotal: 7499,
	deliveryFee: 0,
	promo: { label: "10th order promo", amount: 500 },
	total: 6999,
	currency: "PHP",
	paymentMethod: "GCash",
	deliveryDate: "2027-02-14",
	orderUrl: "https://oraiashop.com/order/sample-order-id",
	payUrl: "https://oraiashop.com/pay/12",
};
