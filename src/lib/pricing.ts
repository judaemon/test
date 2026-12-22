import type { BouquetMessage } from "~/lib/bouquet-messages";
import type { ContactPlatform } from "~/lib/chat-order";
import {
	CUSTOM_IMAGE,
	CUSTOM_PRODUCT_ID,
	type CustomBouquetSettings,
	type CustomDesign,
	designKey,
	normalizeDesign,
	priceDesign,
} from "~/lib/custom-bouquet";
import type { AppliedPromo } from "~/lib/order-promo";
import type { PaymentMethod } from "~/lib/payment";
import {
	getMaxQuantity,
	getVariantPrice,
	MAX_PER_ORDER,
	preorderReadyDate,
} from "~/lib/product";
import {
	allowsMethod,
	bestSale,
	type LineSale,
	lineSale,
	type PublicSale,
} from "~/lib/sale";
import type { WrapperStatus } from "~/types/order";
import type {
	Product,
	ProductDetail,
	ProductVariant,
	RecipeItem,
} from "~/types/product";

export interface CartLine {
	productId: string;
	variantId: string;
	quantity: number;
	/** Set on built bouquets (productId `CUSTOM_PRODUCT_ID`). */
	custom?: CustomDesign;
}

export interface PricedLine {
	productId: string;
	variantId: string;
	title: string;
	colorName: string;
	colorHex?: string;
	colorHex2?: string;
	sku: string;
	image?: string;
	/** Snapshot of the bouquet's recipe; missing on orders placed before recipes. */
	recipe?: RecipeItem[];
	wrapperColor?: string;
	/** Built bouquets' size, by name. */
	sizeName?: string;
	/** A signature bouquet ordered as a pre-order (its ready-made ones ran out). */
	preorder?: boolean;
	/** When that pre-order is ready, `YYYY-MM-DD`, if staff said. */
	readyBy?: string;
	/** Set by staff on placed orders. */
	wrapperStatus?: WrapperStatus;
	/** Its arrangement type's id when ordered, e.g. "corsage"; older orders lack it. */
	arrangement?: string;
	/**
	 * Its category's name when ordered, e.g. "Lego flower", so the order still
	 * reads right after the category is renamed or deleted. Older orders lack it.
	 */
	categoryName?: string;
	/**
	 * False for a ready-made item (Lego flowers, a stuffed toy), picked from
	 * stock rather than made by a florist: as its category said when ordered,
	 * so changing the category later doesn't move it on or off florist sheets.
	 * Missing (older orders, built bouquets) means made by a florist.
	 */
	madeByFlorist?: boolean;
	/**
	 * Shoppers could add a dedication card and note to it when it was
	 * ordered. Older lines don't say: see `lineTakesCards`.
	 */
	cards?: boolean;
	/** Whether it has a wrapper to make, as when ordered; see `lineHasWrapper`. */
	wrapped?: boolean;
	/** The style's details when ordered, e.g. Pieces · 179. */
	details?: ProductDetail[];
	/** Orders added from a chat: where the customer contacted the owner. */
	contactPlatform?: ContactPlatform;
	/** The design, for built bouquets, so they can be ordered again. */
	custom?: CustomDesign;
	/**
	 * Placed orders: each bouquet's dedication card and florist note, one per
	 * unit of `quantity`. Missing when nothing was written for this line.
	 */
	messages?: BouquetMessage[];
	/**
	 * Who makes each of its bouquets: a florist id per bouquet, like
	 * `messages`; "" or missing means not given to anyone yet.
	 */
	florists?: string[];
	quantity: number;
	/** What one costs, after any sale. */
	unitPrice: number;
	/** What one cost before the sale, when a sale lowered it. */
	originalUnitPrice?: number;
	/** The sale that lowered it, kept with the order. */
	sale?: LineSale;
	lineTotal: number;
	maxQuantity: number;
	/**
	 * Why this line can't be ordered as-is, if anything: `sold-out` is a
	 * bouquet style marked not available or sold out, `over-stock` more than
	 * one order (or what's left in stock) allows, `unavailable` a custom bouquet
	 * that can't be made as built.
	 */
	problem?: "sold-out" | "over-stock" | "unavailable";
	/** Shopper-facing reason, for `unavailable`. */
	problemText?: string;
}

