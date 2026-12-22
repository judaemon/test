import { Link } from "@tanstack/solid-router";
import { createMemo, createResource, For, Show } from "solid-js";

import { SalePrice } from "~/components/shop/sale-price";
import { showToast } from "~/components/ui/toast";
import { suggestAddOns } from "~/lib/add-ons";
import { addToCart } from "~/lib/cart-store";
import { photoSrc } from "~/lib/photos";
import { getMaxQuantity } from "~/lib/product";
import { useCatalog, useShopMode } from "~/lib/use-catalog";
import { cn } from "~/lib/utils";
import { getBoughtTogether } from "~/server/bought-together";

/**
 * A few things to add before ordering, under the bag at checkout: what other
 * shoppers ordered with it, then something from a category it doesn't have
 * yet (a stuffed toy next to a bouquet). One tap adds it.
 */
export function AddOnSuggestions(props: {
	lines: { productId: string }[];
	class?: string;
}) {
	const catalog = useCatalog();
	const shopMode = useShopMode();
	// Changes only when what's in the bag does, not its quantities.
	const bagKey = createMemo(() =>
		[...new Set(props.lines.map((line) => line.productId))].sort().join(","),
	);
	const [together] = createResource(bagKey, (key) =>
		getBoughtTogether({ data: key.split(",") }).catch(() => ({})),
	);
	const suggestions = createMemo(() =>
		suggestAddOns(props.lines, catalog(), together.latest ?? {}),
	);

	const add = (item: ReturnType<typeof suggestions>[number]) => {
		const added = addToCart(
			{ productId: item.product.id, variantId: item.variant.id, quantity: 1 },
			getMaxQuantity(item.variant),
		);
		showToast(
			added > 0
				? {
						variant: "success",
						title: `Added ${item.product.title}`,
						description: "It’s in your order summary.",
						duration: 2500,
					}
				: {
						variant: "warning",
						title: "Couldn’t add that one",
						description: "It just sold out.",
						duration: 3000,
					},
		);
	};

	return (
		<Show when={shopMode() === "open" && suggestions().length > 0}>
			<section
				aria-labelledby="add-ons-heading"
				class={cn("border-t border-petal-100 pt-4", props.class)}
			>
				<h3 id="add-ons-heading" class="text-sm font-semibold">
					Add something extra?
				</h3>
				<ul class="mt-3 flex flex-col gap-3">
					<For each={suggestions()}>
						{(item) => (
							<li class="flex items-center gap-3">
								<Link
									to="/products/$productId"
									params={{ productId: item.product.slug }}
									search={{ theme: item.variant.id }}
									class="shrink-0 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-petal-500"
								>
									<img
										src={photoSrc(item.variant.images[0], "thumb")}
										alt={`${item.product.title}, ${item.variant.colorName}`}
										width={48}
										height={48}
										loading="lazy"
										class="size-12 rounded-xl bg-petal-50 object-cover"
									/>
								</Link>
								<span class="min-w-0 flex-1">
									<Link
										to="/products/$productId"
										params={{ productId: item.product.slug }}
										search={{ theme: item.variant.id }}
										class="block truncate text-sm font-medium underline-offset-2 outline-none hover:underline focus-visible:underline"
									>
										{item.product.title}
									</Link>
									<span class="block truncate text-xs text-petal-900/60">
										{item.why === "together"
											? "Often ordered together"
											: (item.product.categoryName ?? item.variant.colorName)}
										{" · "}
										<SalePrice
											price={item.variant.price ?? item.product.basePrice}
											currency={item.product.currency}
											item={{
												productId: item.product.id,
												arrangement: item.product.arrangement,
											}}
											compact
										/>
									</span>
								</span>
								<button
									type="button"
									onClick={() => add(item)}
									aria-label={`Add ${item.product.title}, ${item.variant.colorName}, to your order`}
									class="shrink-0 rounded-full border border-petal-200 px-3.5 py-2 text-sm font-medium text-petal-700 transition-colors hover:border-petal-700 hover:bg-petal-700 hover:text-white outline-none focus-visible:ring-2 focus-visible:ring-petal-500 sm:py-1.5"
								>
									+ Add
								</button>
							</li>
						)}
					</For>
				</ul>
			</section>
		</Show>
	);
}
