import { createFileRoute, redirect, useRouter } from "@tanstack/solid-router";
import {
	createEffect,
	createMemo,
	createSignal,
	For,
	onCleanup,
	onMount,
	Show,
} from "solid-js";

import { adminButton, adminInput } from "~/components/admin/ui";
import { FlowerMark } from "~/components/site/brand";
import {
	AlertDialog,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogTitle,
} from "~/components/ui/alert-dialog";
import { authClient } from "~/lib/auth-client";
import type { CollectOrder, CollectorPage } from "~/lib/collectors";
import { formatLogTime } from "~/lib/order-log";
import { formatPrice } from "~/lib/product";
import { cn } from "~/lib/utils";
import { getCollectPageFn, markCashFn } from "~/server/collect";

/**
 * A cash collector's page: their company's cash orders for their event, to
 * mark the cash received (or take that back) as they collect it. Anything
 * else in the shop stays out of reach.
 */
export const Route = createFileRoute("/collect/")({
	validateSearch: (search: Record<string, unknown>): { company?: string } => ({
		/** Staff who reach several companies: the one they're collecting for. */
		company:
			typeof search.company === "string" && search.company
				? search.company
				: undefined,
	}),
	loaderDeps: ({ search }) => ({ company: search.company }),
	loader: async ({ deps }) => {
		const page = await getCollectPageFn({ data: { company: deps.company } });
		if (!page) throw redirect({ to: "/collect/sign-in" });
		return page;
	},
	head: () => ({
		meta: [
			{ title: "Cash collection · ORAIA" },
			{ name: "robots", content: "noindex, nofollow" },
		],
	}),
	component: CollectPage,
});

type Filter = "unpaid" | "paid" | "all";

