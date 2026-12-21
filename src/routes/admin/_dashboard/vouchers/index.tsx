import { createFileRoute, Link } from "@tanstack/solid-router";
import { For, Show } from "solid-js";
import { needs } from "~/components/admin/access";
import { scopeText } from "~/components/admin/discount-pickers";
import { adminButton, adminCard, PageHeader } from "~/components/admin/ui";
import {
	CopyCode,
	UsageMeter,
	VOUCHER_STATUS_STYLE,
} from "~/components/admin/voucher-bits";
import { can } from "~/lib/permissions";
import { cn } from "~/lib/utils";
import {
	type AdminVoucher,
	VOUCHER_STATUS_LABELS,
	voucherLabel,
	voucherRules,
	voucherStatus,
} from "~/lib/voucher";
import { listVouchersAdmin } from "~/server/admin/vouchers";

export const Route = createFileRoute("/admin/_dashboard/vouchers/")({
	beforeLoad: needs("sales.view"),
	// Stepped back to after a save, wait for the fresh rows rather than
	// showing the old ones first and swapping them in.
	loader: {
		handler: () => listVouchersAdmin(),
		staleReloadMode: "blocking",
	},
	component: VouchersPage,
});

function VouchersPage() {
	const context = Route.useRouteContext();
	const canEdit = () => can(context().user, "sales.manage");
	const data = Route.useLoaderData();

	return (
		<div class="mx-auto max-w-5xl">
			<PageHeader
				title="Vouchers"
				description="Codes you give out for money off, like FIRSTORDER100 or BXB5. Shoppers type the code at checkout; it isn’t shown anywhere in the shop. One discount per order: if an order promo would take off more, the order gets that instead. Cancelled orders give their use back."
				actions={
					<Show when={canEdit()}>
						<Link
							to="/admin/vouchers/$voucherId"
							params={{ voucherId: "new" }}
							class={adminButton.primary}
						>
							+ New voucher
						</Link>
					</Show>
				}
			/>
			<section class={cn(adminCard, "overflow-x-auto")}>
				<Show
					when={data().vouchers.length > 0}
					fallback={
						<p class="p-8 text-center text-sm text-petal-900/60">
							No vouchers yet.
							<Show when={canEdit()}>
								{" "}
								Add one, then give its code to the customers it’s for.
							</Show>
						</p>
					}
				>
					<table class="w-full min-w-[720px] text-sm">
						<thead>
							<tr class="border-b border-petal-100 text-left text-xs font-medium text-petal-900/60">
								<th class="px-5 py-3 font-medium">Code</th>
								<th class="px-3 py-3 font-medium">Discount</th>
								<th class="px-3 py-3 font-medium">Rules</th>
								<th class="px-3 py-3 font-medium">Status</th>
								<th class="px-5 py-3 font-medium">Used</th>
							</tr>
						</thead>
						<tbody class="divide-y divide-petal-50">
							<For each={data().vouchers}>
								{(voucher) => <VoucherRow voucher={voucher} options={data()} />}
							</For>
						</tbody>
					</table>
				</Show>
			</section>
		</div>
	);
}

function VoucherRow(props: {
	voucher: AdminVoucher;
	options: Awaited<ReturnType<typeof listVouchersAdmin>>;
}) {
	const status = () => voucherStatus(props.voucher, props.voucher.used);
	// The date range is in the Status column's hint; the rest are its rules.
	const rules = () =>
		voucherRules(props.voucher, scopeText(props.voucher, props.options)).slice(
			0,
			-1,
		);
	return (
		<tr class="align-top">
			<td class="px-5 py-3">
				<div class="flex items-center gap-1.5">
					<Link
						to="/admin/vouchers/$voucherId"
						params={{ voucherId: props.voucher.id }}
						class="font-mono text-base font-semibold tracking-wide underline-offset-2 hover:underline"
					>
						{props.voucher.code}
					</Link>
					<CopyCode code={props.voucher.code} />
				</div>
				<Show when={props.voucher.name}>
					<p class="text-xs text-petal-900/60">{props.voucher.name}</p>
				</Show>
			</td>
			<td class="px-3 py-3 font-medium text-sale">
				{voucherLabel(props.voucher)}
			</td>
			<td class="px-3 py-3 text-petal-900/75">
				<ul class="flex flex-col gap-0.5">
					<For each={rules()}>{(rule) => <li>{rule}</li>}</For>
				</ul>
			</td>
			<td class="px-3 py-3">
				<span
					class={cn(
						"inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium",
						VOUCHER_STATUS_STYLE[status()],
					)}
				>
					{VOUCHER_STATUS_LABELS[status()]}
				</span>
				<p class="mt-1 text-xs text-petal-900/55">
					{voucherRules(props.voucher).at(-1)}
				</p>
			</td>
			<td class="px-5 py-3">
				<UsageMeter
					used={props.voucher.used}
					limit={props.voucher.usageLimit}
				/>
			</td>
		</tr>
	);
}
