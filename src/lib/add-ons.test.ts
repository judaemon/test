import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";

import { countPairs, togetherWith } from "~/server/bought-together-repo";
import type { Product, ProductVariant } from "~/types/product";
import { suggestAddOns } from "./add-ons";

const variant = (
	id: string,
	extra: Partial<ProductVariant> = {},
): ProductVariant => ({
	id,
	sku: id,
	colorName: id,
	inStock: true,
	images: [],
	recipe: [],
	wrapperColor: "",
	...extra,
});

const product = (
	id: string,
	arrangement: string,
	basePrice: number,
	variants = [variant(`${id}-v`)],
): Product => ({
	id,
	slug: id,
	title: id,
	description: "",
	basePrice,
	currency: "PHP",
	arrangement,
	size: "",
	variants,
});

const CATALOG = [
	product("odette", "bouquet", 1500),
	product("bianca", "bouquet", 900),
	product("clara", "bouquet", 1200),
	product("teddy", "stuffed-toy", 450),
	product("bunny", "stuffed-toy", 350),
	product("kitty", "stuffed-toy", 300),
	product("sunflower-lego", "lego-flower", 800),
	product("corsage-a", "corsage", 600),
];

const ids = (
	bag: string[],
	together?: Record<string, number>,
	limit?: number,
) =>
	suggestAddOns(
		bag.map((productId) => ({ productId })),
		CATALOG,
		together,
		limit,
	).map((item) => item.product.id);

describe("checkout suggestions", () => {
	test("a bouquet in the bag: other kinds first, cheapest first, two per kind", () => {
		expect(ids(["odette"])).toEqual([
			"kitty",
			"bunny",
			"corsage-a",
			"sunflower-lego",
		]);
	});

	test("often ordered together comes first, even from the same kind", () => {
		const picked = suggestAddOns([{ productId: "odette" }], CATALOG, {
			clara: 3,
		});
		expect(picked[0]).toMatchObject({
			product: { id: "clara" },
			why: "together",
		});
		expect(picked.slice(1).every((item) => item.why === "pairs")).toBe(true);
	});

	test("one-off pairs don't count as often ordered together", () => {
		const picked = suggestAddOns([{ productId: "odette" }], CATALOG, {
			clara: 1,
		});
		expect(picked.map((item) => item.product.id)).not.toContain("clara");
	});

	test("never what's in the bag, sold out, or a built bouquet", () => {
		const catalog = [
			...CATALOG,
			product("gone", "candle", 50, [variant("g", { inStock: false })]),
			product("_custom", "custom", 10),
		];
		const picked = suggestAddOns(
			[{ productId: "odette" }, { productId: "kitty" }],
			catalog,
		).map((item) => item.product.id);
		expect(picked).not.toContain("odette");
		expect(picked).not.toContain("kitty");
		expect(picked).not.toContain("gone");
		expect(picked).not.toContain("_custom");
	});

	test("a toy in the bag suggests flowers", () => {
		expect(ids(["teddy"], {}, 2)).toEqual(["corsage-a", "sunflower-lego"]);
		expect(ids(["teddy", "corsage-a", "sunflower-lego"], {}, 1)).toEqual([
			"bianca",
		]);
	});

	test("a built bouquet counts as a bouquet", () => {
		expect(ids(["_custom"], {}, 8)).toEqual([
			"kitty",
			"bunny",
			"corsage-a",
			"sunflower-lego",
			"bianca",
			"clara",
			"teddy",
			"odette",
		]);
	});

	test("once the bag has a toy, the rest of the row stays varied", () => {
		const catalog = [
			product("odette", "bouquet", 1500),
			product("carla", "corsage", 100),
			product("laura", "corsage", 100),
			product("linda", "corsage", 100),
			product("bunny", "stuffed-toy", 350),
			product("bear", "stuffed-toy", 450),
		];
		const picked = suggestAddOns(
			[{ productId: "odette" }, { productId: "bunny" }],
			catalog,
		).map((item) => item.product.id);
		expect(picked).toEqual(["carla", "laura", "bear", "linda"]);
	});

	test("offers the cheapest style that can be ordered", () => {
		const catalog = [
			product("odette", "bouquet", 1500),
			product("lego", "lego-flower", 800, [
				variant("big", { price: 900 }),
				variant("small", { price: 500, inStock: false }),
				variant("mid", { price: 700 }),
			]),
		];
		const [first] = suggestAddOns([{ productId: "odette" }], catalog);
		expect(first.variant.id).toBe("mid");
	});

	test("fills up from one kind when there's nothing else", () => {
		expect(ids(["odette"], {}, 4).length).toBe(4);
		const bouquetsOnly = CATALOG.filter((p) => p.arrangement === "bouquet");
		expect(
			suggestAddOns([{ productId: "odette" }], bouquetsOnly).map(
				(item) => item.product.id,
			),
		).toEqual(["bianca", "clara"]);
	});
});

describe("ordered together", () => {
	const db = new Database(":memory:");
	db.run(
		"CREATE TABLE orders (id TEXT, stage TEXT, is_test INTEGER, lines TEXT)",
	);
	const order = (id: string, products: string[], stage = "new", isTest = 0) =>
		db.run("INSERT INTO orders VALUES (?, ?, ?, ?)", [
			id,
			stage,
			isTest,
			JSON.stringify(products.map((productId) => ({ productId }))),
		]);
	order("1", ["odette", "teddy"]);
	order("2", ["odette", "teddy", "teddy"]);
	order("3", ["odette", "bunny"]);
	order("4", ["odette", "bunny"], "cancelled");
	order("5", ["odette", "bunny"], "new", 1);
	order("6", ["bianca", "teddy", "_custom"]);
	order("7", ["bianca", "_custom"]);

	test("counts real orders only, each order once", () => {
		const pairs = countPairs(db);
		expect(pairs.get("odette")?.get("teddy")).toBe(2);
		expect(pairs.get("teddy")?.get("odette")).toBe(2);
		expect(pairs.get("odette")?.get("bunny")).toBe(1);
		expect(pairs.get("bianca")?.has("_custom")).toBe(false);
	});

	test("a bag gets pairs seen at least twice, not what it already has", () => {
		const pairs = countPairs(db);
		expect(togetherWith(pairs, ["odette"])).toEqual({ teddy: 2 });
		expect(togetherWith(pairs, ["odette", "teddy"])).toEqual({});
		expect(togetherWith(pairs, ["nobody"])).toEqual({});
	});
});
