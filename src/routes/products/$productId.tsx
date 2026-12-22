import {
	createFileRoute,
	Link,
	notFound,
	redirect,
} from "@tanstack/solid-router";
import { createMemo, Show } from "solid-js";

import { BouquetNoticePanel } from "~/components/product/bouquet-notice";
import { ProductGallery } from "~/components/product/product-gallery";
import { ProductInfo } from "~/components/product/product-info";
import { RelatedBouquets } from "~/components/product/related-bouquets";
import { VariantSelector } from "~/components/product/variant-selector";
import { SiteFooter } from "~/components/site/site-footer";
import { SiteHeader } from "~/components/site/site-header";
import {
	Breadcrumb,
	BreadcrumbItem,
	BreadcrumbLink,
	BreadcrumbList,
	BreadcrumbSeparator,
} from "~/components/ui/breadcrumb";
import { buttonVariants } from "~/components/ui/button";
import { bouquetPhotos, resolveVariant } from "~/lib/product";
import { absoluteUrl, jsonLdScript, pageHead, SITE_NAME } from "~/lib/site";
import { cn } from "~/lib/utils";
import { findMovedProduct, getProduct } from "~/server/catalog";
import type { ProductVariant } from "~/types/product";

interface ProductSearch {
	/** The theme (a bouquet style) to show. */
	theme?: string;
	/** Old links: a product's color, before bouquets had their own pages. */
	variant?: string;
}

export const Route = createFileRoute("/products/$productId")({
	validateSearch: (search: Record<string, unknown>): ProductSearch => ({
		theme: typeof search.theme === "string" ? search.theme : undefined,
		variant: typeof search.variant === "string" ? search.variant : undefined,
	}),
	loaderDeps: ({ search }) => ({ variant: search.variant }),
	loader: async ({ params, deps, location }) => {
		// The param is the bouquet's link (from its name), not its id.
		const found = await getProduct({ data: params.productId });
		if (found && "product" in found) return found.product;
		// Renamed (an old link), or a link made from its id: go to its link now.
		if (found)
			throw redirect({
				to: "/products/$productId",
				params: { productId: found.moved },
				// Keep the theme picked (e.g. ?theme=pink).
				search: location.search as ProductSearch,
				statusCode: 301,
			});
		// An old /products/<product>?variant=<color> link: go to that bouquet.
		const moved = await findMovedProduct({
			data: { productId: params.productId, variant: deps.variant ?? "" },
		});
		if (!moved) throw notFound();
		throw redirect({
			to: "/products/$productId",
			params: { productId: moved.productId },
			search: { theme: moved.variant },
			statusCode: 301,
		});
	},
	head: ({ loaderData: product }) => {
		if (!product) return { meta: [{ title: "ORAIA" }] };
		const path = `/products/${product.slug}`;
		const photos = product.variants.flatMap((variant) => variant.images);
		const head = pageHead({
			title: `${product.title} bouquet · ORAIA Baguio flower shop`,
			description:
				product.description ||
				`${product.title}, a signature bouquet from ORAIA, a Baguio City flower shop. Order online.`,
			path,
			image: photos[0],
		});
		return {
			...head,
			meta: [...head.meta, { property: "og:type", content: "product" }],
			scripts: [
				jsonLdScript({
					"@context": "https://schema.org",
					"@type": "Product",
					name: product.title,
					description: product.description || undefined,
					image: photos.slice(0, 5).map(absoluteUrl),
					brand: { "@type": "Brand", name: SITE_NAME },
					offers: {
						"@type": "Offer",
						url: absoluteUrl(path),
						price: product.basePrice,
						priceCurrency: product.currency,
						availability: product.variants.some((v) => v.inStock)
							? "https://schema.org/InStock"
							: "https://schema.org/OutOfStock",
					},
				}),
			],
		};
	},
	component: ProductPage,
	notFoundComponent: ProductNotFound,
});

const warmedVariants = new Set<string>();

/** Fetch a variant's gallery ahead of the click so the switch feels instant. */
function preloadVariantImages(variant: ProductVariant) {
	if (typeof window === "undefined" || warmedVariants.has(variant.id)) return;
	warmedVariants.add(variant.id);
	for (const src of variant.images) {
		const image = new Image();
		image.src = src;
	}
}

function ProductPage() {
	const product = Route.useLoaderData();
	const search = Route.useSearch();
	const navigate = Route.useNavigate();

	// The URL is the single source of truth for the selected variant.
	const activeVariant = createMemo(() =>
		resolveVariant(product(), search().theme ?? search().variant),
	);

	const selectVariant = (variant: ProductVariant) => {
		if (variant.id === activeVariant().id) return;
		navigate({
			search: (prev) => ({ ...prev, theme: variant.id, variant: undefined }),
			// Swapping themes shouldn't flood the back button with history entries.
			replace: true,
			resetScroll: false,
		});
	};

	return (
		<div class="min-h-screen bg-background">
			<SiteHeader />
			<main class="mx-auto max-w-6xl px-4 pb-16 pt-4 sm:px-6 lg:max-w-7xl lg:px-8">
				<Breadcrumb class="mb-4">
					<BreadcrumbList>
						<BreadcrumbItem>
							<BreadcrumbLink as={Link} to="/shop">
								Shop
							</BreadcrumbLink>
						</BreadcrumbItem>
						<BreadcrumbSeparator />
						<BreadcrumbItem>
							<BreadcrumbLink current>{product().title}</BreadcrumbLink>
						</BreadcrumbItem>
					</BreadcrumbList>
				</Breadcrumb>

				<Show when={product().notice}>
					{(notice) => (
						<BouquetNoticePanel
							productId={product().id}
							title={product().title}
							notice={notice()}
						/>
					)}
				</Show>

				<div class="grid gap-8 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] lg:gap-12">
					<div class="lg:sticky lg:top-20 lg:self-start">
						<ProductGallery
							photos={bouquetPhotos(activeVariant())}
							label={`${product().title} in ${activeVariant().colorName}`}
						/>
						<Show when={activeVariant().aiPhotos}>
							<p class="mt-3 text-xs leading-relaxed text-petal-900/65">
								<span class="font-medium">Note:</span> Photos feature our
								actual,{" "}
								{product().readyMade
									? "real items"
									: "real flower arrangements"}
								. Backgrounds have been digitally enhanced using AI for a
								professional studio aesthetic.
							</p>
						</Show>
					</div>
					<ProductInfo product={product()} variant={activeVariant()}>
						<VariantSelector
							variants={product().variants}
							selectedId={activeVariant().id}
							onSelect={selectVariant}
							onPreview={preloadVariantImages}
							optionName={product().optionName}
						/>
					</ProductInfo>
				</div>

				<RelatedBouquets product={product()} />
			</main>
			<SiteFooter />
		</div>
	);
}

function ProductNotFound() {
	return (
		<div class="flex min-h-screen flex-col bg-cream text-petal-900">
			<SiteHeader />
			<main class="flex flex-1 flex-col items-center justify-center gap-4 px-4 py-24 text-center">
				<h1 class="font-display type-soft text-3xl font-semibold">
					We couldn't find that bouquet
				</h1>
				<p class="text-petal-900/70">
					It may have sold out for the season or the link is mistyped.
				</p>
				<Link
					to="/shop"
					class={cn(
						buttonVariants(),
						"rounded-full bg-petal-700 px-6 text-white hover:bg-petal-900",
					)}
				>
					Back to the shop
				</Link>
			</main>
		</div>
	);
}
