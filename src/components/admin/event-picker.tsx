import * as PopoverPrimitive from "@kobalte/core/popover";
import { Link, useRouter } from "@tanstack/solid-router";
import {
	createEffect,
	createMemo,
	createSignal,
	createUniqueId,
	For,
	Show,
} from "solid-js";

import { EventStatusBadge } from "~/components/admin/event-status";
import {
	AdminIcons,
	adminButton,
	adminCard,
	PageHeader,
	toastError,
} from "~/components/admin/ui";
import { shortDeliveryDate } from "~/lib/delivery-dates";
import { EVENT_STATUSES, type EventStatus } from "~/lib/events";
import { cn } from "~/lib/utils";
import {
	clearViewedEventFn,
	type getEventPickerFn,
	viewEventFn,
} from "~/server/admin/events";

export type EventPickerData = Awaited<ReturnType<typeof getEventPickerFn>>;
type PickerEvent = EventPickerData["events"][number];

/** The picker's id for orders placed when no event was current. */
const NO_EVENT = "none";

/**
 * Pages that show one event's orders (or names left for it). Everywhere else (the catalog, staff,
 * settings) is the same whichever event is in view.
 */
const EVENT_PAGES = [
	"/admin/orders",
	"/admin/order-log",
	"/admin/reports",
	"/admin/cards",
	"/admin/florists",
	"/admin/logs",
	"/admin/interested",
];
export const showsOneEvent = (pathname: string) =>
	EVENT_PAGES.some((page) => pathname.startsWith(page));

/**
 * Event pages that ask which event first when none is chosen. One order
 * opens to its own event, so a link to it still opens straight away.
 */
export const asksForEvent = (pathname: string) =>
	showsOneEvent(pathname) &&
	!/^\/admin\/orders\/(?!new\/?$)[^/]+/.test(pathname);

/** Switches the event in view, then loads every page's data again. */
export function useViewEvent() {
	const router = useRouter();
	const [busy, setBusy] = createSignal(false);
	const run = async (change: () => Promise<unknown>) => {
		if (busy()) return;
		setBusy(true);
		try {
			await change();
			await router.invalidate();
		} catch (error) {
			toastError(error);
		} finally {
			setBusy(false);
		}
	};
	const view = (id: string) => run(() => viewEventFn({ data: { id } }));
	/** Back to no event chosen: event pages show nothing until one is. */
	const clear = () => run(() => clearViewedEventFn());
	return { view, clear, busy };
}

const viewing = (data: EventPickerData) =>
	data.events.find((event) => event.id === data.viewingId);

/** A small dot for where the event is: green while current. */
function StatusDot(props: { status: EventStatus | "none"; class?: string }) {
	return (
		<span
			aria-hidden="true"
			class={cn(
				"size-2 shrink-0 rounded-full",
				props.status === "current" && "bg-success-foreground",
				props.status === "upcoming" && "bg-petal-500",
				(props.status === "done" || props.status === "none") &&
					"bg-petal-900/30",
				props.class,
			)}
		/>
	);
}

const ordersLabel = (n: number) =>
	`${n.toLocaleString()} ${n === 1 ? "order" : "orders"}`;

/** "Nov 14 – 15" style: the event's first and last delivery day. */
function daysLabel(event: PickerEvent) {
	const [first] = event.deliveryDates;
	const last = event.deliveryDates[event.deliveryDates.length - 1];
	if (!first) return "No delivery days yet";
	return first === last
		? shortDeliveryDate(first)
		: `${shortDeliveryDate(first)} – ${shortDeliveryDate(last)}`;
}

/** One row of the picker or the choose page: an event, or no event's orders. */
interface Choice {
	id: string;
	name: string;
	status: EventStatus | "none";
	orders: number;
	/** Second line: "3 orders · Nov 14 – 15". */
	detail: string;
	days: string;
}

