import { createServerFn } from "@tanstack/solid-start";

import type { ActivityChange } from "~/lib/activity-log";
import {
	ACCOUNT_NAME_MAX,
	accountNameProblem,
	COLLECTOR_AUTH_ROLE,
	COLLECTOR_NAME_MAX,
	COLLECTOR_PASSWORD_MIN,
	collectorEmail,
	collectorPasswordProblem,
	isCompanyName,
	normalizeAccountName,
} from "~/lib/collectors";
import { sortEvents } from "~/lib/events";
import { can } from "~/lib/permissions";
import { writeActivity } from "../activity-log-repo";
import { requirePermission } from "../admin-auth";
import { getAuth } from "../auth";
import {
	accountNameTaken,
	type Collector,
	deleteCollector,
	getCollector,
	insertCollector,
	listCollectors,
	updateCollector,
} from "../collectors-repo";
import { getEvent, listEvents } from "../events-repo";
import { staffActor } from "../order-actor";
import { asRecord, InputError, text } from "../validate";

/**
 * Making a collector (or setting their password) lets you sign in as one and
 * mark payments, so it takes "Check payments" too, not just this page.
 */
async function manageCollectors() {
	const actor = await requirePermission("collectors.manage");
	if (!can(actor, "orders.payments"))
		throw new InputError(
			"Managing cash collectors also needs “Check payments”. Ask an owner.",
		);
	return actor;
}

export interface CollectorSummary extends Collector {
	/** Null when the event was removed: the account needs a new one. */
	eventName: string | null;
}

export interface CollectorsAdmin {
	collectors: CollectorSummary[];
	events: { id: string; name: string; status: string }[];
}

export const listCollectorsFn = createServerFn({ method: "GET" }).handler(
	async (): Promise<CollectorsAdmin> => {
		await requirePermission("collectors.view");
		const events = sortEvents(listEvents());
		const names = new Map(events.map((event) => [event.id, event.name]));
		return {
			collectors: listCollectors().map((collector) => ({
				...collector,
				eventName: names.get(collector.eventId) ?? null,
			})),
			events: events.map((event) => ({
				id: event.id,
				name: event.name,
				status: event.status,
			})),
		};
	},
);

const passwordFrom = (source: Record<string, unknown>, key: string) => {
	const password =
		typeof source[key] === "string" ? (source[key] as string) : "";
	if (password.length < COLLECTOR_PASSWORD_MIN)
		throw new InputError(
			`Use a password with at least ${COLLECTOR_PASSWORD_MIN} characters.`,
		);
	if (password.length > 128) throw new InputError("That password is too long.");
	return password;
};

/** Refuses passwords anyone could work out from the account's own details. */
function checkPassword(
	password: string,
	about: { accountName: string; company: string; eventId: string },
) {
	const problem = collectorPasswordProblem(password, {
		accountName: about.accountName,
		company: about.company,
		eventName: getEvent(about.eventId)?.name ?? "",
	});
	if (problem) throw new InputError(problem);
}

/** The parts of an account the admin sets on the form. */
function detailsFrom(source: Record<string, unknown>) {
	const accountName = normalizeAccountName(
		text(source, "accountName", {
			label: "Account name",
			max: ACCOUNT_NAME_MAX + 10,
		}),
	);
	const problem = accountNameProblem(accountName);
	if (problem) throw new InputError(`Account name: ${problem}`);
	const company = text(source, "company", { label: "Company", max: 40 });
	if (!isCompanyName(company)) throw new InputError("Choose a company.");
	return {
		accountName,
		name: text(source, "name", {
			label: "Name",
			max: COLLECTOR_NAME_MAX,
		}),
		company,
		eventId: text(source, "eventId", { label: "Event", max: 64 }),
	};
}

function checkDetails(
	details: ReturnType<typeof detailsFrom>,
	userId?: string,
) {
	if (!getEvent(details.eventId))
		throw new InputError("That event was removed. Refresh and choose another.");
	if (accountNameTaken(details.accountName, userId))
		throw new InputError(
			`The account name “${details.accountName}” is taken. Choose another.`,
		);
}

const eventName = (id: string) => getEvent(id)?.name ?? "Removed event";

