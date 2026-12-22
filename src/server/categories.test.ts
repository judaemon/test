import { beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { lineHasWrapper, lineMadeByFlorist } from "~/lib/arrangements";

/**
 * Categories beyond flowers (Lego flowers, stuffed toys), and what an order
 * keeps of them. Runs the real database code, on a throwaway database.
 */
process.env.DATABASE_PATH = join(
	mkdtempSync(join(tmpdir(), "oraia-test-")),
	"test.sqlite",
);

let db: typeof import("./db");
let types: typeof import("./arrangement-types-repo");
let catalog: typeof import("./catalog-repo");
let orders: typeof import("./orders-repo");
let pricing: typeof import("~/lib/pricing");
let sync: typeof import("./order-recipe-sync");

const DETAILS = {
	firstName: "Test",
	lastName: "Shopper",
	fullName: "Test Shopper",
	company: "",
	serialNumber: "",
	className: "Civilian",
	email: "shopper@example.com",
	notes: "",
	addDedication: false,
	dedicationFor: "",
	dedicationMessage: "",
};

const ROSES = { flower: "Roses", color: "Red", count: 12 };

const addCategory = (
	name: string,
	kind: "made" | "ready",
	detailFields: string[] = [],
) =>
	types.saveArrangementType(null, {
		name,
		pluralName: `${name}s`,
		description: "",
		kind,
		hasWrapper: true,
		detailFields: detailFields.map((label) => ({ label })),
	});

const style = (
	colorName: string,
	details: Record<string, string> = {},
	extra: Partial<{ recipe: (typeof ROSES)[]; wrapperIds: string[] }> = {},
) => ({
	colorName,
	colorHex: "#ffffff",
	price: 899,
	isAvailable: true,
	readyStock: 5,
	images: ["/images/x.jpg"],
	recipe: [],
	wrapperIds: [] as string[],
	details,
	...extra,
});

const place = (productId: string, variantId: string) =>
	orders.createOrder({
		id: crypto.randomUUID(),
		details: DETAILS,
		cart: pricing.priceCart(
			[{ productId, variantId, quantity: 1 }],
			catalog.listPublicProducts(),
		),
		payment: { method: "gcash", status: "on_hold" },
	});

beforeAll(async () => {
	expect(process.env.DATABASE_PATH).toContain("oraia-test-");
	db = await import("./db");
	types = await import("./arrangement-types-repo");
	catalog = await import("./catalog-repo");
	orders = await import("./orders-repo");
	pricing = await import("~/lib/pricing");
	sync = await import("./order-recipe-sync");
	db.getDb();
});

describe("categories", () => {
	test("start as they were: bouquets wrapped, worn pieces not", () => {
		const byId = new Map(types.listArrangementTypes().map((t) => [t.id, t]));
		expect(byId.get("bouquet")).toMatchObject({
			kind: "made",
			hasWrapper: true,
		});
		expect(byId.get("corsage")).toMatchObject({
			kind: "made",
			hasWrapper: false,
		});
		expect(byId.get("boutonniere")?.hasWrapper).toBe(false);
	});

	test("ready-made ones are never wrapped", () => {
		const id = addCategory("Plush", "ready");
		expect(types.getArrangementType(id)?.hasWrapper).toBe(false);
	});

	test("renaming a detail carries every style's value over", () => {
		const id = addCategory("Brick flower", "ready", ["Pcs", "Code"]);
		const productId = catalog.saveProduct(null, {
			title: "Brick sunflower",
			description: "",
			arrangement: id,
			size: "",
			isVisible: true,
			recipe: [],
			variants: [style("Yellow", { Pcs: "179", Code: "K591" })],
		});
		types.saveArrangementType(id, {
			name: "Brick flower",
			pluralName: "Brick flowers",
			description: "",
			kind: "ready",
			hasWrapper: false,
			// Renamed, and the two swapped places.
			detailFields: [
				{ label: "Item code", was: "Code" },
				{ label: "Pieces", was: "Pcs" },
			],
		});
		const variant = catalog.getAdminProduct(productId)?.variants[0];
		expect(variant?.details).toEqual([
			{ label: "Item code", value: "K591" },
			{ label: "Pieces", value: "179" },
		]);
	});

	test("a detail taken off stays stored, and comes back when asked for again", () => {
		const id = addCategory("Dome", "ready", ["Height"]);
		const productId = catalog.saveProduct(null, {
			title: "Eternal rose dome",
			description: "",
			arrangement: id,
			size: "",
			isVisible: true,
			recipe: [],
			variants: [style("Red", { Height: "20 cm" })],
		});
		const save = (detailFields: string[]) =>
			types.saveArrangementType(id, {
				name: "Dome",
				pluralName: "Domes",
				description: "",
				kind: "ready",
				hasWrapper: false,
				detailFields: detailFields.map((label) => ({ label, was: label })),
			});
		save([]);
		expect(
			catalog.getAdminProduct(productId)?.variants[0]?.details,
		).toBeUndefined();
		save(["Height"]);
		expect(catalog.getAdminProduct(productId)?.variants[0]?.details).toEqual([
			{ label: "Height", value: "20 cm" },
		]);
	});

	test("a category with products can't be deleted", () => {
		const id = addCategory("Keepsake", "ready");
		catalog.saveProduct(null, {
			title: "Keepsake box",
			description: "",
			arrangement: id,
			size: "",
			isVisible: true,
			recipe: [],
			variants: [style("Pink")],
		});
		expect(() => types.deleteArrangementType(id)).toThrow("in this category");
	});
});

describe("what an order keeps", () => {
	test("a ready-made item: its details and category, no florist or wrapper", () => {
		const id = addCategory("Lego flower", "ready", ["Pieces", "Item code"]);
		const productId = catalog.saveProduct(null, {
			title: "Sunflower Lego bouquet",
			description: "",
			arrangement: id,
			size: "",
			isVisible: true,
			recipe: [],
			variants: [style("Yellow", { Pieces: "179", "Item code": "K591" })],
		});
		const order = place(productId, "yellow");
		const line = order.lines[0];
		expect(line).toMatchObject({
			title: "Sunflower Lego bouquet",
			colorName: "Yellow",
			categoryName: "Lego flower",
			madeByFlorist: false,
			wrapped: false,
			unitPrice: 899,
			image: "/images/x.jpg",
			details: [
				{ label: "Pieces", value: "179" },
				{ label: "Item code", value: "K591" },
			],
		});
		expect(line?.recipe).toBeUndefined();
		expect(line?.wrapperColor).toBeUndefined();
	});

	test("stays as ordered when the product, its category and price change", () => {
		const id = addCategory("Bear", "ready", ["Height"]);
		const productId = catalog.saveProduct(null, {
			title: "Cuddle bear",
			description: "",
			arrangement: id,
			size: "",
			isVisible: true,
			recipe: [],
			variants: [style("Brown", { Height: "30 cm" })],
		});
		const order = place(productId, "brown");
		// The owner renames everything, reprices it, then changes its kind.
		catalog.saveProduct(productId, {
			title: "Big cuddle bear",
			description: "",
			arrangement: id,
			size: "",
			isVisible: true,
			recipe: [],
			variants: [
				{ ...style("Brown", { Height: "45 cm" }), id: "brown", price: 1299 },
			],
		});
		types.saveArrangementType(id, {
			name: "Teddy",
			pluralName: "Teddies",
			description: "",
			kind: "made",
			hasWrapper: true,
			detailFields: [{ label: "Size", was: "Height" }],
		});
		const kept = orders.getOrderById(order.id)?.lines[0];
		expect(kept).toMatchObject({
			title: "Cuddle bear",
			categoryName: "Bear",
			unitPrice: 899,
			madeByFlorist: false,
			details: [{ label: "Height", value: "30 cm" }],
		});
		expect(lineMadeByFlorist(kept ?? {})).toBe(false);
	});

	test("stays when the product is deleted", () => {
		const id = addCategory("Charm", "ready", ["Material"]);
		const productId = catalog.saveProduct(null, {
			title: "Lucky charm",
			description: "",
			arrangement: id,
			size: "",
			isVisible: true,
			recipe: [],
			variants: [style("Gold", { Material: "Brass" })],
		});
		const order = place(productId, "gold");
		catalog.deleteProduct(productId);
		expect(orders.getOrderById(order.id)?.lines[0]).toMatchObject({
			title: "Lucky charm",
			image: "/images/x.jpg",
			details: [{ label: "Material", value: "Brass" }],
		});
	});

	test("flowers kept from before it was ready-made never reach orders", () => {
		const id = addCategory("Wreath", "made");
		const productId = catalog.saveProduct(null, {
			title: "Winter wreath",
			description: "",
			arrangement: id,
			size: "",
			isVisible: true,
			recipe: [ROSES],
			variants: [style("Green")],
		});
		types.saveArrangementType(id, {
			name: "Wreath",
			pluralName: "Wreaths",
			description: "",
			kind: "ready",
			hasWrapper: false,
			detailFields: [],
		});
		// Still stored, for if it changes back…
		expect(catalog.getAdminProduct(productId)?.recipe).toEqual([ROSES]);
		// …but not shown or ordered.
		const shown = catalog.listPublicProducts().find((p) => p.id === productId);
		expect(shown?.variants[0]?.recipe).toEqual([]);
		const order = place(productId, "green");
		expect(order.lines[0]?.recipe).toBeUndefined();
		// Nor added afterwards by the flowers catching up on open orders.
		sync.syncOrderRecipesFromCatalog(
			{ type: "system", name: "Test" } as never,
			[productId],
		);
		expect(orders.getOrderById(order.id)?.lines[0]?.recipe).toBeUndefined();
	});

	test("bouquets still go to florists, wrapped", () => {
		const bouquet = catalog
			.listPublicProducts()
			.find((p) => p.arrangement === "bouquet");
		if (!bouquet) throw new Error("The starter catalog needs a bouquet.");
		const variant = bouquet.variants[0];
		db.getDb()
			.query(
				"UPDATE bouquet_styles SET is_available = 1, stock_quantity = NULL WHERE bouquet_id = $id",
			)
			.run({ id: bouquet.id });
		const line = place(bouquet.id, variant?.id ?? "").lines[0];
		expect(line).toMatchObject({ madeByFlorist: true, wrapped: true });
	});
});

describe("older orders, from before categories", () => {
	test("are made by florists, and wrapped unless worn", () => {
		expect(lineMadeByFlorist({})).toBe(true);
		expect(lineHasWrapper({ arrangement: "bouquet" })).toBe(true);
		expect(lineHasWrapper({})).toBe(true);
		expect(lineHasWrapper({ arrangement: "corsage" })).toBe(false);
		expect(lineHasWrapper({ arrangement: "boutonniere" })).toBe(false);
	});

	test("new orders go by what they saved, whatever the category's id", () => {
		expect(lineHasWrapper({ arrangement: "corsage", wrapped: true })).toBe(
			true,
		);
		expect(lineHasWrapper({ madeByFlorist: false })).toBe(false);
	});
});
