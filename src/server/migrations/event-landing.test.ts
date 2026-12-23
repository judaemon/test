import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { DEFAULT_SHOP_STATUS } from "~/lib/shop-status";
import { eventLanding } from "./event-landing";

function shop(saved: object | null) {
	const db = new Database(":memory:");
	db.exec(`
		CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT, updated_at TEXT);
		CREATE TABLE events (id TEXT PRIMARY KEY, status TEXT);
		INSERT INTO events VALUES ('now', 'current'), ('next', 'upcoming');
	`);
	if (saved)
		db.query("INSERT INTO settings VALUES ('shop_status', $value, '')").run({
			value: JSON.stringify(saved),
		});
	eventLanding(db);
	const landing = (id: string) =>
		JSON.parse(
			(
				db.query("SELECT landing FROM events WHERE id = $id").get({ id }) as {
					landing: string;
				}
			).landing,
		);
	return { now: landing("now"), next: landing("next") };
}

describe("eventLanding migration", () => {
	test("a changed message stays with the current event only", () => {
		const { now, next } = shop({ heading: "Sold out!", message: "Bye ♡" });
		expect(now).toEqual({ heading: "Sold out!", message: "Bye ♡" });
		expect(next).toEqual({});
	});
	test("the original message isn't kept: it named fixed days", () => {
		const { now } = shop({
			heading: DEFAULT_SHOP_STATUS.heading,
			message: DEFAULT_SHOP_STATUS.message,
		});
		expect(now).toEqual({});
	});
	test("nothing saved: every event starts from the default", () => {
		expect(shop(null)).toEqual({ now: {}, next: {} });
	});
});
