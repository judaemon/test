import { createFileRoute, Link, useRouter } from "@tanstack/solid-router";
import { createSignal, For, Show } from "solid-js";
import { needs } from "~/components/admin/access";

import {
	adminButton,
	adminCard,
	PageHeader,
	toastError,
} from "~/components/admin/ui";
import { can } from "~/lib/permissions";
import { cn } from "~/lib/utils";
import {
	listArrangementTypesAdmin,
	moveArrangementTypeFn,
} from "~/server/admin/arrangement-types";

export const Route = createFileRoute("/admin/_dashboard/arrangement-types/")({
	beforeLoad: needs("catalog.view"),
	// Stepped back to after a save, wait for the fresh rows rather than
	// showing the old ones first and swapping them in.
	loader: {
		handler: () => listArrangementTypesAdmin(),
		staleReloadMode: "blocking",
	},
	component: ArrangementTypesPage,
});

const count = (n: number, one: string, many: string) =>
	`${n} ${n === 1 ? one : many}`;

function ArrangementTypesPage() {
	const context = Route.useRouteContext();
	const canEdit = () => can(context().user, "catalog.parts");
	const types = Route.useLoaderData();
	const router = useRouter();
	const [moving, setMoving] = createSignal(false);

	const move = async (id: string, direction: -1 | 1) => {
		if (moving()) return;
		setMoving(true);
		try {
			await moveArrangementTypeFn({
				data: { id, direction: String(direction) },
			});
			// The shop's tabs read the order too.
			await router.invalidate();
		} catch (error) {
			toastError(error);
		} finally {
			setMoving(false);
		}
	};

	return (
		<div class="mx-auto max-w-4xl">
			<PageHeader
				title="Categories"
				description="The kinds of things the shop sells, like bouquets, corsages or Lego flowers. Each one with a product is a tab in the shop, in this order; the first is shown by default."
				actions={
					<Show when={canEdit()}>
						<Link
							to="/admin/arrangement-types/$typeId"
							params={{ typeId: "new" }}
							class={adminButton.primary}
						>
							+ Add category
						</Link>
					</Show>
				}
			/>
			<section class={adminCard}>
				<Show
					when={types().length > 0}
					fallback={
						<p class="px-5 py-4 text-sm text-petal-900/55">None yet.</p>
					}
				>
					<ol class="divide-y divide-petal-50">
						<For each={types()}>
							{(type, index) => (
								<li class="flex flex-wrap items-center gap-4 px-5 py-4">
									<div class="min-w-0 flex-1 basis-48">
										<Link
											to="/admin/arrangement-types/$typeId"
											params={{ typeId: type.id }}
											class="font-medium underline-offset-2 hover:underline"
										>
											{type.name}
										</Link>
										<span class="text-sm text-petal-900/55">
											{" "}
											· shop tab “{type.pluralName}”
										</span>
										<p class="text-sm text-petal-900/65">
											{type.kind === "ready"
												? "Ready-made items"
												: type.hasWrapper
													? "Made by our florists, wrapped"
													: "Made by our florists, no wrapper"}
											<Show when={type.detailFields.length}>
												{" · shows "}
												{type.detailFields.join(", ")}
											</Show>
										</p>
										<p class="text-xs text-petal-900/50">
											<Show
												when={type.usedIn}
												fallback={
													<span class="text-warning-foreground">
														No products yet, so it isn’t in the shop
													</span>
												}
											>
												<Link
													to="/admin/signature-bouquets"
													search={{ type: type.id }}
													class="underline-offset-2 hover:underline"
												>
													{count(type.usedIn, "product", "products")}
												</Link>
											</Show>
											<Show when={type.kind === "made"}>
												{" · "}
												{type.sizeCount
													? count(type.sizeCount, "size", "sizes")
													: "No sizes"}
											</Show>
										</p>
									</div>
									<div class="flex items-center gap-1">
										<button
											type="button"
											class={adminButton.ghost}
											disabled={index() === 0 || moving() || !canEdit()}
											aria-label={`Move ${type.name} earlier`}
											onClick={() => move(type.id, -1)}
										>
											↑
										</button>
										<button
											type="button"
											class={adminButton.ghost}
											disabled={
												index() === types().length - 1 || moving() || !canEdit()
											}
											aria-label={`Move ${type.name} later`}
											onClick={() => move(type.id, 1)}
										>
											↓
										</button>
										<Show when={can(context().user, "catalog.arrangements")}>
											<Link
												to="/admin/signature-bouquets/$productId"
												params={{ productId: "new" }}
												search={{ type: type.id }}
												class={cn(adminButton.secondary, "ml-2")}
											>
												+ Product
											</Link>
										</Show>
										<Link
											to="/admin/arrangement-types/$typeId"
											params={{ typeId: type.id }}
											class={cn(adminButton.secondary, "ml-1")}
										>
											Edit
										</Link>
									</div>
								</li>
							)}
						</For>
					</ol>
				</Show>
			</section>
		</div>
	);
}
