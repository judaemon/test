import { createFileRoute, redirect } from "@tanstack/solid-router";

// Old address, kept so bookmarks still work.
export const Route = createFileRoute(
	"/admin/_dashboard/signature-bouquets/florist",
)({
	beforeLoad: ({ search }) => {
		throw redirect({ to: "/admin/products/florist", search, statusCode: 301 });
	},
});