/** What there is to look at, in `sortEvents` order, no event's orders last. */
function choices(data: EventPickerData): Choice[] {
	const list: Choice[] = data.events.map((event) => ({
		id: event.id,
		name: event.name,
		status: event.status,
		orders: event.orders,
		detail: `${ordersLabel(event.orders)} · ${daysLabel(event)}`,
		days: daysLabel(event),
	}));
	const nothing = !data.events.length && !data.eventless;
	if (!nothing && (data.eventless > 0 || (!viewing(data) && !data.needsChoice)))
		list.push({
			id: NO_EVENT,
			name: "No event",
			status: "none",
			orders: data.eventless,
			detail: `${ordersLabel(data.eventless)} placed while no event was current`,
			days: "—",
		});
	return list;
}

const matching = (list: Choice[], query: string) => {
	const words = query.trim().toLowerCase();
	return words
		? list.filter((choice) => choice.name.toLowerCase().includes(words))
		: list;
};

const GROUP_LABELS = {
	current: "Current",
	upcoming: "Upcoming",
	done: "Done",
	none: "Without an event",
} as const;

function SearchIcon(props: { class?: string }) {
	return (
		<svg
			aria-hidden="true"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			stroke-width="1.8"
			stroke-linecap="round"
			class={props.class}
		>
			<circle cx="11" cy="11" r="6.5" />
			<path d="m20 20-4.2-4.2" />
		</svg>
	);
}

/** Up and down chevrons: this opens a list to switch between. */
function SwitchIcon(props: { class?: string }) {
	return (
		<svg
			aria-hidden="true"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			stroke-width="1.8"
			stroke-linecap="round"
			stroke-linejoin="round"
			class={props.class}
		>
			<path d="m8 9.5 4-4 4 4M8 14.5l4 4 4-4" />
		</svg>
	);
}

/** "current", "done": the small tag beside the event's name, like a plan. */
function StatusTag(props: { status: EventStatus }) {
	return (
		<span
			class={cn(
				"shrink-0 rounded-full border px-2 py-px text-[0.6875rem] font-medium lowercase leading-4",
				props.status === "current" &&
					"border-success-foreground/30 bg-success text-success-foreground",
				props.status === "upcoming" &&
					"border-petal-200 bg-petal-50 text-petal-700",
				props.status === "done" &&
					"border-petal-900/15 bg-white text-petal-900/60",
			)}
		>
			{EVENT_STATUSES[props.status].label}
		</span>
	);
}

/**
 * The top bar's switcher, at the start of the bar like a site's name in a
 * hosting dashboard: which event the orders, reports, cards and florists'
 * bouquets are for, a search to switch, and a way to all events.
 */
