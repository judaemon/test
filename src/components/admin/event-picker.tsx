import * as DropdownMenu from "@kobalte/core/dropdown-menu";
import { useRouter } from "@tanstack/solid-router";
import { createSignal, For, Show } from "solid-js";

import { AdminIcons, adminButton, toastError } from "~/components/admin/ui";
import { shortDeliveryDate } from "~/lib/delivery-dates";
import { EVENT_STATUSES, type EventStatus } from "~/lib/events";
import { cn } from "~/lib/utils";
import { type getEventPickerFn, viewEventFn } from "~/server/admin/events";

export type EventPickerData = Awaited<ReturnType<typeof getEventPickerFn>>;
type PickerEvent = EventPickerData["events"][number];

/** The picker's id for orders placed when no event was current. */
const NO_EVENT = "none";

/**
 * Pages that show one event's orders. Everywhere else (the catalog, staff,
 * settings) is the same whichever event is in view.
 */
const EVENT_PAGES = [
	"/admin/orders",
	"/admin/order-log",
	"/admin/reports",
	"/admin/cards",
	"/admin/florists",
	"/admin/logs",
];
export const showsOneEvent = (pathname: string) =>
	EVENT_PAGES.some((page) => pathname.startsWith(page));

/** Switches the event in view, then loads every page's data again. */
export function useViewEvent() {
	const router = useRouter();
	const [busy, setBusy] = createSignal(false);
	const view = async (id: string) => {
		if (busy()) return;
		setBusy(true);
		try {
			await viewEventFn({ data: { id } });
			await router.invalidate();
		} catch (error) {
			toastError(error);
		} finally {
			setBusy(false);
		}
	};
	return { view, busy };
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

const itemClass =
	"flex w-full cursor-pointer select-none items-start gap-3 rounded-xl px-3 py-2.5 text-left text-sm text-petal-900/80 outline-none transition-colors data-[highlighted]:bg-petal-100 data-[highlighted]:text-petal-900 data-[checked]:text-petal-900";

/**
 * Top bar: which event's orders, reports and cards the admin shows. A new
 * event starts empty, numbered from #1; earlier ones stay a click away.
 */
export function EventPicker(props: {
	data: EventPickerData;
	canManage: boolean;
	onManage: () => void;
}) {
	const { view, busy } = useViewEvent();
	const shown = () => viewing(props.data);
	const label = () =>
		shown()?.name ?? (props.data.events.length ? "No event" : "All orders");
	const status = (): EventStatus | "none" => shown()?.status ?? "none";
	const statusWord = () => {
		const event = shown();
		return event ? `, ${EVENT_STATUSES[event.status].label.toLowerCase()}` : "";
	};
	const groups = () =>
		(["current", "upcoming", "done"] as const)
			.map((key) => ({
				key,
				events: props.data.events.filter((event) => event.status === key),
			}))
			.filter((group) => group.events.length > 0);

	return (
		<Show when={props.data.events.length > 0}>
			<DropdownMenu.Root placement="bottom-end" gutter={6}>
				<DropdownMenu.Trigger
					class={cn(
						"flex h-10 min-w-0 max-w-[8.5rem] items-center gap-1.5 rounded-full border border-petal-200 bg-white pr-2 pl-3 sm:max-w-[16rem] sm:gap-2 sm:pr-2.5 text-sm text-petal-900 outline-none transition-colors hover:border-petal-300 hover:bg-petal-50 focus-visible:ring-2 focus-visible:ring-petal-500 data-[expanded]:bg-petal-50",
						busy() && "opacity-60",
					)}
					aria-label={`Event in view: ${label()}${statusWord()}. Change event`}
				>
					<StatusDot status={status()} />
					<span class="min-w-0 truncate font-medium">{label()}</span>
					<svg
						aria-hidden="true"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						stroke-width="1.8"
						stroke-linecap="round"
						stroke-linejoin="round"
						class="size-4 shrink-0 text-petal-900/50"
					>
						<path d="m7 10 5 5 5-5" />
					</svg>
				</DropdownMenu.Trigger>
				<DropdownMenu.Portal>
					<DropdownMenu.Content class="z-50 max-h-[min(32rem,calc(100dvh-5rem))] w-[min(20rem,calc(100vw-1.5rem))] origin-[var(--kb-menu-content-transform-origin)] overflow-y-auto overscroll-contain rounded-2xl border border-petal-100 bg-white p-1.5 text-petal-900 shadow-[0_16px_40px_-16px_rgb(92_31_49/0.35)] outline-none data-[expanded]:animate-in data-[expanded]:fade-in-0 data-[expanded]:zoom-in-95 data-[closed]:animate-out data-[closed]:fade-out-0 data-[closed]:zoom-out-95">
						<p class="px-3 pt-2 pb-2.5 text-xs text-petal-900/70">
							Orders, reports, cards and florists’ bouquets show the event you
							pick here.
						</p>
						<DropdownMenu.RadioGroup
							value={props.data.viewingId ?? NO_EVENT}
							onChange={(id) => {
								if (id !== (props.data.viewingId ?? NO_EVENT)) void view(id);
							}}
						>
							<For each={groups()}>
								{(group) => (
									<DropdownMenu.Group class="pb-1">
										<DropdownMenu.GroupLabel class="px-3 pt-1.5 pb-1 text-[0.6875rem] font-medium uppercase tracking-[0.05em] text-petal-900/70">
											{EVENT_STATUSES[group.key].label}
										</DropdownMenu.GroupLabel>
										<For each={group.events}>
											{(event) => (
												<DropdownMenu.RadioItem
													value={event.id}
													class={itemClass}
													closeOnSelect
												>
													<StatusDot status={event.status} class="mt-1.5" />
													<span class="min-w-0 flex-1">
														<span class="block truncate font-medium">
															{event.name}
														</span>
														<span class="block text-xs tabular-nums text-petal-900/70">
															{ordersLabel(event.orders)} · {daysLabel(event)}
														</span>
													</span>
													<DropdownMenu.ItemIndicator class="mt-0.5 shrink-0 text-petal-700">
														<CheckIcon class="size-4" />
													</DropdownMenu.ItemIndicator>
												</DropdownMenu.RadioItem>
											)}
										</For>
									</DropdownMenu.Group>
								)}
							</For>
							<Show when={props.data.eventless > 0 || !shown()}>
								<DropdownMenu.Separator class="mx-1.5 my-1 border-petal-100" />
								<DropdownMenu.RadioItem
									value={NO_EVENT}
									class={itemClass}
									closeOnSelect
								>
									<StatusDot status="none" class="mt-1.5" />
									<span class="min-w-0 flex-1">
										<span class="block font-medium">No event</span>
										<span class="block text-xs tabular-nums text-petal-900/70">
											{ordersLabel(props.data.eventless)} placed while no event
											was current
										</span>
									</span>
									<DropdownMenu.ItemIndicator class="mt-0.5 shrink-0 text-petal-700">
										<CheckIcon class="size-4" />
									</DropdownMenu.ItemIndicator>
								</DropdownMenu.RadioItem>
							</Show>
						</DropdownMenu.RadioGroup>
						<Show when={props.canManage}>
							<DropdownMenu.Separator class="mx-1.5 my-1 border-petal-100" />
							<DropdownMenu.Item
								class="flex w-full cursor-pointer select-none items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm text-petal-900/80 outline-none transition-colors data-[highlighted]:bg-petal-100 data-[highlighted]:text-petal-900"
								onSelect={props.onManage}
							>
								<AdminIcons.events class="size-5" />
								Manage events
							</DropdownMenu.Item>
						</Show>
					</DropdownMenu.Content>
				</DropdownMenu.Portal>
			</DropdownMenu.Root>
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
				: `${event.name} hasn’t started yet. Its orders show here, numbered from #1, once you make it current.`;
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
