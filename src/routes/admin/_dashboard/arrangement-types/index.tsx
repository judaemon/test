import { createFileRoute, redirect } from "@tanstack/solid-router";

// Old address, kept so bookmarks still work.
export const Route = createFileRoute("/admin/_dashboard/arrangement-types/")({
	beforeLoad: ({ search }) => {
		throw redirect({ to: "/admin/categories", search, statusCode: 301 });
	},
});