export function EventPicker(props: {
	data: EventPickerData;
	canManage: boolean;
	/** May add events: the empty state offers to. */
	canAdd: boolean;
}) {
	const { view, clear, busy } = useViewEvent();
	const [open, setOpen] = createSignal(false);
	const [query, setQuery] = createSignal("");
	const [active, setActive] = createSignal(0);
	const listId = createUniqueId();
	let input: HTMLInputElement | undefined;

	const shown = () =>
		props.data.needsChoice ? undefined : viewing(props.data);
	const label = () =>
		props.data.needsChoice
			? props.data.events.length || props.data.eventless
				? "Choose an event"
				: "No event"
			: (shown()?.name ?? "No event");
	/** No event is current: the shop is view only. */
	const noneRunning = () => !props.data.currentId;
	const noEvents = () => props.data.events.length === 0;
	const status = (): EventStatus | "none" => shown()?.status ?? "none";
	const statusWord = () => {
		const event = shown();
		if (event) return `, ${EVENT_STATUSES[event.status].label.toLowerCase()}`;
		return noEvents() ? ", no events yet" : "";
	};
	const selectedId = () =>
		props.data.needsChoice ? undefined : (props.data.viewingId ?? NO_EVENT);

	const results = () => matching(choices(props.data), query());
	// Kept, not rebuilt on each read: rows find their place in `flat` by identity.
	const groups = createMemo(() => {
		const list = results();
		return (["current", "upcoming", "done", "none"] as const)
			.map((key) => ({
				key,
				items: list.filter((choice) => choice.status === key),
			}))
			.filter((group) => group.items.length > 0);
	});
	// The flat order the arrow keys walk, same as the groups show.
	const flat = () => groups().flatMap((group) => group.items);
	const optionId = (id: string) => `${listId}-${id}`;

	createEffect(() => {
		// A new search starts at its first match.
		query();
		setActive(0);
	});

	const choose = (id: string) => {
		setOpen(false);
		if (id !== selectedId()) void view(id);
	};

	const onKeyDown = (event: KeyboardEvent) => {
		const count = flat().length;
		if (!count) return;
		if (event.key === "ArrowDown" || event.key === "ArrowUp") {
			event.preventDefault();
			const step = event.key === "ArrowDown" ? 1 : -1;
			setActive((i) => (i + step + count) % count);
			document
				.getElementById(optionId(flat()[active()].id))
				?.scrollIntoView({ block: "nearest" });
		} else if (event.key === "Enter") {
			event.preventDefault();
			const choice = flat()[active()];
			if (choice) choose(choice.id);
		}
	};

	return (
		<PopoverPrimitive.Root
			placement="bottom-start"
			gutter={6}
			open={open()}
			onOpenChange={(next) => {
				setOpen(next);
				if (next) {
					setQuery("");
					// Start on the event in view, so Enter keeps it.
					const at = flat().findIndex((c) => c.id === selectedId());
					setActive(Math.max(0, at));
				}
			}}
		>
			<PopoverPrimitive.Trigger
				class={cn(
					"flex h-10 min-w-0 max-w-[calc(100vw-8rem)] items-center gap-2 rounded-xl px-2.5 text-sm text-petal-900 outline-none transition-colors hover:bg-petal-100 focus-visible:ring-2 focus-visible:ring-petal-500 data-[expanded]:bg-petal-100 sm:max-w-[20rem]",
					(props.data.needsChoice || (noEvents() && !shown())) &&
						"border border-dashed border-petal-300 bg-petal-50",
					busy() && "opacity-60",
				)}
				aria-label={`Event in view: ${label()}${statusWord()}. Change event`}
			>
				<Show
					when={shown()}
					fallback={
						<AdminIcons.events class="size-4 shrink-0 text-petal-700" />
					}
				>
					<StatusDot status={status()} />
				</Show>
				<span class="min-w-0 truncate font-semibold">{label()}</span>
				<Show when={shown()}>
					{(event) => (
						<span class="hidden sm:contents">
							<StatusTag status={event().status} />
						</span>
					)}
				</Show>
				<SwitchIcon class="size-4 shrink-0 text-petal-900/50" />
			</PopoverPrimitive.Trigger>
			<PopoverPrimitive.Portal>
				<PopoverPrimitive.Content
					class="z-50 flex max-h-[min(32rem,calc(100dvh-5rem))] w-[min(22rem,calc(100vw-1.5rem))] origin-[var(--kb-popover-content-transform-origin)] flex-col overflow-hidden rounded-2xl border border-petal-100 bg-white text-petal-900 shadow-[0_16px_40px_-16px_rgb(92_31_49/0.35)] outline-none data-[expanded]:animate-in data-[expanded]:fade-in-0 data-[expanded]:zoom-in-95 data-[closed]:animate-out data-[closed]:fade-out-0 data-[closed]:zoom-out-95"
					onOpenAutoFocus={(event) => {
						if (!input) return;
						event.preventDefault();
						input.focus();
					}}
				>
					<PopoverPrimitive.Title class="sr-only">
						Switch event
					</PopoverPrimitive.Title>
					<Show when={noneRunning() && !noEvents()}>
						<p class="flex items-center gap-2 border-b border-petal-100 bg-petal-50/70 px-4 py-2.5 text-xs text-petal-900/75">
							<PauseIcon class="size-4 shrink-0 text-petal-900/50" />
							No event is running right now. The shop is view only.
						</p>
					</Show>
					<Show
						when={!noEvents() || props.data.eventless > 0}
						fallback={
							<div class="px-6 py-8 text-center">
								<span class="mx-auto flex size-11 items-center justify-center rounded-full bg-petal-50 text-petal-700">
									<AdminIcons.events class="size-5" />
								</span>
								<p class="mt-3 font-semibold">No events yet</p>
								<p class="mt-1 text-sm text-petal-900/65">
									The shop is view only. Add an event: it’s current between its
									admin start and end, and takes orders while ordering is open.
								</p>
								<Show when={props.canAdd}>
									<Link
										to="/admin/events/$eventId"
										params={{ eventId: "new" }}
										onClick={() => setOpen(false)}
										class={cn(adminButton.primary, "mt-4")}
									>
										+ Add an event
									</Link>
								</Show>
							</div>
						}
					>
						<div class="flex items-center gap-2.5 border-b border-petal-100 px-4">
							<SearchIcon class="size-4 shrink-0 text-petal-900/45" />
							<input
								ref={input}
								type="text"
								role="combobox"
								aria-label="Search events"
								aria-expanded="true"
								aria-controls={listId}
								aria-autocomplete="list"
								aria-activedescendant={
									flat()[active()] ? optionId(flat()[active()].id) : undefined
								}
								autocomplete="off"
								spellcheck={false}
								value={query()}
								onInput={(e) => setQuery(e.currentTarget.value)}
								onKeyDown={onKeyDown}
								placeholder="Search events…"
								class="h-12 w-full bg-transparent text-base outline-none placeholder:text-petal-900/40 sm:text-sm"
							/>
						</div>
						<div
							id={listId}
							role="listbox"
							aria-label="Events"
							class="min-h-0 flex-1 overflow-y-auto overscroll-contain p-1.5"
						>
							<Show
								when={flat().length}
								fallback={
									<p class="px-3 py-6 text-center text-sm text-petal-900/55">
										No event matches “{query().trim()}”
									</p>
								}
							>
								<For each={groups()}>
									{(group) => (
										// biome-ignore lint/a11y/useSemanticElements: a group of options in a listbox, not a form's fieldset
										<div
											role="group"
											aria-label={GROUP_LABELS[group.key]}
											class="pb-1"
										>
											<p
												aria-hidden="true"
												class="px-3 pt-1.5 pb-1 text-[0.6875rem] font-medium uppercase tracking-[0.05em] text-petal-900/60"
											>
												{GROUP_LABELS[group.key]}
											</p>
											<For each={group.items}>
												{(choice) => {
													const index = () => flat().indexOf(choice);
													const selected = () => choice.id === selectedId();
													return (
														// biome-ignore lint/a11y/useKeyWithClickEvents: the search box's arrow keys and Enter pick options
														<div
															id={optionId(choice.id)}
															role="option"
															tabIndex={-1}
															aria-selected={selected()}
															onPointerMove={() => setActive(index())}
															onClick={() => choose(choice.id)}
															class={cn(
																"flex cursor-pointer select-none items-start gap-3 rounded-xl px-3 py-2.5 text-sm text-petal-900/80 transition-colors",
																active() === index() &&
																	"bg-petal-100 text-petal-900",
																selected() && "text-petal-900",
															)}
														>
															<StatusDot
																status={choice.status}
																class="mt-1.5"
															/>
															<span class="min-w-0 flex-1">
																<span class="block truncate font-medium">
																	{choice.name}
																</span>
																<span class="block text-xs tabular-nums text-petal-900/65">
																	{choice.detail}
																</span>
															</span>
															<Show when={selected()}>
																<CheckIcon class="mt-0.5 size-4 shrink-0 text-petal-700" />
															</Show>
														</div>
													);
												}}
											</For>
										</div>
									)}
								</For>
							</Show>
						</div>
					</Show>
					<div class="flex items-center justify-between gap-3 border-t border-petal-100 px-4 py-2.5 text-xs">
						<span class="flex min-w-0 items-center gap-2 tabular-nums text-petal-900/60">
							<span>
								{props.data.events.length}{" "}
								{props.data.events.length === 1 ? "event" : "events"}
							</span>
							<Show when={selectedId() !== undefined}>
								<span aria-hidden="true">·</span>
								<button
									type="button"
									disabled={busy()}
									onClick={() => {
										setOpen(false);
										void clear();
									}}
									class="inline-flex items-center gap-1 rounded font-medium text-petal-900/75 outline-none hover:text-petal-900 hover:underline focus-visible:ring-2 focus-visible:ring-petal-500 disabled:opacity-50"
								>
									<svg
										aria-hidden="true"
										viewBox="0 0 24 24"
										fill="none"
										stroke="currentColor"
										stroke-width="2"
										stroke-linecap="round"
										class="size-3.5"
									>
										<path d="M7 7l10 10M17 7 7 17" />
									</svg>
									Clear selection
								</button>
							</Show>
						</span>
						<Show when={props.canManage}>
							<Link
								to="/admin/events"
								onClick={() => setOpen(false)}
								class="inline-flex items-center gap-1 rounded font-medium text-petal-900 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-petal-500"
							>
								Go to all events
								<span aria-hidden="true">→</span>
							</Link>
						</Show>
					</div>
				</PopoverPrimitive.Content>
			</PopoverPrimitive.Portal>
		</PopoverPrimitive.Root>
	);
}

