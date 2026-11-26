import { describe, expect, test } from "bun:test";

import { maskAddress, sendEmail } from "./send";
import {
	previewProps,
	renderEmail,
	TEMPLATES,
	type TemplateName,
} from "./templates";
import {
	assertIsMailpit,
	EmailConfigError,
	resolveTransport,
} from "./transport";

describe("resolveTransport", () => {
	test("development defaults to Mailpit on this machine", () => {
		expect(resolveTransport({ NODE_ENV: "development" })).toEqual({
			kind: "mailpit",
			host: "127.0.0.1",
			smtpPort: 1025,
			webPort: 8025,
		});
	});

	test("production defaults to off: no provider is set up", () => {
		expect(resolveTransport({ NODE_ENV: "production" })).toEqual({
			kind: "off",
		});
	});

	test("off stays off", () => {
		expect(resolveTransport({ EMAIL_TRANSPORT: "OFF" })).toEqual({
			kind: "off",
		});
	});

	test("Mailpit can't point at another machine", () => {
		for (const host of [
			"smtp.gmail.com",
			"email-smtp.ap-southeast-1.amazonaws.com",
			"10.0.0.5",
		]) {
			expect(() =>
				resolveTransport({ EMAIL_TRANSPORT: "mailpit", MAILPIT_HOST: host }),
			).toThrow(EmailConfigError);
		}
	});

	test("the Mailpit container's name is allowed", () => {
		expect(resolveTransport({ MAILPIT_HOST: "mailpit" })).toMatchObject({
			host: "mailpit",
		});
	});

	test("unknown or not-yet-connected providers are refused", () => {
		for (const kind of ["ses", "smtp", "resend", "sendgrid"]) {
			expect(() =>
				resolveTransport({ EMAIL_TRANSPORT: kind, NODE_ENV: "production" }),
			).toThrow(EmailConfigError);
		}
	});

	test("bad ports are refused", () => {
		expect(() => resolveTransport({ MAILPIT_SMTP_PORT: "25x" })).toThrow(
			EmailConfigError,
		);
	});
});

describe("assertIsMailpit", () => {
	const transport = {
		kind: "mailpit",
		host: "127.0.0.1",
		smtpPort: 1025,
		webPort: 8025,
	} as const;
	const respond = (body: unknown, ok = true) =>
		(async () => ({ ok, json: async () => body })) as unknown as typeof fetch;

	test("passes when Mailpit answers", async () => {
		await expect(
			assertIsMailpit(transport, respond({ Version: "v1", Database: "x" })),
		).resolves.toBeUndefined();
	});

	test("refuses when something else is on the port", async () => {
		await expect(
			assertIsMailpit(transport, respond({ hello: "world" })),
		).rejects.toThrow(EmailConfigError);
		await expect(
			assertIsMailpit(transport, respond({}, false)),
		).rejects.toThrow(EmailConfigError);
	});

	test("refuses when nothing answers", async () => {
		const down = (async () => {
			throw new Error("ECONNREFUSED");
		}) as unknown as typeof fetch;
		await expect(assertIsMailpit(transport, down)).rejects.toThrow(
			/isn't running/,
		);
	});
});

describe("sendEmail", () => {
	test("off sends nothing and doesn't log the address", async () => {
		const logged: string[] = [];
		const info = console.info;
		console.info = (line: string) => logged.push(line);
		try {
			const result = await sendEmail(
				"real.customer@gmail.com",
				"verify-email",
				previewProps("verify-email"),
				{ kind: "off" },
			);
			expect(result.status).toBe("skipped");
		} finally {
			console.info = info;
		}
		expect(logged.join("\n")).not.toContain("real.customer");
	});

	test("maskAddress", () => {
		expect(maskAddress("maria@example.com")).toBe("m***@example.com");
	});
});

describe("templates", () => {
	for (const name of Object.keys(TEMPLATES) as TemplateName[]) {
		test(`${name} renders HTML and plain text`, async () => {
			const email = await renderEmail(name, previewProps(name));
			expect(email.subject.length).toBeGreaterThan(0);
			expect(email.html).toContain("<!DOCTYPE html");
			expect(email.text.toLowerCase()).toContain("maria");
		});
	}

	test("customer text is escaped", async () => {
		const props = previewProps("verify-email");
		const email = await renderEmail("verify-email", {
			...props,
			name: "<script>x</script>",
		});
		expect(email.html).not.toContain("<script>x");
	});
});
