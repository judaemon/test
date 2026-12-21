import { createFileRoute, Link, notFound } from "@tanstack/solid-router";
import { createSignal, For, Show } from "solid-js";
import { createStore } from "solid-js/store";
import { needsFor, ViewOnlyNote } from "~/components/admin/access";
import {
	MethodPicker,
	ScopePicker,
	scopeText,
} from "~/components/admin/discount-pickers";
import { useLeaveForm } from "~/components/admin/leave-form";
import {
	adminButton,
	adminCard,
	adminInput,
	ConfirmButton,
	Field,
	PageHeader,
	Toggle,
	toastError,
	toastSuccess,
} from "~/components/admin/ui";
import {
	CopyCode,
	UsageMeter,
	VOUCHER_STATUS_STYLE,
} from "~/components/admin/voucher-bits";
import { editorCrumbs, field } from "~/lib/crumbs";
import { can } from "~/lib/permissions";
import { formatPrice } from "~/lib/product";
import { type SaleKind, type SaleScope, shopToday } from "~/lib/sale";
import { cn } from "~/lib/utils";
import {
	normalizeVoucherCode,
	VOUCHER_CODE_MAX,
	VOUCHER_NAME_MAX,
	VOUCHER_PERCENT_MAX,
	VOUCHER_STATUS_LABELS,
	type Voucher,
	voucherDiscount,
	voucherLabel,
	voucherRules,
	voucherStatus,
} from "~/lib/voucher";
import {
	deleteVoucherFn,
	getVoucherAdmin,
	saveVoucherFn,
} from "~/server/admin/vouchers";
import { STAGE_LABELS } from "~/types/order";

export const Route = createFileRoute("/admin/_dashboard/vouchers/$voucherId")({
	beforeLoad: needsFor("sales.view", "sales.manage"),
	staticData: {
		crumbs: editorCrumbs("New voucher", "Voucher", field("code", "voucher")),
	},
	loader: async ({ params }) => {
		const data = await getVoucherAdmin({ data: params.voucherId });
		if (!data) throw notFound();
		return data;
	},
	// The form copies what's loaded once, so it must never open on a kept
	// copy that's refreshed behind it: drop it on leaving, load anew each time.
	gcTime: 0,
	component: VoucherEditor,
});

const option =
	"flex cursor-pointer items-center gap-2 rounded-xl border border-petal-200 px-3 py-2 text-sm has-[:checked]:border-petal-700 has-[:checked]:bg-petal-50";

/** Empty for 0: "no cap", "no minimum", "no limit". */
const blankZero = (value: number | undefined) => (value ? String(value) : "");

const orderDate = (iso: string) =>
	new Date(iso).toLocaleDateString("en-PH", {
		timeZone: "Asia/Manila",
		month: "short",
		day: "numeric",
		year: "numeric",
	});

