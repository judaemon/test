/**
 * Where email goes. There is no real provider yet (Amazon SES is likely but
 * not decided), so the only transport that sends anything is Mailpit: a local
 * inbox that catches every message and delivers none. That's what keeps test
 * orders, and a copy of the live shop pulled with `bun run data:pull` (real
 * customers' addresses), from ever emailing a real person.
 *
 *   EMAIL_TRANSPORT unset   → "mailpit" in development, "off" in production
 *   EMAIL_TRANSPORT=mailpit → SMTP to Mailpit on this machine only
 *   EMAIL_TRANSPORT=off     → nothing is sent; a line is logged instead
 *   anything else           → refused at the first send
 *
 * When SES is chosen, add it here, and only allow it with NODE_ENV=production.
 */

export type EmailTransport =
	| { kind: "off" }
	| { kind: "mailpit"; host: string; smtpPort: number; webPort: number };

export class EmailConfigError extends Error {
	override name = "EmailConfigError";
}

/** Mailpit has to be on this machine (or the `mailpit` container next to it). */
const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "mailpit"]);

type Env = Record<string, string | undefined>;

export function resolveTransport(env: Env = process.env): EmailTransport {
	const production = env.NODE_ENV === "production";
	const kind =
		(env.EMAIL_TRANSPORT ?? "").trim().toLowerCase() ||
		(production ? "off" : "mailpit");

	if (kind === "off") return { kind: "off" };

	if (kind === "mailpit") {
		const host = (env.MAILPIT_HOST ?? "127.0.0.1").trim().toLowerCase();
		if (!LOCAL_HOSTS.has(host)) {
			throw new EmailConfigError(
				`MAILPIT_HOST must be this machine (${[...LOCAL_HOSTS].join(", ")}), not "${host}", so email can't leave it.`,
			);
		}
		return {
			kind: "mailpit",
			host,
			smtpPort: port(env.MAILPIT_SMTP_PORT, 1025, "MAILPIT_SMTP_PORT"),
			webPort: port(env.MAILPIT_WEB_PORT, 8025, "MAILPIT_WEB_PORT"),
		};
	}

	throw new EmailConfigError(
		`EMAIL_TRANSPORT="${kind}" isn't set up. Use "mailpit" (local testing) or "off". No real email provider is connected yet.`,
	);
}

function port(value: string | undefined, fallback: number, name: string) {
	if (value === undefined || value.trim() === "") return fallback;
	const n = Number(value);
	if (!Number.isInteger(n) || n < 1 || n > 65535) {
		throw new EmailConfigError(
			`${name} must be a port number, not "${value}".`,
		);
	}
	return n;
}

/**
 * Asks the server on Mailpit's web port whether it really is Mailpit. Any
 * SMTP server on port 1025 would accept mail, and a relay would deliver it;
 * Mailpit never does.
 */
export async function assertIsMailpit(
	transport: Extract<EmailTransport, { kind: "mailpit" }>,
	fetchImpl: typeof fetch = fetch,
) {
	const host = transport.host.includes(":")
		? `[${transport.host}]`
		: transport.host;
	const url = `http://${host}:${transport.webPort}/api/v1/info`;
	let info: unknown;
	try {
		const res = await fetchImpl(url, { signal: AbortSignal.timeout(2000) });
		info = res.ok ? await res.json() : undefined;
	} catch {
		info = undefined;
	}
	if (
		!info ||
		typeof info !== "object" ||
		!("Version" in info) ||
		!("Database" in info)
	) {
		throw new EmailConfigError(
			`Mailpit isn't running at ${url}. Start it with \`bun run mailpit\`. Nothing was sent.`,
		);
	}
}
