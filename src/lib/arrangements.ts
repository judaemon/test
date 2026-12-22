import type { BouquetSizeInfo } from "~/lib/sizes";

/**
 * What a category's products are: `made` by the florists from flowers
 * (bouquets, corsages), or `ready`-made items from stock (Lego flowers,
 * eternal flowers, stuffed toys) with no flowers, wrapper or florist.
 */
export type CategoryKind = "made" | "ready";

/**
 * A category of product from Admin → Categories, e.g. Corsage or Lego
 * flowers. Called an arrangement type in code, from when all were floral.
 */
export interface ArrangementTypeInfo {
	id: string;
	/** e.g. "Corsage". */
	name: string;
	/** e.g. "Corsages", for the shop's tabs. */
	pluralName: string;
	/** e.g. "A wearable floral piece worn on the wrist." */
	description: string;
	kind: CategoryKind;
	/** Made products only: each style has wrappers to make. */
	hasWrapper: boolean;
	/** What each style says about itself, e.g. ["Pieces", "Item code"]. */
	detailFields: string[];
}

/** Longest a detail's label or value can be, and how many a category can ask for. */
export const DETAIL_LABEL_MAX = 30;
export const DETAIL_VALUE_MAX = 60;
export const DETAIL_FIELDS_MAX = 8;

/** Ready-made items' names say what they are, so they get more room than a bouquet's. */
export const READY_NAME_MAX = 50;

/** Arrangement types that are never wrapped: for orders placed before categories said so. */
const LEGACY_WRAPPERLESS: readonly string[] = ["corsage", "boutonniere"];

/** Given to arrangements and sizes when nothing says otherwise. */
export const DEFAULT_ARRANGEMENT = "bouquet";

export function findArrangementType(
	types: readonly ArrangementTypeInfo[],
	id: string | undefined,
) {
	return id ? types.find((type) => type.id === id) : undefined;
}

/** The shop's own categories, common nouns that read lower case mid-sentence. */
const BUILT_IN = ["bouquet", "corsage", "boutonniere"];

/**
 * A category's name to use mid-sentence: "bouquet" for the shop's own, but
 * an owner's name as typed, since it may be a brand ("Lego flower").
 */
export function categoryNoun(
	type: Pick<ArrangementTypeInfo, "id" | "name" | "pluralName"> | undefined,
	plural = false,
) {
	if (!type) return undefined;
	const name = plural ? type.pluralName : type.name;
	return BUILT_IN.includes(type.id) ? name.toLowerCase() : name;
}

/**
 * Whether a product takes a dedication card and note: as staff set it, or by
 * its category: flowers do, ready-made items (toys, Lego, food) don't.
 */
export const productTakesCards = (
	setting: boolean | null | undefined,
	type: Pick<ArrangementTypeInfo, "kind"> | undefined,
) => setting ?? type?.kind !== "ready";

/**
 * Whether an ordered item takes a card and note, as it did when ordered.
 * Older lines didn't say: then what florists make does.
 */
export const lineTakesCards = (line: {
	cards?: boolean;
	madeByFlorist?: boolean;
}) => line.cards ?? lineMadeByFlorist(line);

/** What shoppers can be asked to choose for a ready-made item. */
export const OPTION_NAMES = ["Color", "Size", "Design", "Flavor"] as const;
/** The longest name staff can give that choice, e.g. "Scent". */
export const OPTION_NAME_MAX = 20;

/**
 * What shoppers choose between on a product's page: "Theme" for what the
 * florists make, else what staff named it ("Size", "Flavor"), or "Color".
 */
export const productOptionName = (
	setting: string | null | undefined,
	type: Pick<ArrangementTypeInfo, "kind"> | undefined,
) => {
	if (type?.kind !== "ready") return "Theme";
	const name = setting?.trim() || "Color";
	// "scent" typed in lowercase still reads as a label: "Scent: Lavender".
	return name.charAt(0).toUpperCase() + name.slice(1);
};

/** Choices of a color show as color dots; any other as named buttons. */
export const optionIsColor = (name: string | undefined) =>
	!name || /^(colou?rs?|themes?)$/i.test(name.trim());

/** An example choice for each kind, for the name field's hint. */
export const optionExample = (name: string) =>
	({ color: "Pink", size: "Small", design: "Bear", flavor: "Chocolate" })[
		name.trim().toLowerCase()
	] ?? "";

/** Whether products of this category have a wrapper to make. */
export const categoryHasWrapper = (
	type: Pick<ArrangementTypeInfo, "kind" | "hasWrapper"> | undefined,
) => (type ? type.kind === "made" && type.hasWrapper : true);

/** The sizes an arrangement of this type can have (Admin → Sizes). */
export const sizesForType = <T extends Pick<BouquetSizeInfo, "arrangement">>(
	sizes: readonly T[],
	type: string,
) => sizes.filter((size) => size.arrangement === type);

/** What an order line kept of its category when it was ordered. */
interface LineCategory {
	arrangement?: string;
	madeByFlorist?: boolean;
	wrapped?: boolean;
}

/**
 * Whether a florist makes this line, as it was when ordered: ready-made
 * items are picked from stock. Orders from before categories are all made.
 */
export const lineMadeByFlorist = (line: LineCategory) =>
	line.madeByFlorist !== false;

/** Whether this line has a wrapper to make, as it was when ordered. */
export const lineHasWrapper = (line: LineCategory) =>
	line.wrapped ??
	(lineMadeByFlorist(line) &&
		!LEGACY_WRAPPERLESS.includes(line.arrangement ?? ""));

/**
 * A style's details in its category's order, leaving out blanks and any the
 * category no longer asks for.
 */
export function orderedDetails(
	fields: readonly string[],
	values: Readonly<Record<string, string>>,
) {
	return fields.flatMap((label) => {
		const value = values[label]?.trim();
		return value ? [{ label, value }] : [];
	});
}
