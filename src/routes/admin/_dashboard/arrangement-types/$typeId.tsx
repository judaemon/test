import { createFileRoute, redirect } from "@tanstack/solid-router";

// Old address, kept so bookmarks still work.
export const Route = createFileRoute(
	"/admin/_dashboard/arrangement-types/$typeId",
)({
	beforeLoad: ({ params, search }) => {
		throw redirect({
			to: "/admin/categories/$typeId",
			params: { typeId: params.typeId },
			search,
			statusCode: 301,
		});
	},
});
