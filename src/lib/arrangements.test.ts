import { describe, expect, test } from "bun:test";

import {
	optionExample,
	optionIsColor,
	productOptionName,
} from "./arrangements";

describe("productOptionName", () => {
	const ready = { kind: "ready" as const };
	const made = { kind: "made" as const };

	test("flowers always say Theme", () => {
		expect(productOptionName(null, made)).toBe("Theme");
		expect(productOptionName("Size", made)).toBe("Theme");
		expect(productOptionName(null, undefined)).toBe("Theme");
	});

	test("ready-made items use their name, or Color", () => {
		expect(productOptionName(null, ready)).toBe("Color");
		expect(productOptionName("  ", ready)).toBe("Color");
		expect(productOptionName(" Flavor ", ready)).toBe("Flavor");
		expect(productOptionName("scent", ready)).toBe("Scent");
	});
});

describe("optionIsColor", () => {
	test("colors and themes show dots", () => {
		for (const name of [undefined, "", "Color", "colour", "Colors", "Theme"])
			expect(optionIsColor(name)).toBe(true);
	});

	test("anything else shows named buttons", () => {
		for (const name of ["Size", "Flavor", "Design", "Color size", "Scent"])
			expect(optionIsColor(name)).toBe(false);
	});
});

test("optionExample gives a hint for the usual names only", () => {
	expect(optionExample("Size")).toBe("Small");
	expect(optionExample(" flavor ")).toBe("Chocolate");
	expect(optionExample("Scent")).toBe("");
});
