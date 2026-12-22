import type { BouquetSize } from "~/lib/sizes";

/** One line of a bouquet's recipe, e.g. 12 × "Roses". */
export interface RecipeItem {
	flower: string;
	/** How many; absent only on orders placed when fillers came as one cluster. */
	count?: number;
	/** For flowers that come in colors, e.g. Roses · "Red". */
	color?: string;
	/** Filler (gypsophila, misty): in the bouquet but not in its flower count. */
	filler?: boolean;
}

/** What a bouquet photo shows, tagged by staff; "" for an untagged extra. */
export type PhotoTag = "front" | "side" | "top" | "size" | "";

/**
 * One style of a signature bouquet (a "theme" in the shop), e.g. Odette's
 * Pink. Called a variant in code, from when bouquets were products.
 */
export interface ProductVariant {
	/** URL-safe slug, also used as the `?theme=` search param value. */
	id: string;
	/** The bouquet's name, e.g. Odette. */
	sku: string;
	/** The style's name, e.g. Pink. */
	colorName: string;
	/** Solid swatch color. Ignored when `swatchImage` is provided. */
	colorHex?: string;
	/** Second color for two-color choices (e.g. red & white); the swatch splits. */
	colorHex2?: string;
	/** Optional textured swatch (e.g. a petal close-up). */
	swatchImage?: string;
	/** Overrides `Product.basePrice` when set. */
	price?: number;
	/**
	 * Can be ordered right now: marked available by staff and not sold out.
	 * Other styles still show in the shop but can't go in the bag.
	 */
	inStock: boolean;
	/**
	 * Sold as a pre-order right now: its ready-made bouquets ran out (or it
	 * had none) and staff take pre-orders for it.
	 */
	preorder?: boolean;
	/**
	 * How many are left to sell right now: ready-made bouquets, or pre-order
	 * slots when `preorder`. Absent for no limit.
	 */
	stock?: number;
	/** Pre-orders are ready this many days after they're placed… */
	readyInDays?: number;
	/** …or on this date, `YYYY-MM-DD` (for a batch of flowers, say). */
	readyOn?: string;
	/** Gallery images specific to this color, in display order. */
	images: string[];
	/** What each image shows, by position; missing tags fall back by position. */
	imageTags?: PhotoTag[];
	/** A line staff wrote about each image, by position; "" or missing for none. */
	imageCaptions?: string[];
	/**
	 * What goes into this style: its own flowers if it has them, otherwise the
	 * bouquet's. The stem count is the sum.
	 */
	recipe: RecipeItem[];
	/** The bouquet's size (see the size guide); empty if not set. */
	size?: BouquetSize | "";
	/**
	 * The wrapper's name, e.g. "Kraft brown", or the names of several used
	 * together, e.g. "2T Red Gold + Cream"; empty if not set.
	 */
	wrapperColor: string;
	/** Backgrounds were AI-enhanced, so the shop shows a note under the photos. */
	aiPhotos?: boolean;
	/**
	 * What the style says about itself, in its category's order, e.g.
	 * Pieces · 179. Only filled-in ones; missing when there are none.
	 */
	details?: ProductDetail[];
}

/** One of a style's details, e.g. Pieces · 179. */
export interface ProductDetail {
	label: string;
	value: string;
}

/** Something shoppers should know before ordering, e.g. a wrapper change. */
export interface BouquetNotice {
	/** The notice as a picture; empty if it's words only. */
	image: string;
	/** What it says; empty if the picture says it all. */
	text: string;
}

/** Something the shop sells (a bouquet, a corsage, a Lego flower set), with its styles. */
export interface Product {
	/** Never changes: orders and carts point at it. */
	id: string;
	/** Its shop link, /products/<slug>, from its name; old ones redirect. */
	slug: string;
	/** The bouquet's name, a girl's name. */
	title: string;
	description: string;
	/** The cheapest style. */
	basePrice: number;
	currency: string;
	/** Its category's id from Admin → Categories, e.g. "corsage". */
	arrangement: string;
	/** Its category's name, e.g. "Lego flower"; missing on older copies. */
	categoryName?: string;
	/**
	 * A ready-made item from stock (Lego flowers, stuffed toys): no flowers,
	 * no wrapper, and no florist makes it.
	 */
	readyMade?: boolean;
	/** Made by the florists but never wrapped, like a corsage. */
	unwrapped?: boolean;
	/**
	 * Shoppers can add a dedication card and a note to each one. Missing on
	 * older copies: then only what florists make takes them.
	 */
	cards?: boolean;
	/**
	 * What shoppers choose between, e.g. "Color" or "Size"; older copies
	 * leave it out, meaning "Theme".
	 */
	optionName?: string;
	/** One of its type's sizes, e.g. Petite; empty if not set. */
	size: BouquetSize | "";
	variants: ProductVariant[];
	/** Shown when shoppers open its page; missing when there's none. */
	notice?: BouquetNotice;
}

/** What staff see and edit; the shop only ever receives `Product`. */
export interface AdminVariant extends ProductVariant {
	/** Staff switch: unavailable styles show in the shop but can't be ordered. */
	isAvailable: boolean;
	/** Ready-made bouquets left; absent when made to order, with no limit. */
	readyStock?: number;
	/** Once ready-made ones run out, it's sold as a pre-order. */
	takesPreorders: boolean;
	/** Pre-orders still taken; absent for no limit. */
	preorderSlots?: number;
	/**
	 * The wrappers from Admin → Wrappers, all used together, in order;
	 * `wrapperColor` is their names joined with `WRAPPER_JOIN`.
	 */
	wrapperIds: string[];
	/** `recipe` is this style's own, rather than the bouquet's default. */
	hasOwnRecipe: boolean;
	/** Every detail stored, by label, including ones left blank in the shop. */
	detailValues: Record<string, string>;
}

export interface AdminProduct extends Omit<Product, "variants" | "notice"> {
	/** Kept while switched off, so staff can turn it back on. */
	notice: BouquetNotice & { enabled: boolean };
	isVisible: boolean;
	/** Cards & notes as staff set them; null follows the category. */
	cardsSetting: boolean | null;
	/** What shoppers choose between as staff named it; null for the usual. */
	optionSetting: string | null;
	/** When the bouquet was added, ISO 8601; admin only. */
	createdAt: string;
	/** The default recipe, for styles without their own. */
	recipe: RecipeItem[];
	variants: AdminVariant[];
}
