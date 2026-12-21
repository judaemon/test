import { createServerFn } from "@tanstack/solid-start";

import { requirePermission } from "./admin-auth";
import {
	dedicationCardsOn,
	setDedicationCardsOn,
} from "./dedication-cards-repo";
import { asRecord } from "./validate";

/** Public: whether checkout and order edits offer dedication cards. */
export const getDedicationCardsFn = createServerFn({ method: "GET" }).handler(
	(): boolean => dedicationCardsOn(),
);

/** Admin → Shop: turns dedication cards at checkout on or off. */
export const setDedicationCardsFn = createServerFn({ method: "POST" })
	.validator((input: unknown) => asRecord(input).on === true)
	.handler(async ({ data }) => {
		await requirePermission("shop.manage");
		return setDedicationCardsOn(data);
	});