function VoucherEditor() {
	const access = Route.useRouteContext();
	const canEdit = () => can(access().user, "sales.manage");
	const loaded = Route.useLoaderData();
	const params = Route.useParams();
	const { refresh, leave, stepBack } = useLeaveForm({
		routeId: Route.id,
		fallback: { to: "/admin/vouchers" },
	});
	const isNew = () => params().voucherId === "new";
	const saved = () => loaded().voucher;
	const [form, setForm] = createStore({
		code: saved()?.code ?? "",
		name: saved()?.name ?? "",
		kind: (saved()?.kind ?? "amount") as SaleKind,
		value: blankZero(saved()?.value),
		maxDiscount: blankZero(saved()?.maxDiscount),
		minSpend: blankZero(saved()?.minSpend),
		minItemPrice: blankZero(saved()?.minItemPrice),
		scope: (saved()?.scope ?? "all") as SaleScope,
		arrangementTypes: [...(saved()?.arrangementTypes ?? [])],
		products: [...(saved()?.products ?? [])],
		includeCustom: saved()?.includeCustom ?? false,
		paymentMethods: [...(saved()?.paymentMethods ?? [])],
		firstOrderOnly: saved()?.firstOrderOnly ?? false,
		usageLimit: blankZero(saved()?.usageLimit),
		perCustomerLimit: String(saved()?.perCustomerLimit ?? 1),
		startsOn: saved()?.startsOn ?? shopToday(),
		endsOn: saved()?.endsOn ?? "",
		enabled: saved()?.enabled ?? true,
	});
	const [error, setError] = createSignal<string>();
	const [saving, setSaving] = createSignal(false);

	const num = (value: string) => {
		const number = Number(value);
		return Number.isFinite(number) && number > 0 ? Math.floor(number) : 0;
	};
	/** The voucher as typed, for the summary. */
	const preview = (): Omit<Voucher, "id" | "name" | "enabled"> => ({
		code: normalizeVoucherCode(form.code) || "CODE",
		kind: form.kind,
		value: num(form.value) || (form.kind === "percent" ? 5 : 100),
		maxDiscount: form.kind === "percent" ? num(form.maxDiscount) : 0,
		minSpend: num(form.minSpend),
		minItemPrice: num(form.minItemPrice),
		scope: form.scope,
		arrangementTypes: form.arrangementTypes,
		products: form.products,
		includeCustom: form.includeCustom,
		paymentMethods: form.paymentMethods,
		firstOrderOnly: form.firstOrderOnly,
		usageLimit: num(form.usageLimit),
		perCustomerLimit:
			form.perCustomerLimit.trim() === "" ? 1 : num(form.perCustomerLimit),
		startsOn: form.startsOn || shopToday(),
		endsOn: form.endsOn,
	});
	/** What it takes off a ₱1,500 bag, or the smallest bag it works for. */
	const example = () => {
		const voucher = preview();
		const bag = Math.max(1500, voucher.minSpend, voucher.minItemPrice + 1);
		return {
			bag,
			off: voucherDiscount(voucher, bag),
		};
	};
	const used = () => saved()?.used ?? 0;
	const status = () => {
		const voucher = saved();
		return voucher ? voucherStatus(voucher, voucher.used) : undefined;
	};

	const save = async (event: SubmitEvent) => {
		event.preventDefault();
		setError(undefined);
		setSaving(true);
		try {
			const result = await saveVoucherFn({
				data: {
					id: isNew() ? "" : params().voucherId,
					voucher: {
						...form,
						value: Number(form.value),
						maxDiscount: form.maxDiscount,
						minSpend: form.minSpend,
						minItemPrice: form.minItemPrice,
						usageLimit: form.usageLimit,
						perCustomerLimit: form.perCustomerLimit,
					},
				},
			});
			if (!result.ok) {
				setError(result.message);
				toastError(result.message);
				return;
			}
			toastSuccess(
				isNew() ? `Voucher ${result.voucher.code} added.` : "Changes saved.",
			);
			await refresh();
			await leave();
		} catch (failure) {
			setError(
				failure instanceof Error
					? failure.message
					: "Couldn’t save the voucher.",
			);
		} finally {
			setSaving(false);
		}
	};

	return (
		<form onSubmit={save} noValidate class="mx-auto max-w-3xl pb-24">
			<fieldset disabled={!canEdit()} class="contents">
				<Link
					to="/admin/vouchers"
					onClick={stepBack}
					class={cn(adminButton.ghost, "-ml-2 mb-2")}
				>
					← Vouchers
				</Link>
				<PageHeader
					title={isNew() ? "New voucher" : (saved()?.code ?? "Voucher")}
					description={
						isNew()
							? "Shoppers type the code at checkout. Only people you give it to can use it."
							: saved()?.name || undefined
					}
					actions={
						<Show when={saved()}>
							{(voucher) => (
								<>
									<span
										class={cn(
											"rounded-full px-2.5 py-0.5 text-xs font-medium",
											VOUCHER_STATUS_STYLE[status() ?? "off"],
										)}
									>
										{VOUCHER_STATUS_LABELS[status() ?? "off"]}
									</span>
									<CopyCode code={voucher().code} />
								</>
							)}
						</Show>
					}
				/>
				<ViewOnlyNote access={access().user} permission="sales.manage" />

				<div class="flex flex-col gap-5">
					<section class={cn(adminCard, "grid gap-4 p-5 sm:grid-cols-2")}>
						<Field
							label="Code"
							hint="3–20 letters and numbers. Not case-sensitive: bxb5 works too."
						>
							<input
								value={form.code}
								onInput={(e) =>
									setForm("code", normalizeVoucherCode(e.currentTarget.value))
								}
								maxLength={VOUCHER_CODE_MAX}
								autocomplete="off"
								spellcheck={false}
								placeholder="BXB5"
								class={cn(adminInput, "font-mono uppercase tracking-wide")}
							/>
						</Field>
						<Field label="Name" hint="Optional. Only staff see it.">
							<input
								value={form.name}
								onInput={(e) => setForm("name", e.currentTarget.value)}
								maxLength={VOUCHER_NAME_MAX}
								placeholder="First 50 orders promo"
								class={adminInput}
							/>
						</Field>

						<fieldset class="flex flex-col gap-2 sm:col-span-2">
							<legend class="mb-1.5 text-sm font-medium">Discount</legend>
							<div class="flex flex-wrap items-center gap-2">
								<label class={option}>
									<input
										type="radio"
										name="voucher-kind"
										checked={form.kind === "amount"}
										onChange={() => setForm("kind", "amount")}
										class="accent-petal-700"
									/>
									Pesos off
								</label>
								<label class={option}>
									<input
										type="radio"
										name="voucher-kind"
										checked={form.kind === "percent"}
										onChange={() => setForm("kind", "percent")}
										class="accent-petal-700"
									/>
									Percent off
								</label>
								<div class="flex items-center gap-2">
									<Show when={form.kind === "amount"}>
										<span class="text-sm">₱</span>
									</Show>
									<input
										type="number"
										inputMode="numeric"
										min="1"
										max={
											form.kind === "percent" ? VOUCHER_PERCENT_MAX : 100_000
										}
										step="1"
										value={form.value}
										onInput={(e) => setForm("value", e.currentTarget.value)}
										placeholder={form.kind === "percent" ? "5" : "100"}
										aria-label={form.kind === "percent" ? "Percent" : "Pesos"}
										class={cn(adminInput, "w-28")}
									/>
									<span class="text-sm text-petal-900/60">
										{form.kind === "percent" ? "% off" : "off the order"}
									</span>
								</div>
							</div>
						</fieldset>
						<Show when={form.kind === "percent"}>
							<Field
								label="Most it takes off"
								hint="Optional. So a big order doesn’t get a huge discount. Empty for no cap."
								class="sm:col-span-2"
							>
								<div class="flex items-center gap-2">
									<span class="text-sm">Up to ₱</span>
									<input
										type="number"
										inputMode="numeric"
										min="0"
										step="1"
										value={form.maxDiscount}
										onInput={(e) =>
											setForm("maxDiscount", e.currentTarget.value)
										}
										placeholder="No cap"
										class={cn(adminInput, "w-32")}
									/>
								</div>
							</Field>
						</Show>
					</section>

					<section class={cn(adminCard, "flex flex-col gap-5 p-5")}>
						<h2 class="font-semibold">Who and what it’s for</h2>
						<div class="grid gap-4 sm:grid-cols-2">
							<Field
								label="Min. spend"
								hint="The eligible bouquets, after sale prices, must come to at least this. Empty for none."
							>
								<div class="flex items-center gap-2">
									<span class="text-sm">₱</span>
									<input
										type="number"
										inputMode="numeric"
										min="0"
										step="1"
										value={form.minSpend}
										onInput={(e) => setForm("minSpend", e.currentTarget.value)}
										placeholder="None"
										class={cn(adminInput, "w-32")}
									/>
								</div>
							</Field>
							<Field
								label="Only bouquets that cost more than"
								hint="Cheaper ones don’t get the discount or count toward the min. spend. Empty for any price."
							>
								<div class="flex items-center gap-2">
									<span class="text-sm">Over ₱</span>
									<input
										type="number"
										inputMode="numeric"
										min="0"
										step="1"
										value={form.minItemPrice}
										onInput={(e) =>
											setForm("minItemPrice", e.currentTarget.value)
										}
										placeholder="Any price"
										class={cn(adminInput, "w-32")}
									/>
								</div>
							</Field>
						</div>
						<ScopePicker
							name="voucher-scope"
							value={form}
							options={loaded()}
							onChange={(patch) => setForm(patch)}
						/>
						<MethodPicker
							value={form.paymentMethods}
							onChange={(methods) => setForm("paymentMethods", methods)}
						/>
						<div class="flex flex-col gap-1">
							<Toggle
								label="First-time customers only"
								checked={form.firstOrderOnly}
								onChange={(checked) => setForm("firstOrderOnly", checked)}
							/>
							<span class="text-xs text-petal-900/55">
								For someone with no orders yet (cancelled ones aside), going by
								their email, serial number or account.
							</span>
						</div>
					</section>

					<section class={cn(adminCard, "flex flex-col gap-4 p-5")}>
						<h2 class="font-semibold">Limits and dates</h2>
						<div class="grid gap-4 sm:grid-cols-2">
							<Field
								label="Orders in all"
								hint="E.g. 50 for the first 50 orders. Empty for no limit."
							>
								<input
									type="number"
									inputMode="numeric"
									min="0"
									step="1"
									value={form.usageLimit}
									onInput={(e) => setForm("usageLimit", e.currentTarget.value)}
									placeholder="No limit"
									class={cn(adminInput, "w-32")}
								/>
							</Field>
							<Field
								label="Times each customer"
								hint="Usually 1. 0 for no limit."
							>
								<input
									type="number"
									inputMode="numeric"
									min="0"
									step="1"
									value={form.perCustomerLimit}
									onInput={(e) =>
										setForm("perCustomerLimit", e.currentTarget.value)
									}
									class={cn(adminInput, "w-32")}
								/>
							</Field>
							<Field label="First day">
								<input
									type="date"
									value={form.startsOn}
									onInput={(e) => setForm("startsOn", e.currentTarget.value)}
									class={adminInput}
								/>
							</Field>
							<Field
								label="Last day"
								hint="Works to the end of this day, Manila time. Empty for no end."
							>
								<input
									type="date"
									value={form.endsOn}
									min={form.startsOn}
									onInput={(e) => setForm("endsOn", e.currentTarget.value)}
									class={adminInput}
								/>
							</Field>
						</div>
						<Toggle
							label="On: shoppers can use it"
							checked={form.enabled}
							onChange={(checked) => setForm("enabled", checked)}
						/>
					</section>

					<section
						class="rounded-2xl bg-petal-50/70 p-5"
						aria-labelledby="voucher-summary"
					>
						<p
							id="voucher-summary"
							class="mb-2 text-xs font-medium text-petal-900/60"
						>
							Summary
						</p>
						<p class="font-mono text-lg font-semibold tracking-wide">
							{preview().code}
						</p>
						<p class="text-xl font-semibold text-sale">
							{voucherLabel(preview())}
						</p>
						<ul class="mt-2 list-disc pl-5 text-sm text-petal-900/75">
							<For
								each={voucherRules(preview(), scopeText(preview(), loaded()))}
							>
								{(rule) => <li>{rule}</li>}
							</For>
						</ul>
						<p class="mt-2 text-sm text-petal-900/75">
							Example: bouquets worth {formatPrice(example().bag, "PHP")} get{" "}
							<strong>{formatPrice(example().off, "PHP")} off</strong>.
						</p>
					</section>

					<Show when={error()}>
						<p role="alert" class="text-sm text-destructive">
							{error()}
						</p>
					</Show>

					<Show when={!isNew()}>
						<section class={adminCard} aria-labelledby="voucher-orders">
							<div class="flex flex-wrap items-center justify-between gap-3 border-b border-petal-100 px-5 py-4">
								<h2 id="voucher-orders" class="font-semibold">
									Orders that used it
								</h2>
								<UsageMeter used={used()} limit={saved()?.usageLimit ?? 0} />
							</div>
							<Show
								when={loaded().orders.length > 0}
								fallback={
									<p class="px-5 py-4 text-sm text-petal-900/55">None yet.</p>
								}
							>
								<ul class="divide-y divide-petal-50">
									<For each={loaded().orders}>
										{(order) => (
											<li
												class={cn(
													"flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 text-sm",
													order.cancelled && "text-petal-900/50",
												)}
											>
												<Link
													to="/admin/orders/$orderId"
													params={{ orderId: order.id }}
													class="font-medium underline-offset-2 hover:underline"
												>
													#{order.eventNumber ?? order.number}
												</Link>
												<span class="min-w-0 flex-1 basis-40">
													{order.customer}
													<span class="text-petal-900/50">
														{" "}
														· {orderDate(order.createdAt)}
														{order.eventName ? ` · ${order.eventName}` : ""}
													</span>
												</span>
												<Show when={order.cancelled}>
													<span class="rounded-full bg-black/5 px-2 py-0.5 text-xs">
														{STAGE_LABELS.cancelled}: use given back
													</span>
												</Show>
												<span class="tabular-nums text-sale">
													−{formatPrice(order.discount, "PHP")}
												</span>
												<span class="w-24 text-right tabular-nums">
													{formatPrice(order.total, "PHP")}
												</span>
											</li>
										)}
									</For>
								</ul>
							</Show>
						</section>
					</Show>
				</div>

				<Show when={canEdit()}>
					<div class="fixed inset-x-0 bottom-0 z-30 border-t border-petal-100 bg-white/95 px-4 py-3 backdrop-blur lg:left-[var(--admin-sidebar,240px)]">
						<div class="mx-auto flex max-w-3xl items-center justify-end gap-2">
							<Show when={!isNew()}>
								<Show
									when={loaded().orders.length === 0}
									fallback={
										<p class="mr-auto text-xs text-petal-900/55">
											Used by orders, so it can’t be deleted. Switch it off
											instead.
										</p>
									}
								>
									<ConfirmButton
										class={cn(adminButton.danger, "mr-auto")}
										title={`Delete ${saved()?.code}?`}
										description="No order has used it. The code stops working straight away."
										confirmLabel="Delete voucher"
										onConfirm={async () => {
											try {
												await deleteVoucherFn({
													data: { id: params().voucherId },
												});
												toastSuccess("Voucher deleted.");
												await refresh();
												await leave();
											} catch (failure) {
												toastError(failure);
											}
										}}
									>
										Delete
									</ConfirmButton>
								</Show>
							</Show>
							<Link
								to="/admin/vouchers"
								onClick={stepBack}
								class={adminButton.secondary}
							>
								Cancel
							</Link>
							<button
								type="submit"
								class={adminButton.primary}
								disabled={saving()}
							>
								{saving()
									? "Saving…"
									: isNew()
										? "Add voucher"
										: "Save changes"}
							</button>
						</div>
					</div>
				</Show>
			</fieldset>
		</form>
	);
}