function CollectPage() {
	const loaded = Route.useLoaderData();
	const router = useRouter();
	const navigate = Route.useNavigate();
	const [page, setPage] = createSignal<CollectorPage>(loaded());
	// A reload (refresh, back on the tab) brings the latest list.
	createEffect(() => setPage(loaded()));
	const [filter, setFilter] = createSignal<Filter>("unpaid");
	const [query, setQuery] = createSignal("");
	const [confirming, setConfirming] = createSignal<{
		order: CollectOrder;
		received: boolean;
	}>();
	const [busy, setBusy] = createSignal(false);
	const [message, setMessage] = createSignal<{
		tone: "ok" | "error";
		text: string;
	}>();

	// Others (the admin, another collector) change orders too: catch up when
	// the collector comes back to the tab.
	onMount(() => {
		const refresh = () => {
			if (document.visibilityState === "visible") void router.invalidate();
		};
		document.addEventListener("visibilitychange", refresh);
		onCleanup(() => document.removeEventListener("visibilitychange", refresh));
	});

	const live = () => page().orders.filter((order) => !order.cancelled);
	const owedBack = () => page().orders.filter((order) => order.cancelled);
	const unpaid = () => live().filter((order) => !order.received);
	const paid = () => live().filter((order) => order.received);
	const sum = (orders: CollectOrder[]) =>
		orders.reduce((total, order) => total + order.total, 0);
	const currency = () => page().orders[0]?.currency ?? "PHP";
	const money = (value: number) => formatPrice(value, currency());

	const shown = createMemo(() => {
		const list =
			filter() === "unpaid" ? unpaid() : filter() === "paid" ? paid() : live();
		const q = query().trim().toLowerCase().replace(/^#/, "");
		if (!q) return list;
		return list.filter((order) =>
			[order.number, order.name, order.serialNumber]
				.join(" ")
				.toLowerCase()
				.includes(q),
		);
	});

	const confirm = async () => {
		const pending = confirming();
		if (!pending) return;
		setBusy(true);
		try {
			const result = await markCashFn({
				data: {
					orderId: pending.order.id,
					received: pending.received,
					company: page().collector.company,
				},
			});
			if (!result.page) {
				window.location.assign("/collect/sign-in");
				return;
			}
			setPage(result.page);
			setMessage(
				result.ok
					? {
							tone: "ok",
							text: pending.received
								? `Order #${pending.order.number}: ${money(pending.order.total)} marked received.`
								: `Order #${pending.order.number} is back to not paid.`,
						}
					: { tone: "error", text: result.message },
			);
		} catch {
			setMessage({
				tone: "error",
				text: "Couldn’t save that. Check your connection and try again.",
			});
		} finally {
			setBusy(false);
			setConfirming(undefined);
		}
	};

	const signOut = async () => {
		await authClient.signOut();
		window.location.assign("/collect/sign-in");
	};

	const tabs: { key: Filter; label: string; count: () => number }[] = [
		{ key: "unpaid", label: "Not paid", count: () => unpaid().length },
		{ key: "paid", label: "Paid", count: () => paid().length },
		{ key: "all", label: "All", count: () => live().length },
	];

	return (
		<main class="min-h-screen bg-cream px-4 pb-16 pt-6 text-petal-900">
			<div class="mx-auto max-w-2xl">
				<header class="flex items-start justify-between gap-3">
					<div class="flex min-w-0 items-center gap-3">
						<FlowerMark class="size-9 shrink-0" />
						<div class="min-w-0">
							<h1 class="font-display type-soft text-2xl font-semibold leading-tight">
								{page().collector.company} cash
							</h1>
							<p class="truncate text-sm text-petal-900/65">
								{page().event?.name ?? "No event"} · {page().collector.name}
							</p>
						</div>
					</div>
					<Show
						when={page().staff}
						fallback={
							<button type="button" onClick={signOut} class={adminButton.ghost}>
								Sign out
							</button>
						}
					>
						<a href="/admin" class={adminButton.ghost}>
							Back to admin
						</a>
					</Show>
				</header>

				<Show when={page().staff?.companies.length}>
					<label class="mt-4 flex items-center gap-3 text-sm">
						<span class="font-medium">Company</span>
						<select
							class={cn(adminInput, "w-auto")}
							value={page().collector.company}
							onChange={(e) =>
								navigate({ search: { company: e.currentTarget.value } })
							}
						>
							<For each={page().staff?.companies}>
								{(company) => <option value={company}>{company}</option>}
							</For>
						</select>
					</label>
				</Show>

				<Show
					when={page().event}
					fallback={
						<p class="mt-8 rounded-2xl bg-warning px-4 py-3 text-sm text-warning-foreground">
							{page().staff
								? "No event is current right now, so there’s no cash to collect."
								: "The event this account was for was removed. Ask the ORAIA admin to choose your event again."}
						</p>
					}
				>
					<section aria-label="Totals" class="mt-6 grid grid-cols-2 gap-3">
						<div class="rounded-2xl bg-white p-4 shadow-sm">
							<p class="text-xs font-medium text-petal-900/60">To collect</p>
							<p class="mt-1 font-display text-2xl font-semibold tabular-nums text-error-foreground">
								{money(sum(unpaid()))}
							</p>
							<p class="text-xs text-petal-900/60">
								{unpaid().length} {unpaid().length === 1 ? "order" : "orders"}
							</p>
						</div>
						<div class="rounded-2xl bg-white p-4 shadow-sm">
							<p class="text-xs font-medium text-petal-900/60">Collected</p>
							<p class="mt-1 font-display text-2xl font-semibold tabular-nums text-success-foreground">
								{money(sum(paid()))}
							</p>
							<p class="text-xs text-petal-900/60">
								{paid().length} {paid().length === 1 ? "order" : "orders"}
							</p>
						</div>
					</section>

					<Show when={owedBack().length > 0}>
						<section class="mt-4 rounded-2xl bg-warning px-4 py-3 text-sm text-warning-foreground">
							<h2 class="font-semibold">Cancelled after paying</h2>
							<p class="mt-0.5">
								Give this cash back, or check with the admin:
							</p>
							<ul class="mt-2 grid gap-1">
								<For each={owedBack()}>
									{(order) => (
										<li class="flex justify-between gap-3">
											<span>
												#{order.number} · {order.name}
											</span>
											<span class="font-semibold tabular-nums">
												{money(order.total)}
											</span>
										</li>
									)}
								</For>
							</ul>
						</section>
					</Show>

					<Show when={message()}>
						{(note) => (
							<p
								role={note().tone === "error" ? "alert" : "status"}
								class={cn(
									"mt-4 rounded-2xl px-4 py-3 text-sm",
									note().tone === "error"
										? "bg-error text-error-foreground"
										: "bg-success text-success-foreground",
								)}
							>
								{note().text}
							</p>
						)}
					</Show>

					<div class="mt-6 flex flex-col gap-3">
						<input
							type="search"
							value={query()}
							onInput={(event) => setQuery(event.currentTarget.value)}
							placeholder="Search name, serial or order #"
							aria-label="Search orders"
							class={adminInput}
						/>
						<div role="tablist" aria-label="Show" class="flex gap-2">
							<For each={tabs}>
								{(tab) => (
									<button
										type="button"
										role="tab"
										aria-selected={filter() === tab.key}
										onClick={() => setFilter(tab.key)}
										class={cn(
											"min-h-10 flex-1 rounded-full border px-3 text-sm font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-petal-500",
											filter() === tab.key
												? "border-petal-700 bg-petal-700 text-white"
												: "border-petal-200 bg-white text-petal-900 hover:bg-petal-50",
										)}
									>
										{tab.label}{" "}
										<span class="tabular-nums opacity-75">{tab.count()}</span>
									</button>
								)}
							</For>
						</div>
					</div>

					<ul class="mt-4 grid gap-3">
						<For
							each={shown()}
							fallback={
								<li class="rounded-2xl bg-white px-4 py-8 text-center text-sm text-petal-900/60">
									{query()
										? "No orders match that search."
										: filter() === "unpaid"
											? live().length
												? "Everyone has paid. 🎉"
												: "No cash orders from your company yet."
											: filter() === "paid"
												? "No cash collected yet."
												: "No cash orders from your company yet."}
								</li>
							}
						>
							{(order) => (
								<OrderRow
									order={order}
									money={money}
									onMark={(received) => {
										setMessage(undefined);
										setConfirming({ order, received });
									}}
								/>
							)}
						</For>
					</ul>
				</Show>
			</div>

			<AlertDialog
				open={!!confirming()}
				onOpenChange={(open) => !open && !busy() && setConfirming(undefined)}
			>
				<AlertDialogContent class="max-w-sm rounded-2xl bg-white text-petal-900">
					<Show when={confirming()}>
						{(pending) => (
							<>
								<AlertDialogTitle class="font-display type-soft text-xl">
									{pending().received
										? `Received ${money(pending().order.total)}?`
										: `Undo order #${pending().order.number}?`}
								</AlertDialogTitle>
								<AlertDialogDescription class="text-sm text-petal-900/75">
									{pending().received
										? `From ${pending().order.name}, order #${pending().order.number}. Only mark it once the cash is in your hand.`
										: `${pending().order.name}’s order goes back to not paid, and the shop waits for the cash again.`}
								</AlertDialogDescription>
								<div class="mt-4 flex justify-end gap-2">
									<button
										type="button"
										class={adminButton.secondary}
										disabled={busy()}
										onClick={() => setConfirming(undefined)}
									>
										Cancel
									</button>
									<button
										type="button"
										class={
											pending().received
												? adminButton.primary
												: adminButton.danger
										}
										disabled={busy()}
										onClick={confirm}
									>
										{busy()
											? "Saving…"
											: pending().received
												? "Yes, received"
												: "Undo"}
									</button>
								</div>
							</>
						)}
					</Show>
				</AlertDialogContent>
			</AlertDialog>
		</main>
	);
}

function OrderRow(props: {
	order: CollectOrder;
	money: (value: number) => string;
	onMark: (received: boolean) => void;
}) {
	const order = () => props.order;
	return (
		<li class="rounded-2xl bg-white p-4 shadow-sm">
			<div class="flex items-start justify-between gap-3">
				<div class="min-w-0">
					<p class="font-semibold">
						<span class="text-petal-700">#{order().number}</span> {order().name}
					</p>
					<p class="text-sm text-petal-900/60">
						{order().className}
						<Show when={order().serialNumber}>
							{" "}
							· Serial {order().serialNumber}
						</Show>
					</p>
				</div>
				<p class="shrink-0 font-display text-xl font-semibold tabular-nums">
					{props.money(order().total)}
				</p>
			</div>
			<Show
				when={order().received}
				fallback={
					<button
						type="button"
						onClick={() => props.onMark(true)}
						class={cn(adminButton.primary, "mt-3 w-full")}
					>
						Mark cash received
					</button>
				}
			>
				<div class="mt-3 flex flex-wrap items-center justify-between gap-2">
					<p class="text-sm text-success-foreground">
						<span class="font-semibold">Paid</span>
						<Show when={order().receivedBy}> · {order().receivedBy}</Show>
						<Show when={order().receivedAt}>
							{(at) => <> · {formatLogTime(at())}</>}
						</Show>
					</p>
					<Show
						when={!order().locked}
						fallback={
							<span class="text-xs text-petal-900/55">
								Being made: ask the admin to undo
							</span>
						}
					>
						<button
							type="button"
							onClick={() => props.onMark(false)}
							class={adminButton.ghost}
						>
							Undo
						</button>
					</Show>
				</div>
			</Show>
		</li>
	);
}
