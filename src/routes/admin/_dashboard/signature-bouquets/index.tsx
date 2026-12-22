import { createFileRoute, redirect } from "@tanstack/solid-router";

// Old address, kept so bookmarks still work.
export const Route = createFileRoute("/admin/_dashboard/signature-bouquets/")({
	beforeLoad: ({ search }) => {
		throw redirect({ to: "/admin/products", search, statusCode: 301 });
	},
});