/** Two bars: nothing running. */
function PauseIcon(props: { class?: string }) {
	return (
		<svg
			aria-hidden="true"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			stroke-width="1.8"
			stroke-linecap="round"
			class={props.class}
		>
			<circle cx="12" cy="12" r="8.5" />
			<path d="M10 9.5v5M14 9.5v5" />
		</svg>
	);
}

/**
 * Above every event page while no event is current: there's no event right
 * now, so the shop is view only, and what these pages show meanwhile. It
 * stands in for the "event in view" notice, so there's one banner, not two.
 */
export function NoEventNotice(props: {
	data: EventPickerData;
	canManage: boolean;
	canAdd: boolean;
}) {
	const noEvents = () => props.data.events.length === 0;
	const meanwhile = () => {
		const data = props.data;
		if (data.needsChoice) return "";
		const event = viewing(data);
		if (noEvents())
			return data.eventless
				? `These are the ${ordersLabel(data.eventless)} placed without an event.`
				: "Orders, reports and cards show here once it is.";
		if (!event)
			return "You’re looking at orders placed while no event was current.";
		if (event.status === "done")
			return `You’re looking at ${event.name}, which is done.`;
		if (event.status === "upcoming")
			return `${event.name} hasn’t started yet. Its orders show here, numbered from #1, once its admin start comes.`;
		return "";
	};

	return (
		<Show
			when={
				!props.data.currentId &&
				!(props.data.needsChoice && noEvents() && !props.data.eventless)
			}
		>
			<section
				aria-label="No event right now"
				class="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-petal-200 bg-white px-3 py-2 text-sm xl:mb-6 print:hidden"
			>
				<span class="flex size-8 shrink-0 items-center justify-center rounded-full bg-petal-50 text-petal-700">
					<PauseIcon class="size-4" />
				</span>
				{/* One run of text, so the notice takes two lines at most on an iPad. */}
				<div class="min-w-0 flex-1 basis-60">
					<p class="text-petal-900/70">
						<span class="font-semibold text-petal-900">
							{noEvents() ? "No event yet." : "No event right now."}
						</span>{" "}
						The shop is view only and isn’t taking orders
						{noEvents()
							? ". Add an event to open it."
							: " until an event’s admin start comes."}{" "}
						{meanwhile()}
					</p>
				</div>
				<Show
					when={noEvents()}
					fallback={
						<Show when={props.canManage && !props.data.needsChoice}>
							<Link
								to="/admin/events"
								class={cn(adminButton.secondary, "shrink-0")}
							>
								Manage events
							</Link>
						</Show>
					}
				>
					<Show when={props.canAdd}>
						<Link
							to="/admin/events/$eventId"
							params={{ eventId: "new" }}
							class={cn(adminButton.primary, "shrink-0")}
						>
							+ Add an event
						</Link>
					</Show>
				</Show>
			</section>
		</Show>
	);
}

