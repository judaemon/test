import { createSignal, createUniqueId, For, Show } from "solid-js";

import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "~/components/ui/tooltip";
import { optionIsColor } from "~/lib/arrangements";
import { photoSrc } from "~/lib/photos";
import { stockLabel, swatchBackground } from "~/lib/product";
import { useShopMode } from "~/lib/use-catalog";
import { cn } from "~/lib/utils";
import type { ProductVariant } from "~/types/product";

interface VariantSelectorProps {
	variants: ProductVariant[];
	selectedId: string;
	onSelect: (variant: ProductVariant) => void;
	/** Fired on hover/focus so the parent can warm that variant's images. */
	onPreview?: (variant: ProductVariant) => void;
	/** What shoppers choose, e.g. "Size"; "Theme" when left out. */
	optionName?: string;
	class?: string;
}

const NEXT_KEYS = new Set(["ArrowRight", "ArrowDown"]);
const PREV_KEYS = new Set(["ArrowLeft", "ArrowUp"]);

export function VariantSelector(props: VariantSelectorProps) {
	const labelId = createUniqueId();
	const swatchRefs: HTMLButtonElement[] = [];
	const [hoveredId, setHoveredId] = createSignal<string | null>(null);
	// While the shop is view only, every theme is just to look at.
	const shopMode = useShopMode();
	const unavailable = (variant: ProductVariant | undefined) =>
		!!variant && shopMode() !== "view" && !variant.inStock;

	const selected = () =>
		props.variants.find((variant) => variant.id === props.selectedId);
	// Mirror Shein: the label previews whichever swatch is under the pointer.
	const displayed = () =>
		props.variants.find((variant) => variant.id === hoveredId()) ?? selected();

	const selectAt = (index: number) => {
		const variant = props.variants[index];
		if (!variant) return;
		props.onSelect(variant);
		swatchRefs[index]?.focus();
	};

	const handleKeyDown = (event: KeyboardEvent, index: number) => {
		const last = props.variants.length - 1;
		let target: number | null = null;
		if (NEXT_KEYS.has(event.key)) target = index === last ? 0 : index + 1;
		else if (PREV_KEYS.has(event.key)) target = index === 0 ? last : index - 1;
		else if (event.key === "Home") target = 0;
		else if (event.key === "End") target = last;
		if (target === null) return;
		event.preventDefault();
		selectAt(target);
	};

	return (
		<div class={cn("flex flex-col gap-3", props.class)}>
			<p id={labelId} class="text-sm">
				<span class="text-muted-foreground">
					{props.optionName || "Theme"}:{" "}
				</span>
				<span class="font-semibold">{displayed()?.colorName}</span>
				<Show when={unavailable(displayed())}>
					<span class="text-muted-foreground">
						{" "}
						({stockLabel(displayed() as ProductVariant).toLowerCase()})
					</span>
				</Show>
			</p>

			<div
				role="radiogroup"
				aria-labelledby={labelId}
				class="flex flex-wrap gap-3"
				onPointerLeave={() => setHoveredId(null)}
			>
				<Show
					when={optionIsColor(props.optionName)}
					fallback={
						<For each={props.variants}>
							{(variant, index) => {
								const isSelected = () => variant.id === props.selectedId;
								return (
									// biome-ignore lint/a11y/useSemanticElements: a roving radio group, like the color dots, so arrow keys move between choices.
									<button
										type="button"
										ref={(el) => {
											swatchRefs[index()] = el;
										}}
										role="radio"
										aria-checked={isSelected()}
										aria-label={
											!unavailable(variant)
												? variant.colorName
												: `${variant.colorName}, ${stockLabel(variant).toLowerCase()}`
										}
										tabindex={isSelected() ? 0 : -1}
										data-variant-id={variant.id}
										onClick={() => props.onSelect(variant)}
										onKeyDown={(event) => handleKeyDown(event, index())}
										onPointerEnter={() => {
											setHoveredId(variant.id);
											props.onPreview?.(variant);
										}}
										onFocus={() => props.onPreview?.(variant)}
										class={cn(
											"flex min-h-10 max-w-full cursor-pointer items-center gap-2 rounded-lg border bg-background px-3.5 py-2 text-left text-sm transition-colors outline-none",
											"focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
											isSelected()
												? "border-foreground font-semibold ring-1 ring-foreground"
												: "border-border hover:border-muted-foreground",
											unavailable(variant) &&
												"border-dashed text-muted-foreground line-through decoration-1",
										)}
									>
										<Show when={variant.swatchImage}>
											{(src) => (
												<img
													src={photoSrc(src(), "thumb")}
													alt=""
													class={cn(
														"size-6 shrink-0 rounded object-cover",
														unavailable(variant) && "opacity-50",
													)}
												/>
											)}
										</Show>
										<span class="min-w-0 break-words">{variant.colorName}</span>
									</button>
								);
							}}
						</For>
					}
				>
					<For each={props.variants}>
						{(variant, index) => {
							const isSelected = () => variant.id === props.selectedId;
							return (
								<Tooltip openDelay={150} closeDelay={0} placement="bottom">
									<TooltipTrigger
										as="button"
										type="button"
										ref={(el: HTMLButtonElement) => {
											swatchRefs[index()] = el;
										}}
										role="radio"
										aria-checked={isSelected()}
										aria-label={
											!unavailable(variant)
												? variant.colorName
												: `${variant.colorName}, ${stockLabel(variant).toLowerCase()}`
										}
										tabindex={isSelected() ? 0 : -1}
										data-variant-id={variant.id}
										onClick={() => props.onSelect(variant)}
										onKeyDown={(event: KeyboardEvent) =>
											handleKeyDown(event, index())
										}
										onPointerEnter={() => {
											setHoveredId(variant.id);
											props.onPreview?.(variant);
										}}
										onFocus={() => props.onPreview?.(variant)}
										class={cn(
											"relative size-10 shrink-0 cursor-pointer rounded-full p-0.5 ring-offset-2 ring-offset-background transition-shadow outline-none",
											"focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary",
											isSelected()
												? "ring-2 ring-foreground"
												: "ring-1 ring-transparent hover:ring-muted-foreground/50",
										)}
									>
										<Show
											when={variant.swatchImage}
											fallback={
												<span
													aria-hidden="true"
													class={cn(
														"block size-full rounded-full border border-black/10",
														unavailable(variant) && "opacity-50",
													)}
													style={{
														background: swatchBackground(
															variant.colorHex,
															variant.colorHex2,
														),
													}}
												/>
											}
										>
											{(src) => (
												<img
													src={photoSrc(src(), "thumb")}
													alt=""
													class={cn(
														"size-full rounded-full border border-black/10 object-cover",
														unavailable(variant) && "opacity-50",
													)}
												/>
											)}
										</Show>
										<Show when={unavailable(variant)}>
											<span
												aria-hidden="true"
												class="pointer-events-none absolute inset-0.5 flex overflow-hidden rounded-full items-center justify-center"
											>
												<span class="h-0.5 w-full shrink-0 -rotate-45 bg-foreground/60" />
											</span>
										</Show>
									</TooltipTrigger>
									<TooltipContent class="px-2.5 py-1 text-xs">
										{variant.colorName}
										<Show when={unavailable(variant)}>
											<span class="text-muted-foreground">
												{" "}
												· {stockLabel(variant)}
											</span>
										</Show>
									</TooltipContent>
								</Tooltip>
							);
						}}
					</For>
				</Show>
			</div>
		</div>
	);
}
