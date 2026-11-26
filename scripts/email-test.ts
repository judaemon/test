/**
 * Sends every email template, with its made-up preview data, to Mailpit so
 * you can see how each looks in a real inbox: http://localhost:8025.
 *
 *   bun run mailpit      # once, in another terminal
 *   bun run email:test   # or: bun run email:test order-received
 *
 * Only ever goes to Mailpit: it refuses any other transport.
 */
import { sendEmail } from "../src/server/email/send";
import { previewProps, TEMPLATES, type TemplateName } from "../src/server/email/templates";
import { resolveTransport } from "../src/server/email/transport";

const transport = resolveTransport({ ...process.env, EMAIL_TRANSPORT: "mailpit" });
if (transport.kind !== "mailpit") throw new Error("unreachable");

const wanted = process.argv.slice(2);
const names = (Object.keys(TEMPLATES) as TemplateName[]).filter(
	(name) => wanted.length === 0 || wanted.includes(name),
);
if (names.length === 0) {
	console.error(`No template called ${wanted.join(", ")}. Try: ${Object.keys(TEMPLATES).join(", ")}`);
	process.exit(1);
}

for (const name of names) {
	const result = await sendEmail("maria@oraia.test", name, previewProps(name), transport);
	console.log(`${name}: ${result.status}`);
}
console.log(`\nOpen http://localhost:${transport.webPort} to see them.`);
