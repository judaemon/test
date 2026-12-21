import { For, Show } from "solid-js";
import {
	PAYMENT_METHOD_LABELS,
	PAYMENT_METHODS,
	type PaymentMethod,
} from "~/lib/payment";
import { type ItemScope, methodsText } from "~/lib/sale";

/** What a sale, promo or voucher can be put on. */
export interface ScopeOptions {
	arrangementTypes: { id: string; name: string }[];
	products: { id: string; name: string; hidden: boolean }[];
}

/** "Everything", or what was chosen: "Corsages, Odette and custom bouquets". */
export function scopeText(sale: ItemScope, options: ScopeOptions) {
	if (sale.scope === "all") return "Everything, custom bouquets included";
	const names = [
		...sale.arrangementTypes.map(
			(id) =>
				`All ${options.arrangementTypes.find((type) => type.id === id)?.name.toLowerCase() ?? id}`,
		),
		...sale.products.map(
			(id) => options.products.find((product) => product.id === id)?.name ?? id,
		),
		...(sale.includeCustom ? ["custom bouquets"] : []),
	];
	return names.join(", ");
}

const scopeOption =
	"flex cursor-pointer items-center gap-2 rounded-xl border border-petal-200 px-3 py-2 text-sm has-[:checked]:border-petal-700 has-[:checked]:bg-petal-50";

/** What a sale, promo or voucher is on: everything, or chosen types and arrangements. */
export function ScopePicker(props: {
	/** The radio group's name, unique on the page. */
	name: string;
	value: ItemScope;
	options: ScopeOptions;
	onChange: (patch: Partial<ItemScope>) => void;
}) {
	const option = scopeOption;
	const toggle = (key: "arrangementTypes" | "products", id: string) => {
		const ids = props.value[key];
		props.onChange({
			[key]: ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id],
		});
	};
	return (
		<fieldset class="flex flex-col gap-2">
			<legend class="mb-1.5 text-sm font-medium">On</legend>
			<div class="flex flex-wrap gap-2">
				<label class={option}>
					<input
						type="radio"
						name={props.name}
						checked={props.value.scope === "all"}
						onChange={() => props.onChange({ scope: "all" })}
						class="accent-petal-700"
					/>
					Everything in the shop
				</label>
				<label class={option}>
					<input
						type="radio"
						name={props.name}
						checked={props.value.scope === "selected"}
						onChange={() => props.onChange({ scope: "selected" })}
						class="accent-petal-700"
					/>
					Chosen items
				</label>
			</div>
			<Show when={props.value.scope === "selected"}>
				<div class="mt-2 flex flex-col gap-4 rounded-xl bg-petal-50/60 p-4">
					<div>
						<p class="mb-2 text-sm font-medium">Whole types</p>
						<div class="flex flex-wrap gap-2">
							<For each={props.options.arrangementTypes}>
								{(type) => (
									<label class={option}>
										<input
											type="checkbox"
											checked={props.value.arrangementTypes.includes(type.id)}
											onChange={() => toggle("arrangementTypes", type.id)}
											class="accent-petal-700"
										/>
										All {type.name.toLowerCase()}
									</label>
								)}
							</For>
							<label class={option}>
								<input
									type="checkbox"
									checked={props.value.includeCustom}
									onChange={(e) =>
										props.onChange({ includeCustom: e.currentTarget.checked })
									}
									class="accent-petal-700"
								/>
								Custom bouquets
							</label>
						</div>
					</div>
					<div>
						<p class="mb-2 text-sm font-medium">Single arrangements</p>
						<div class="flex max-h-64 flex-wrap gap-2 overflow-y-auto">
							<For each={props.options.products}>
								{(product) => (
									<label class={option}>
										<input
											type="checkbox"
											checked={props.value.products.includes(product.id)}
											onChange={() => toggle("products", product.id)}
											class="accent-petal-700"
										/>
										{product.name}
										<Show when={product.hidden}>
											<span class="text-xs text-petal-900/50">(hidden)</span>
										</Show>
									</label>
								)}
							</For>
						</div>
					</div>
				</div>
			</Show>
		</fieldset>
	);
}

/** Card isn't taken yet, so it's left out. */
const PICKABLE_METHODS = PAYMENT_METHODS.filter((method) => method !== "card");

/** The payment methods a sale, promo or voucher needs; none ticked means any. */
export function MethodPicker(props: {
	value: PaymentMethod[];
	onChange: (methods: PaymentMethod[]) => void;
}) {
	const toggle = (method: PaymentMethod) =>
		props.onChange(
			props.value.includes(method)
				? props.value.filter((m) => m !== method)
				: PICKABLE_METHODS.filter(
						(m) => m === method || props.value.includes(m),
					),
		);
	return (
		<fieldset class="flex flex-col gap-2">
			<legend class="mb-1.5 text-sm font-medium">
				Only when paying with{" "}
				<span class="font-normal text-petal-900/50">(optional)</span>
			</legend>
			<div class="flex flex-wrap gap-2">
				<For each={PICKABLE_METHODS}>
					{(method) => (
						<label class={scopeOption}>
							<input
								type="checkbox"
								checked={props.value.includes(method)}
								onChange={() => toggle(method)}
								class="accent-petal-700"
							/>
							{PAYMENT_METHOD_LABELS[method]}
						</label>
					)}
				</For>
			</div>
			<span class="text-xs text-petal-900/55">
				{props.value.length
					? `Checkout gives it only when the customer pays with ${methodsText(props.value)}, and the order must then be paid that way.`
					: "None ticked: any payment method gets it."}
			</span>
		</fieldset>
	);
}
