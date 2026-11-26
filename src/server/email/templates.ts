import { render } from "@react-email/render";
import { createElement, type FunctionComponent } from "react";

import OrderReceived, * as orderReceived from "../../../emails/order-received";
import PaymentConfirmed, * as paymentConfirmed from "../../../emails/payment-confirmed";
import PaymentProblem, * as paymentProblem from "../../../emails/payment-problem";
import ResetPassword, * as resetPassword from "../../../emails/reset-password";
import VerifyEmail, * as verifyEmail from "../../../emails/verify-email";

/** Every email the shop can send, by name. The templates live in `emails/`. */
export const TEMPLATES = {
	"order-received": {
		component: OrderReceived,
		subject: orderReceived.subject,
	},
	"payment-confirmed": {
		component: PaymentConfirmed,
		subject: paymentConfirmed.subject,
	},
	"payment-problem": {
		component: PaymentProblem,
		subject: paymentProblem.subject,
	},
	"verify-email": { component: VerifyEmail, subject: verifyEmail.subject },
	"reset-password": {
		component: ResetPassword,
		subject: resetPassword.subject,
	},
} as const;

export type TemplateName = keyof typeof TEMPLATES;
export type TemplateProps<T extends TemplateName> = Parameters<
	(typeof TEMPLATES)[T]["component"]
>[0];

export interface RenderedEmail {
	subject: string;
	html: string;
	text: string;
}

export async function renderEmail<T extends TemplateName>(
	name: T,
	props: TemplateProps<T>,
): Promise<RenderedEmail> {
	const template = TEMPLATES[name];
	const component = template.component as FunctionComponent<TemplateProps<T>>;
	const subject = (template.subject as (p: TemplateProps<T>) => string)(props);
	const element = createElement(component, props);
	const [html, text] = await Promise.all([
		render(element),
		render(element, { plainText: true }),
	]);
	return { subject, html, text };
}

/** The props each template's preview uses: made-up people at oraia.test. */
export function previewProps<T extends TemplateName>(
	name: T,
): TemplateProps<T> {
	return (
		TEMPLATES[name].component as unknown as { PreviewProps: TemplateProps<T> }
	).PreviewProps;
}
