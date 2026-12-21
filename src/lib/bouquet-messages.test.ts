import { describe, expect, test } from "bun:test";

import { dropNewCards } from "./bouquet-messages";
import type { PricedLine } from "./pricing";

const line = (messages: PricedLine["messages"]) =>
	({ productId: "p", variantId: "v", quantity: 2, messages }) as PricedLine;

describe("dropNewCards", () => {
	test("drops cards and keeps notes", () => {
		const [out] = dropNewCards([
			line([
				{ to: "Ana", message: "Hi", note: "Pink ribbon" },
				{ to: "", message: "Hello", note: "" },
			]),
		]);
		expect(out.messages).toEqual([
			{ to: "", message: "", note: "Pink ribbon" },
			{ to: "", message: "", note: "" },
		]);
	});

	test("a line left with nothing loses its messages", () => {
		const [out] = dropNewCards([line([{ to: "", message: "Hi", note: "" }])]);
		expect(out.messages).toBeUndefined();
	});

	test("cards already on the order stay", () => {
		const kept = { to: "Ana", message: "Hi", note: "" };
		const [out] = dropNewCards(
			[line([kept, { to: "Ben", message: "New", note: "" }])],
			[kept],
		);
		expect(out.messages).toEqual([kept, { to: "", message: "", note: "" }]);
	});
});