export interface PricedCart {
	lines: PricedLine[];
	subtotal: number;
	deliveryFee: number;
	/** An order promo, e.g. ₱500 off a cadet's 10th order; already off `total`. */
	promo?: AppliedPromo;
	total: number;
	currency: string;
	itemCount: number;
}

/** Same-day delivery is free on every order. */
export const DELIVERY_FEE = 0;
const DEFAULT_CURRENCY = "PHP";

export function findVariant(
	catalog: Product[],
	productId: string,
	variantId: string,
): { product: Product; variant: ProductVariant } | undefined {
	const product = catalog.find((p) => p.id === productId);
	const variant = product?.variants.find((v) => v.id === variantId);
	return product && variant ? { product, variant } : undefined;
}

/**
 * Prices a bag from the catalog and the builder's settings, never from
 * client-supplied amounts. Shared by the cart drawer and the server-side
 * order handler so totals always agree. Lines for products that no longer
 * exist are dropped.
 */
export function priceCart(
	lines: CartLine[],
	catalog: Product[],
	custom?: CustomBouquetSettings,
	/** The sales live now; the best one for each bouquet lowers its price. */
	allSales: readonly PublicSale[] = [],
	/**
	 * How the order is paid, if chosen: sales for other payment methods don't
	 * apply, and none for a particular method do until it's chosen.
	 */
	method: PaymentMethod | null = null,
): PricedCart {
	const sales = allSales.filter((sale) => allowsMethod(sale, method));
	const priced: PricedLine[] = [];
	let currency = DEFAULT_CURRENCY;

	for (const line of lines) {
		if (line.productId === CUSTOM_PRODUCT_ID) {
			if (!line.custom || !custom) continue;
			priced.push(withSale(priceCustomLine(line, line.custom, custom), sales));
			continue;
		}
		const match = findVariant(catalog, line.productId, line.variantId);
		if (!match) continue;
		const { product, variant } = match;
		currency = product.currency;
		const unitPrice = getVariantPrice(product, variant);
		const maxQuantity = getMaxQuantity(variant);
		// Ready-made items have no flowers or wrapper to copy, even if some
		// are stored from before their category changed.
		const made = !product.readyMade;
		const wrapped = made && !product.unwrapped;
		const item: PricedLine = {
			productId: product.id,
			variantId: variant.id,
			title: product.title,
			arrangement: product.arrangement,
			...(product.categoryName ? { categoryName: product.categoryName } : {}),
			madeByFlorist: made,
			wrapped,
			cards: product.cards ?? made,
			colorName: variant.colorName,
			colorHex: variant.colorHex,
			colorHex2: variant.colorHex2,
			sku: variant.sku,
			image: variant.images[0],
			...(made ? { recipe: variant.recipe } : {}),
			...(wrapped && variant.wrapperColor
				? { wrapperColor: variant.wrapperColor }
				: {}),
			...(variant.details?.length
				? { details: variant.details.map((d) => ({ ...d })) }
				: {}),
			...(variant.preorder ? { preorder: true } : {}),
			...(variant.preorder && preorderReadyDate(variant)
				? { readyBy: preorderReadyDate(variant) }
				: {}),
			quantity: line.quantity,
			unitPrice,
			lineTotal: roundMoney(unitPrice * line.quantity),
			maxQuantity,
			problem:
				maxQuantity === 0
					? "sold-out"
					: line.quantity > maxQuantity
						? "over-stock"
						: undefined,
		};
		priced.push(withSale(item, sales));
	}

	const subtotal = roundMoney(priced.reduce((sum, l) => sum + l.lineTotal, 0));
	const deliveryFee = priced.length > 0 ? DELIVERY_FEE : 0;
	return {
		lines: priced,
		subtotal,
		deliveryFee,
		total: roundMoney(subtotal + deliveryFee),
		currency,
		itemCount: priced.reduce((sum, l) => sum + l.quantity, 0),
	};
}

