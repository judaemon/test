import { createServerFn } from "@tanstack/solid-start";

import { currentPairs, togetherWith } from "./bought-together-repo";

/** For checkout's suggestions: what shoppers often ordered with this bag. */
export const getBoughtTogether = createServerFn({ method: "GET" })
	.validator((ids: unknown) => {
		if (!Array.isArray(ids)) throw new Error("Invalid bag");
		return ids
			.filter((id): id is string => typeof id === "string")
			.slice(0, 30)
			.map((id) => id.slice(0, 80));
	})
	.handler(async ({ data }) => togetherWith(currentPairs(), data));
