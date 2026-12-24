import { describe, expect, test } from "bun:test";

import { orderCompaniesOf, seesCompany } from "./permissions";

const role = (
	permissions: Parameters<typeof orderCompaniesOf>[0][number]["permissions"],
	companies: string[] = [],
	isOwner = false,
) => ({ isOwner, permissions, companies });

describe("orderCompaniesOf", () => {
	test("a company-kept order role keeps someone to that company", () => {
		expect(orderCompaniesOf([role(["orders.view"], ["Alfa"])])).toEqual([
			"Alfa",
		]);
	});

	test("roles that don't reach orders don't open up every company", () => {
		expect(
			orderCompaniesOf([
				role(["orders.view"], ["Alfa"]),
				role(["catalog.view"]),
			]),
		).toEqual(["Alfa"]);
	});

	test("an order role for every company wins", () => {
		expect(
			orderCompaniesOf([
				role(["orders.view"], ["Alfa"]),
				role(["orders.view"]),
			]),
		).toBeNull();
	});

	test("company-kept roles add up", () => {
		expect(
			orderCompaniesOf([
				role(["orders.view"], ["Alfa"]),
				role(["cards.print"], ["Bravo"]),
			]),
		).toEqual(["Alfa", "Bravo"]);
	});

	test("owners see every company", () => {
		expect(
			orderCompaniesOf([role(["orders.view"], ["Alfa"]), role([], [], true)]),
		).toBeNull();
	});

	test("seesCompany", () => {
		expect(seesCompany(null, "Bravo")).toBe(true);
		expect(seesCompany(["Alfa"], "Alfa")).toBe(true);
		expect(seesCompany(["Alfa"], "Bravo")).toBe(false);
		expect(seesCompany(["Alfa"], "")).toBe(false);
	});
});
