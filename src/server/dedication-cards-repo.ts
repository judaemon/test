import { getDb, nowIso } from "./db";

const KEY = "dedication_cards";

/** Whether shoppers can write dedication cards at checkout; on by default. */
export function dedicationCardsOn(): boolean {
	const row = getDb()
		.query("SELECT value FROM settings WHERE key = $key")
		.get({ key: KEY }) as { value: string } | null;
	if (!row) return true;
	const saved = JSON.parse(row.value) as { on?: unknown };
	return saved.on !== false;
}

export function setDedicationCardsOn(on: boolean) {
	getDb()
		.query(
			`INSERT INTO settings (key, value, updated_at) VALUES ($key, $value, $now)
			 ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
		)
		.run({ key: KEY, value: JSON.stringify({ on }), now: nowIso() });
	return dedicationCardsOn();
}
