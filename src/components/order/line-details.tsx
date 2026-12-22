import { For, Show } from "solid-js";
import { lineMadeByFlorist } from "~/lib/arrangements";
import type { PricedLine } from "~/lib/pricing";
import { cn } from "~/lib/utils";

/**
 * What an order line kept of its product when it was ordered: its details
 * (e.g. Pieces · 179) and, for ready-made items, that it comes from stock.
 * Read from the order itself, never the catalog, so it shows what the
 * shopper ordered even after the product changes or is deleted.
 */
export function LineDetails(props: {
	line: Pick<PricedLine, "details" | "madeByFlorist" | "categoryName">;
	/** Staff see that ready-made items need no florist. */
	forStaff?: boolean;
	class?: string;
}) {
	const readyMade = () => !lineMadeByFlorist(props.line);
	return (
		<Show when={props.line.details?.length || (props.forStaff && readyMade())}>
			<span class={cn("block text-sm", props.class)}>
				<Show when={props.forStaff && readyMade()}>
					<span class="block text-petal-900/60">
						{props.line.categoryName
							? `${props.line.categoryName} · ready-made, from stock`
							: "Ready-made, from stock"}
					</span>
				</Show>
				<For each={props.line.details}>
					{(detail) => (
						<span class="block">
							<span class="font-medium">{detail.label}:</span> {detail.value}
						</span>
					)}
				</For>
			</span>
		</Show>
	);
}
