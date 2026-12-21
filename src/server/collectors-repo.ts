import { getDb, nowIso } from "./db";

/** A cash collector's account, as the admin set it up. */
export interface Collector {
	userId: string;
	accountName: string;
	name: string;
	company: string;
	eventId: string;
	createdAt: string;
	updatedAt: string;
}

interface CollectorRow {
	user_id: string;
	account_name: string;
	name: string;
	company: string;
	event_id: string;
	created_at: string;
	updated_at: string;
}

const toCollector = (row: CollectorRow): Collector => ({
	userId: row.user_id,
	accountName: row.account_name,
	name: row.name,
	company: row.company,
	eventId: row.event_id,
	createdAt: row.created_at,
	updatedAt: row.updated_at,
});

export function listCollectors(): Collector[] {
	return (
		getDb()
			.query("SELECT * FROM collectors ORDER BY company, account_name")
			.all() as CollectorRow[]
	).map(toCollector);
}

export function getCollector(userId: string): Collector | null {
	const row = getDb()
		.query("SELECT * FROM collectors WHERE user_id = $id")
		.get({ id: userId }) as CollectorRow | null;
	return row ? toCollector(row) : null;
}

export function accountNameTaken(accountName: string, exceptUserId?: string) {
	return !!getDb()
		.query(
			"SELECT 1 FROM collectors WHERE account_name = $name AND user_id != $except",
		)
		.get({ name: accountName, except: exceptUserId ?? "" });
}

export function insertCollector(
	input: Omit<Collector, "createdAt" | "updatedAt">,
) {
	const now = nowIso();
	getDb()
		.query(
			`INSERT INTO collectors (user_id, account_name, name, company, event_id, created_at, updated_at)
			 VALUES ($userId, $accountName, $name, $company, $eventId, $now, $now)`,
		)
		.run({ ...input, now });
}

export function updateCollector(
	userId: string,
	input: Pick<Collector, "accountName" | "name" | "company" | "eventId">,
) {
	getDb()
		.query(
			`UPDATE collectors SET account_name = $accountName, name = $name,
			   company = $company, event_id = $eventId, updated_at = $now
			 WHERE user_id = $userId`,
		)
		.run({ userId, ...input, now: nowIso() });
}

export function deleteCollector(userId: string) {
	getDb()
		.query("DELETE FROM collectors WHERE user_id = $id")
		.run({ id: userId });
}
