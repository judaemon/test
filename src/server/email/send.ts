import nodemailer from "nodemailer";

import {
	renderEmail,
	type TemplateName,
	type TemplateProps,
} from "./templates";
import {
	assertIsMailpit,
	type EmailTransport,
	resolveTransport,
} from "./transport";

export type SendResult =
	| { status: "sent"; transport: "mailpit"; messageId: string }
	| { status: "skipped"; reason: string };

const DEFAULT_FROM = "ORAIA <orders@oraiashop.com>";

/** `maria@example.com` → `m***@example.com`, so logs don't hold addresses. */
export function maskAddress(address: string) {
	const [user = "", domain = ""] = address.split("@");
	return `${user.slice(0, 1)}***@${domain}`;
}

let mailpitChecked: Promise<void> | undefined;

/**
 * Renders a template and sends it through the configured transport (see
 * transport.ts): Mailpit locally, nowhere in production until a provider is
 * set up. Throws on a bad setup or a failed send; callers that must not fail
 * (checkout) should catch and log.
 */
export async function sendEmail<T extends TemplateName>(
	to: string,
	template: T,
	props: TemplateProps<T>,
	transport: EmailTransport = resolveTransport(),
): Promise<SendResult> {
	const email = await renderEmail(template, props);

	if (transport.kind === "off") {
		console.info(
			`[email] off: not sending "${email.subject}" to ${maskAddress(to)}`,
		);
		return { status: "skipped", reason: "EMAIL_TRANSPORT is off" };
	}

	mailpitChecked ??= assertIsMailpit(transport).catch((error) => {
		mailpitChecked = undefined; // Check again next time, once it's started.
		throw error;
	});
	await mailpitChecked;

	const mailer = nodemailer.createTransport({
		host: transport.host,
		port: transport.smtpPort,
		secure: false,
		ignoreTLS: true,
	});
	const info = await mailer.sendMail({
		from: process.env.EMAIL_FROM || DEFAULT_FROM,
		to,
		subject: email.subject,
		html: email.html,
		text: email.text,
		headers: { "X-ORAIA-Template": template },
	});
	return { status: "sent", transport: "mailpit", messageId: info.messageId };
}