export const createCollectorFn = createServerFn({ method: "POST" })
	.validator((input: unknown) => {
		const source = asRecord(input);
		return {
			...detailsFrom(source),
			password: passwordFrom(source, "password"),
		};
	})
	.handler(async ({ data }) => {
		const actor = await manageCollectors();
		checkDetails(data);
		checkPassword(data.password, data);
		const auth = await getAuth();
		let userId: string;
		try {
			// Without request headers, better-auth lets the server add anyone.
			const created = await auth.api.createUser({
				body: {
					name: data.name,
					email: collectorEmail(data.accountName),
					password: data.password,
					// Not staff and not a customer: the admin and the shop's
					// account pages both turn this role away.
					role: COLLECTOR_AUTH_ROLE as "user",
				},
			});
			userId = created.user.id;
		} catch (error) {
			const message = error instanceof Error ? error.message : "";
			throw new InputError(
				/exist/i.test(message)
					? `The account name “${data.accountName}” is taken. Choose another.`
					: "Couldn’t add that account. Please try again.",
			);
		}
		try {
			insertCollector({
				userId,
				accountName: data.accountName,
				name: data.name,
				company: data.company,
				eventId: data.eventId,
			});
		} catch {
			// Another admin took the name a moment ago: don't leave a sign-in
			// behind that no collector row backs.
			const context = await auth.$context;
			await context.internalAdapter.deleteUser(userId);
			throw new InputError(
				`The account name “${data.accountName}” is taken. Choose another.`,
			);
		}
		writeActivity(
			"collectors",
			{ id: userId, name: data.name },
			staffActor(actor),
			"added",
			[
				{ field: "Account name", from: "", to: data.accountName },
				{ field: "Company", from: "", to: data.company },
				{ field: "Event", from: "", to: eventName(data.eventId) },
			],
		);
		return { ok: true as const, id: userId };
	});

export const updateCollectorFn = createServerFn({ method: "POST" })
	.validator((input: unknown) => {
		const source = asRecord(input);
		return {
			userId: text(source, "userId", { max: 64 }),
			...detailsFrom(source),
		};
	})
	.handler(async ({ data }) => {
		const actor = await manageCollectors();
		const before = getCollector(data.userId);
		if (!before) throw new InputError("That account was removed. Refresh.");
		checkDetails(data, data.userId);
		const auth = await getAuth();
		const context = await auth.$context;
		const email = collectorEmail(data.accountName);
		if (data.accountName !== before.accountName) {
			const taken = await context.internalAdapter.findUserByEmail(email);
			if (taken && taken.user.id !== data.userId)
				throw new InputError(
					`The account name “${data.accountName}” is taken. Choose another.`,
				);
		}
		// The row first: its unique account name is the last word if two
		// admins pick the same name at once. Then the sign-in follows it.
		try {
			updateCollector(data.userId, data);
		} catch {
			throw new InputError(
				`The account name “${data.accountName}” is taken. Choose another.`,
			);
		}
		if (data.accountName !== before.accountName || data.name !== before.name)
			await context.internalAdapter.updateUser(data.userId, {
				email,
				name: data.name,
			});

		const changes: ActivityChange[] = [];
		const compare = (field: string, from: string, to: string) => {
			if (from !== to) changes.push({ field, from, to });
		};
		compare("Name", before.name, data.name);
		compare("Account name", before.accountName, data.accountName);
		compare("Company", before.company, data.company);
		compare("Event", eventName(before.eventId), eventName(data.eventId));
		if (changes.length)
			writeActivity(
				"collectors",
				{ id: data.userId, name: data.name },
				staffActor(actor),
				"edited",
				changes,
			);
		return { ok: true as const };
	});

/** A new password, and they're signed out everywhere. */
export const resetCollectorPasswordFn = createServerFn({ method: "POST" })
	.validator((input: unknown) => {
		const source = asRecord(input);
		return {
			userId: text(source, "userId", { max: 64 }),
			password: passwordFrom(source, "password"),
		};
	})
	.handler(async ({ data }) => {
		const actor = await manageCollectors();
		const collector = getCollector(data.userId);
		if (!collector) throw new InputError("That account was removed. Refresh.");
		checkPassword(data.password, collector);
		const auth = await getAuth();
		const context = await auth.$context;
		const hashed = await context.password.hash(data.password);
		if (await context.internalAdapter.findCredentialAccount(data.userId))
			await context.internalAdapter.updatePassword(data.userId, hashed);
		else
			await context.internalAdapter.createAccount({
				userId: data.userId,
				providerId: "credential",
				accountId: data.userId,
				password: hashed,
			});
		await context.internalAdapter.deleteUserSessions(data.userId);
		writeActivity(
			"collectors",
			{ id: data.userId, name: collector.name },
			staffActor(actor),
			"password_reset",
		);
		return { ok: true as const };
	});

/**
 * Signs them out and deletes the account. What they marked stays in each
 * order's history under their name.
 */
export const removeCollectorFn = createServerFn({ method: "POST" })
	.validator((input: unknown) => ({
		userId: text(asRecord(input), "userId", { max: 64 }),
	}))
	.handler(async ({ data }) => {
		const actor = await manageCollectors();
		const collector = getCollector(data.userId);
		if (!collector) return { ok: true as const };
		const auth = await getAuth();
		const context = await auth.$context;
		await context.internalAdapter.deleteUserSessions(data.userId);
		await context.internalAdapter.deleteUser(data.userId);
		deleteCollector(data.userId);
		writeActivity(
			"collectors",
			{ id: data.userId, name: collector.name },
			staffActor(actor),
			"collector_removed",
			[{ field: "Account name", from: collector.accountName, to: "" }],
		);
		return { ok: true as const };
	});
