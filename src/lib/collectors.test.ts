import { describe, expect, test } from "bun:test";

import {
	accountNameProblem,
	collectorEmail,
	collectorPasswordProblem,
	generateCollectorPassword,
	isCollectorEmail,
} from "./collectors";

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

describe("collector passwords", () => {
	const about = {
		accountName: "alfasupshop2030",
		company: "Alfa",
		eventName: "Supshop 2030",
	};

	test("can't be guessed from the company, event or account name", () => {
		expect(collectorPasswordProblem("AlfaSupshop2030", about)).toBeDefined();
		expect(collectorPasswordProblem("Supshop2030-Alfa!", about)).toBeDefined();
		expect(collectorPasswordProblem("xxalfasupshop2030", about)).toBeDefined();
		expect(collectorPasswordProblem("supshop2030", about)).toBeDefined();
		expect(collectorPasswordProblem("short", about)).toBeDefined();
	});

	test("generated ones pass and differ", () => {
		const one = generateCollectorPassword();
		const two = generateCollectorPassword();
		expect(one).not.toBe(two);
		expect(one).toMatch(/^[a-z]{4}-[2-9]{4}-[a-z]{4}$/);
		expect(collectorPasswordProblem(one, about)).toBeUndefined();
	});

	test("only the made-up domain counts as a collector email", () => {
		expect(isCollectorEmail("x@collectors.oraia.invalid")).toBe(true);
		expect(isCollectorEmail(" X@Collectors.Oraia.Invalid ")).toBe(true);
		expect(isCollectorEmail("x@gmail.com")).toBe(false);
	});
});
