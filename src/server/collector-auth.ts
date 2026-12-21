import { getRequestHeaders } from "@tanstack/solid-start/server";

import { COLLECTOR_AUTH_ROLE } from "~/lib/collectors";
import type { OrderActor } from "~/lib/order-log";
import { AuthError } from "./admin-auth";
import { getAuth } from "./auth";
import { type Collector, getCollector } from "./collectors-repo";

/**
 * The cash collector signed in on this request, or null. Staff and
 * customers are never collectors, even if a row were left behind.
 */
export async function getSignedInCollector(): Promise<Collector | null> {
	const auth = await getAuth();
	const session = await auth.api.getSession({
		headers: new Headers(getRequestHeaders() as HeadersInit),
	});
	if (!session || session.user.banned) return null;
	if (session.user.role !== COLLECTOR_AUTH_ROLE) return null;
	return getCollector(session.user.id);
}

export async function requireCollector() {
	const collector = await getSignedInCollector();
	if (!collector) throw new AuthError("Please sign in again.");
	return collector;
}

/** How a collector shows in order history: the name the admin gave them. */
export function collectorActor(collector: Collector): OrderActor {
	return {
		type: "collector",
		name: collector.name,
		userId: collector.userId,
		source: "/collect",
	};
}
