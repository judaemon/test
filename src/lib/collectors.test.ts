import { describe, expect, test } from "bun:test";

import { accountNameProblem, collectorEmail } from "./collectors";

describe("collector account names", () => {
	test("capitals and edge spaces don't matter", () => {
		expect(collectorEmail("  SupShop2030 ")).toBe(
			"supshop2030@collectors.oraia.invalid",
		);
		expect(accountNameProblem("AlfaSupshop2030")).toBeUndefined();
	});

	test("spaces, symbols and short names are refused", () => {
		expect(accountNameProblem("alfa supshop")).toBeDefined();
		expect(accountNameProblem("alfa@shop")).toBeDefined();
		expect(accountNameProblem("ab")).toBeDefined();
		expect(accountNameProblem("-alfa")).toBeDefined();
	});
});
