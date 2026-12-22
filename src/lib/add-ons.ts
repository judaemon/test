import { DEFAULT_ARRANGEMENT } from "~/lib/arrangements";
import { CUSTOM_PRODUCT_ID } from "~/lib/custom-bouquet";
import type { Product, ProductVariant } from "~/types/product";

/** Orders two products must share before checkout says they go together. */
export const TOGETHER_MIN_ORDERS = 2;
/** Most suggestions checkout shows at once. */
export const ADD_ON_LIMIT = 4;
/** Most suggestions from one category, so a row isn't all one kind. */
const PER_CATEGORY = 2;

export interface AddOn {
	product: Product;
	variant: ProductVariant;
	/** "together": shoppers often ordered it with something in the bag. */
	why: "together" | "pairs";
}

const priceOf = (product: Product, variant: ProductVariant) =>
	variant.price ?? product.basePrice;

/**
 * What checkout offers to add to the bag. First, what other shoppers
 * ordered with something in it (`together`: past orders per product, already
 * cut to pairs seen at least `TOGETHER_MIN_ORDERS` times). Then items from a
 * category the bag doesn't have yet, like a stuffed toy next to a bouquet,
 * cheapest first. Never something already in the bag or that can't be
 * ordered right now.
 */
export function suggestAddOns(
	bag: { productId: string }[],
	catalog: Product[],
	together: Record<string, number> = {},
	limit = ADD_ON_LIMIT,
): AddOn[] {
	const inBag = new Set(bag.map((line) => line.productId));
	const byId = new Map(catalog.map((product) => [product.id, product]));
	const bagCategories = new Set(
		bag.map((line) =>
			line.productId === CUSTOM_PRODUCT_ID
				? DEFAULT_ARRANGEMENT
				: byId.get(line.productId)?.arrangement,
		),
	);

	const candidates = catalog.flatMap((product) => {
		if (inBag.has(product.id) || product.id === CUSTOM_PRODUCT_ID) return [];
		const ready = product.variants.filter((variant) => variant.inStock);
		if (ready.length === 0) return [];
		const variant = ready.reduce((cheapest, next) =>
			priceOf(product, next) < priceOf(product, cheapest) ? next : cheapest,
		);
		const count = together[product.id] ?? 0;
		return [
			{
				product,
				variant,
				count: count >= TOGETHER_MIN_ORDERS ? count : 0,
				newKind: bagCategories.has(product.arrangement) ? 0 : 1,
				price: priceOf(product, variant),
			},
		];
	});

	candidates.sort(
		(a, b) =>
			b.count - a.count ||
			b.newKind - a.newKind ||
			a.price - b.price ||
			a.product.title.localeCompare(b.product.title),
	);

	const picked: AddOn[] = [];
	const perCategory = new Map<string, number>();
	const take = () => {
		for (const item of candidates) {
			if (picked.length >= limit) return;
			if (picked.some((added) => added.product.id === item.product.id))
				continue;
			const used = perCategory.get(item.product.arrangement) ?? 0;
			// Often-ordered pairs always make it; other kinds come next, spread
			// over categories; more of what's in the bag only fills what's left.
			if (item.count === 0 && (!item.newKind || used >= PER_CATEGORY)) continue;
			perCategory.set(item.product.arrangement, used + 1);
			picked.push({
				product: item.product,
				variant: item.variant,
				why: item.count > 0 ? "together" : "pairs",
			});
		}
	};
	take();
	// Too few other kinds: fill up with what's left, the least shown kind
	// first so the row stays varied.
	while (picked.length < limit) {
		let next: (typeof candidates)[number] | undefined;
		for (const item of candidates) {
			if (picked.some((added) => added.product.id === item.product.id))
				continue;
			const used = (c: typeof item) =>
				perCategory.get(c.product.arrangement) ?? 0;
			if (!next || used(item) < used(next)) next = item;
		}
		if (!next) break;
		const category = next.product.arrangement;
		perCategory.set(category, (perCategory.get(category) ?? 0) + 1);
		picked.push({ product: next.product, variant: next.variant, why: "pairs" });
	}
	return picked;
}