/**
 * In place of an event page while this device hasn't chosen an event: every
 * event to pick from, like picking a site before its settings. Picking one
 * opens the page asked for, and the top bar switches from then on.
 */
export function ChooseEvent(props: {
	data: EventPickerData;
	canManage: boolean;
	canAdd: boolean;
}) {
	const { view, busy } = useViewEvent();
	const [query, setQuery] = createSignal("");
	const all = () => choices(props.data);
	const rows = () => matching(all(), query());

	return (
		<Show
			when={all().length > 0}
			fallback={
				// No events, and no orders without one: nothing to show at all.
				<section
					aria-label="No events yet"
					class={cn(adminCard, "mx-auto max-w-xl px-6 py-14 text-center")}
				>
					<span class="mx-auto flex size-12 items-center justify-center rounded-full bg-petal-50 text-petal-700">
						<AdminIcons.events class="size-6" />
					</span>
					<h1 class="mt-4 font-display type-soft text-2xl font-semibold">
						No events yet
					</h1>
					<p class="mx-auto mt-2 max-w-sm text-sm text-petal-900/70">
						The shop is view only and isn’t taking orders. Add an event and make
						it current: its orders, reports, cards and florists’ bouquets show
						here.
					</p>
					<Show when={props.canAdd}>
						<Link
							to="/admin/events/$eventId"
							params={{ eventId: "new" }}
							class={cn(adminButton.primary, "mt-6")}
						>
							+ Add an event
						</Link>
					</Show>
				</section>
			}
		>
			<div class="mx-auto max-w-5xl pb-16">
				<PageHeader
					title="Choose an event"
					description="Orders, reports, cards and florists’ bouquets show one event at a time. Pick the one to work on; you can switch any time from the top bar."
					actions={
						<Show when={props.canManage}>
							<Link to="/admin/events" class={adminButton.secondary}>
								<AdminIcons.events class="size-4" />
								Manage events
							</Link>
						</Show>
					}
				/>
				<label class="mb-3 flex h-11 items-center gap-2.5 rounded-xl border border-petal-200 bg-white px-3 focus-within:border-petal-500 focus-within:ring-2 focus-within:ring-petal-500/30">
					<SearchIcon class="size-4 shrink-0 text-petal-900/45" />
					<span class="sr-only">Search by event name</span>
					<input
						type="search"
						value={query()}
						onInput={(e) => setQuery(e.currentTarget.value)}
						placeholder="Search by event name…"
						class="h-full w-full bg-transparent text-base outline-none placeholder:text-petal-900/40 sm:text-sm"
					/>
				</label>
				<div class={cn(adminCard, "overflow-hidden")}>
					<table class="w-full text-left text-sm">
						<thead class="border-b border-petal-100 text-xs text-petal-900/60">
							<tr>
								<th scope="col" class="px-5 py-3 font-medium">
									Event
								</th>
								<th scope="col" class="px-5 py-3 font-medium">
									Status
								</th>
								<th
									scope="col"
									class="hidden px-5 py-3 font-medium sm:table-cell"
								>
									Delivery
								</th>
								<th
									scope="col"
									class="hidden px-5 py-3 text-right font-medium sm:table-cell"
								>
									Orders
								</th>
							</tr>
						</thead>
						<tbody class="divide-y divide-petal-100">
							<For
								each={rows()}
								fallback={
									<tr>
										<td
											colspan="4"
											class="px-5 py-10 text-center text-petal-900/55"
										>
											No event matches “{query().trim()}”
										</td>
									</tr>
								}
							>
								{(choice) => (
									<tr
										class="cursor-pointer transition-colors hover:bg-petal-50"
										onClick={() => !busy() && void view(choice.id)}
									>
										<td class="px-5 py-3.5">
											<button
												type="button"
												disabled={busy()}
												onClick={(e) => {
													e.stopPropagation();
													void view(choice.id);
												}}
												class="flex items-center gap-2.5 rounded text-left font-medium text-petal-900 underline decoration-petal-900/25 underline-offset-4 outline-none hover:decoration-petal-900 focus-visible:ring-2 focus-visible:ring-petal-500"
											>
												<StatusDot status={choice.status} />
												{choice.name}
											</button>
											<span class="mt-0.5 block pl-[1.125rem] text-xs tabular-nums text-petal-900/60 sm:hidden">
												{choice.detail}
											</span>
										</td>
										<td class="px-5 py-3.5">
											<Show
												when={choice.status !== "none" && choice.status}
												fallback={<span class="text-petal-900/50">—</span>}
											>
												{(status) => <EventStatusBadge status={status()} />}
											</Show>
										</td>
										<td class="hidden px-5 py-3.5 tabular-nums text-petal-900/75 sm:table-cell">
											{choice.days}
										</td>
										<td class="hidden px-5 py-3.5 text-right tabular-nums text-petal-900/75 sm:table-cell">
											{choice.orders.toLocaleString()}
										</td>
									</tr>
								)}
							</For>
						</tbody>
					</table>
				</div>
				<p class="mt-3 text-sm tabular-nums text-petal-900/60">
					Showing {rows().length} of {all().length}
				</p>
			</div>
		</Show>
	);
}

