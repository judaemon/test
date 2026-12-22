import type { Database } from "bun:sqlite";

import { TOGETHER_MIN_ORDERS } from "~/lib/add-ons";
import { CUSTOM_PRODUCT_ID } from "~/lib/custom-bouquet";
import { getDb } from "./db";

/** For each product, the orders it shared with each other product. */
export type PairCounts = Map<string, Map<string, number>>;

/**
 * How many real orders had each pair of products in them; cancelled and
 * test orders don't count, and neither do built bouquets.
 */
export function countPairs(db: Database): PairCounts {
	const rows = db
		.query(
			`SELECT o.id AS orderId, json_extract(l.value, '$.productId') AS productId
			FROM orders o, json_each(o.lines) l
			WHERE o.stage != 'cancelled' AND o.is_test = 0`,
		)
		.all() as { orderId: string; productId: string | null }[];
	const perOrder = new Map<string, Set<string>>();
	for (const { orderId, productId } of rows) {
		if (!productId || productId === CUSTOM_PRODUCT_ID) continue;
		const products = perOrder.get(orderId) ?? new Set<string>();
		products.add(productId);
		perOrder.set(orderId, products);
	}
	const pairs: PairCounts = new Map();
	const bump = (a: string, b: string) => {
		const row = pairs.get(a) ?? new Map<string, number>();
		row.set(b, (row.get(b) ?? 0) + 1);
		pairs.set(a, row);
	};
	for (const products of perOrder.values()) {
		const list = [...products];
		for (const a of list) for (const b of list) if (a !== b) bump(a, b);
	}
	return pairs;
}

/**
 * For a bag, how often each other product was ordered with something in it:
 * the most any one bag item shared with it, and only pairs seen in at least
 * `TOGETHER_MIN_ORDERS` orders.
 */
export function togetherWith(
	pairs: PairCounts,
	productIds: string[],
): Record<string, number> {
	const result: Record<string, number> = {};
	for (const id of productIds) {
		for (const [other, count] of pairs.get(id) ?? []) {
			if (count < TOGETHER_MIN_ORDERS || productIds.includes(other)) continue;
			result[other] = Math.max(result[other] ?? 0, count);
		}
	}
	return result;
}

const CACHE_MS = 10 * 60 * 1000;
let cached: { at: number; pairs: PairCounts } | undefined;

/** The pair counts, counted again at most every 10 minutes. */
export function currentPairs() {
	if (!cached || Date.now() - cached.at > CACHE_MS) {
		cached = { at: Date.now(), pairs: countPairs(getDb()) };
	}
	return cached.pairs;
}
