import { createFileRoute, redirect } from "@tanstack/solid-router";

// Old address, kept so bookmarks still work.
export const Route = createFileRoute(
	"/admin/_dashboard/signature-bouquets/$productId",
)({
	beforeLoad: ({ params, search }) => {
		throw redirect({
			to: "/admin/products/$productId",
			params: { productId: params.productId },
			search,
			statusCode: 301,
		});
	},
});