function CheckIcon(props: { class?: string }) {
	return (
		<svg
			aria-hidden="true"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			stroke-width="2"
			stroke-linecap="round"
			stroke-linejoin="round"
			class={props.class}
		>
			<path d="m5 12.5 4.5 4.5L19 7.5" />
		</svg>
	);
}

/**
 * Above a page of one event's orders, when it isn't the current event: what
 * you're looking at, and the way back to the event under way.
 */
export function ViewedEventNotice(props: { data: EventPickerData }) {
	const { view, busy } = useViewEvent();
	const shown = () => viewing(props.data);
	const current = () =>
		props.data.events.find((event) => event.id === props.data.currentId);
	const message = () => {
		if (props.data.needsChoice || !props.data.currentId) return "";
		const event = shown();
		if (!event)
			return props.data.events.length
				? "You’re looking at orders placed while no event was current."
				: "";
		const now = current();
		if (event.status === "done")
			return now
				? `${event.name} is done. You’re looking at its orders: changes and printing here are for ${event.name}, not ${now.name}.`
				: `${event.name} is done. You’re looking at its orders.`;
		if (event.status === "upcoming")
			return now
				? `${event.name} hasn’t started yet, so it has no orders. New orders go to ${now.name}.`
				: `${event.name} hasn’t started yet. Its orders show here, numbered from #1, once its admin start comes.`;
		return "";
	};

	return (
		<Show when={message()}>
			<section
				aria-label="Event in view"
				class={cn(
					"mb-6 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border px-4 py-3 text-sm print:hidden",
					shown()?.status === "done"
						? "border-warning-foreground/35 bg-warning text-petal-900"
						: "border-petal-200 bg-petal-50 text-petal-900/80",
				)}
			>
				<AdminIcons.events
					class={cn(
						"size-5 shrink-0",
						shown()?.status === "done"
							? "text-warning-foreground"
							: "text-petal-700",
					)}
				/>
				<p class="min-w-0 flex-1 basis-60">{message()}</p>
				<Show
					when={(() => {
						const now = current();
						return now && now.id !== props.data.viewingId ? now : undefined;
					})()}
				>
					{(now) => (
						<button
							type="button"
							class={cn(adminButton.secondary, "shrink-0")}
							disabled={busy()}
							onClick={() => void view(now().id)}
						>
							Back to {now().name}
						</button>
					)}
				</Show>
			</section>
		</Show>
	);
}
