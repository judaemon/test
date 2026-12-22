import { describe, expect, test } from "bun:test";

import type { Product } from "~/types/product";
import { relatedBouquets } from "./shop-filters";

const product = (id: string, arrangement: string, flower = ""): Product => ({
	id,
	slug: id,
	title: id,
	description: "",
	basePrice: 500,
	currency: "PHP",
	arrangement,
	size: "",
	variants: [
		{
			id: `${id}-v`,
			sku: id,
			colorName: "Pink",
			inStock: true,
			images: [],
			recipe: flower ? [{ flower, color: "Red", count: 6 }] : [],
			wrapperColor: "",
		},
	],
});

describe("you may also like", () => {
	const catalog = [
		product("bear", "stuffed-toy"),
		product("odette", "bouquet", "Roses"),
		product("lego", "lego-flower"),
		product("bianca", "bouquet", "Tulips"),
		product("bunny", "stuffed-toy"),
	];

	test("a bouquet shows bouquets first, then the rest", () => {
		const ids = relatedBouquets(catalog[1], catalog).map((r) => r.product.id);
		expect(ids.slice(0, 1)).toEqual(["bianca"]);
		expect(ids).toHaveLength(4);
	});

	test("a toy shows toys first", () => {
		const ids = relatedBouquets(catalog[0], catalog).map((r) => r.product.id);
		expect(ids[0]).toBe("bunny");
	});
});