/** Lowers a line's price by the best live sale that covers it, if any. */
function withSale(line: PricedLine, sales: readonly PublicSale[]): PricedLine {
	const best = bestSale(line.unitPrice, line, sales);
	if (!best) return line;
	return {
		...line,
		originalUnitPrice: best.original,
		unitPrice: best.price,
		sale: lineSale(best.sale),
		lineTotal: roundMoney(best.price * line.quantity),
	};
}

/** A built bouquet: made to order, limited by the wrappers and flowers left. */
function priceCustomLine(
	line: CartLine,
	design: CustomDesign,
	settings: CustomBouquetSettings,
): PricedLine {
	const priced = priceDesign(design, settings);
	const { unitPrice, wrapper, size, problem } = priced;
	const maxQuantity = Math.min(
		MAX_PER_ORDER,
		wrapper?.stock ?? MAX_PER_ORDER,
		priced.maxQuantity ?? MAX_PER_ORDER,
	);
	return {
		productId: CUSTOM_PRODUCT_ID,
		variantId: line.variantId,
		title: design.bills?.length ? "Money bouquet" : "Custom bouquet",
		colorName:
			[size?.name, wrapper && `${wrapper.name} wrapper`]
				.filter(Boolean)
				.join(", ") || "Custom",
		colorHex: wrapper?.colorHex,
		sku: "Custom",
		image: CUSTOM_IMAGE,
		recipe: design.items,
		wrapperColor: wrapper?.name,
		...(size ? { sizeName: size.name } : {}),
		custom: design,
		quantity: line.quantity,
		unitPrice,
		lineTotal: roundMoney(unitPrice * line.quantity),
		maxQuantity,
		problem: problem
			? "unavailable"
			: line.quantity > maxQuantity
				? "over-stock"
				: undefined,
		problemText: problem,
	};
}

/**
 * Coerces untrusted data (localStorage, request bodies) into valid cart lines:
 * drops malformed entries, merges duplicates and clamps quantities to 1–99.
 */
export function sanitizeCartLines(raw: unknown): CartLine[] {
	if (!Array.isArray(raw)) return [];
	const merged = new Map<string, CartLine>();
	for (const entry of raw) {
		if (typeof entry !== "object" || entry === null) continue;
		const source = entry as Record<string, unknown>;
		const { productId, quantity } = source;
		let { variantId } = source;
		if (typeof productId !== "string") continue;
		if (typeof quantity !== "number" || !Number.isFinite(quantity)) continue;
		let custom: CustomDesign | undefined;
		if (productId === CUSTOM_PRODUCT_ID) {
			custom = normalizeDesign(source.custom) ?? undefined;
			if (!custom) continue;
			// The id always follows the design, so it can't be spoofed.
			variantId = designKey(custom);
		}
		if (typeof variantId !== "string") continue;
		const qty = Math.floor(quantity);
		if (qty < 1) continue;
		const key = `${productId}::${variantId}`;
		const existing = merged.get(key);
		merged.set(key, {
			productId,
			variantId,
			quantity: Math.min(99, (existing?.quantity ?? 0) + qty),
			...(custom ? { custom } : {}),
		});
	}
	return [...merged.values()];
}

/** The cart with an order promo taken off its total (never below delivery). */
export function withPromo(
	cart: PricedCart,
	promo: AppliedPromo | undefined,
): PricedCart {
	if (!promo) return cart;
	const amount = Math.min(promo.amount, cart.subtotal);
	return {
		...cart,
		promo: { ...promo, amount },
		total: roundMoney(cart.subtotal - amount + cart.deliveryFee),
	};
}

export function roundMoney(amount: number) {
	return Math.round(amount * 100) / 100;
}
