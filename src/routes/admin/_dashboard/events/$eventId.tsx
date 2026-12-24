import { createFileRoute, Link, notFound } from "@tanstack/solid-router";
import { createSignal, For, Show } from "solid-js";
import { createStore } from "solid-js/store";
import { needsFor, ViewOnlyNote } from "~/components/admin/access";

import { useLeaveForm } from "~/components/admin/leave-form";
import {
	adminButton,
	adminInput,
	ConfirmButton,
	PageHeader,
	SettingsRow,
	SettingsSection,
	TextArea,
	toastError,
	toastSuccess,
} from "~/components/admin/ui";
import { formatDeliveryDate } from "~/lib/checkout";
import { editorCrumbs, field } from "~/lib/crumbs";
import { isCalendarDate, tidyDates } from "~/lib/delivery-dates";
import {
	ADMIN_DAYS_AFTER_CLOSE,
	defaultAdminWindow,
	EVENT_DELIVERY_DATES_MAX,
	EVENT_MAX_ORDERS_LIMIT,
	EVENT_STATUSES,
	statusesAt,
} from "~/lib/events";
import { can } from "~/lib/permissions";
import { shopStamp } from "~/lib/time";
import { cn } from "~/lib/utils";
import {
	deleteEventFn,
	getEventAdmin,
	saveEventFn,
	viewEventFn,
} from "~/server/admin/events";

export const Route = createFileRoute("/admin/_dashboard/events/$eventId")({
	beforeLoad: needsFor("events.view", "events.manage"),
	staticData: {
		crumbs: editorCrumbs("New event", "Untitled event", field("name")),
	},
	loader: async ({ params }) => {
		if (params.eventId === "new") return null;
		const event = await getEventAdmin({ data: params.eventId });
		if (!event) throw notFound();
		return event;
	},
	// The form copies what's loaded once, so it must never open on a kept
	// copy that's refreshed behind it: drop it on leaving, load anew each time.
	gcTime: 0,
	component: EventEditor,
});

/**
 * One event: its name, when online ordering opens and closes, the days
 * bouquets are delivered, and where it is (upcoming, current or done).
 */
function EventEditor() {
	const access = Route.useRouteContext();
	const canEdit = () => can(access().user, "events.manage");
	const loaded = Route.useLoaderData();
	const params = Route.useParams();
	const { refresh, leave, stepBack } = useLeaveForm({
		routeId: Route.id,
		fallback: { to: "/admin/events" },
	});
	const isNew = () => params().eventId === "new";
	const [draft, setDraft] = createStore({
		savedName: loaded()?.name ?? "",
		name: loaded()?.name ?? "",
		ordersOpenAt: loaded()?.ordersOpenAt ?? "",
		ordersCloseAt: loaded()?.ordersCloseAt ?? "",
		adminStartAt: loaded()?.adminStartAt ?? "",
		adminEndAt: loaded()?.adminEndAt ?? "",
		deliveryDates: loaded()?.deliveryDates ?? ([] as string[]),
		notes: loaded()?.notes ?? "",
		maxOrders:
			loaded()?.maxOrders === null || loaded()?.maxOrders === undefined
				? ""
				: String(loaded()?.maxOrders),
	});
	const orders = () => loaded()?.orders ?? 0;
	const ordersTotal = () => loaded()?.ordersTotal ?? 0;
	/**
	 * Sets when ordering opens or closes. Admin times still at their
	 * defaults (or empty) move with it; ones the owner changed stay.
	 */
	const setOrdering = (
		key: "ordersOpenAt" | "ordersCloseAt",
		value: string,
	) => {
		const was = defaultAdminWindow(draft.ordersOpenAt, draft.ordersCloseAt);
		const follows = {
			adminStartAt:
				!draft.adminStartAt || draft.adminStartAt === was.adminStartAt,
			adminEndAt: !draft.adminEndAt || draft.adminEndAt === was.adminEndAt,
		};
		setDraft(key, value);
		const next = defaultAdminWindow(draft.ordersOpenAt, draft.ordersCloseAt);
		if (follows.adminStartAt) setDraft("adminStartAt", next.adminStartAt);
		if (follows.adminEndAt) setDraft("adminEndAt", next.adminEndAt);
	};
	/** Its status right now, as the form has its admin times. */
	const statusNow = () =>
		draft.adminStartAt && draft.adminEndAt
			? statusesAt(
					[
						{
							id: "this",
							ordersOpenAt: draft.ordersOpenAt,
							ordersCloseAt: draft.ordersCloseAt,
							adminStartAt: draft.adminStartAt,
							adminEndAt: draft.adminEndAt,
						},
					],
					shopStamp(),
				).this
			: null;
	const [adding, setAdding] = createSignal("");
	const [saving, setSaving] = createSignal(false);

	const addDay = () => {
		const date = adding();
		if (!isCalendarDate(date)) return toastError("Pick a day first.");
		if (draft.deliveryDates.includes(date))
			return toastError(`${formatDeliveryDate(date)} is already on the list.`);
		if (draft.deliveryDates.length >= EVENT_DELIVERY_DATES_MAX)
			return toastError(
				`An event can have up to ${EVENT_DELIVERY_DATES_MAX} delivery days.`,
			);
		setDraft("deliveryDates", tidyDates([...draft.deliveryDates, date]));
		setAdding("");
	};

	/** How its orders are numbered once it's current: afresh, or carrying on. */
	const numbering = () =>
		ordersTotal() > 0
			? `New orders carry on after its ${orders().toLocaleString()} ${orders() === 1 ? "order" : "orders"}`
			: "Its orders are numbered from #1";

	const save = async (event: SubmitEvent) => {
		event.preventDefault();
		await submit();
	};

	const submit = async () => {
		setSaving(true);
		try {
			const saved = await saveEventFn({
				data: {
					id: isNew() ? "" : params().eventId,
					event: {
						name: draft.name,
						ordersOpenAt: draft.ordersOpenAt,
						ordersCloseAt: draft.ordersCloseAt,
						adminStartAt: draft.adminStartAt,
						adminEndAt: draft.adminEndAt,
						deliveryDates: draft.deliveryDates,
						notes: draft.notes,
						maxOrders: draft.maxOrders.trim() || null,
					},
				},
			});
			if (!saved) throw new Error("Couldn’t save the event.");
			// Newly current: look at it, fresh, rather than the last one.
			const switched =
				saved.status === "current" && loaded()?.status !== "current";
			if (switched) await viewEventFn({ data: { id: saved.id } });
			toastSuccess(
				switched
					? `${saved.name} is the current event. ${numbering()}.`
					: saved.status !== (loaded()?.status ?? "upcoming")
						? `Saved. ${saved.name} is ${EVENT_STATUSES[saved.status].label.toLowerCase()} now.`
						: isNew()
							? `Event added. It’s ${EVENT_STATUSES[saved.status].label.toLowerCase()}.`
							: "Changes saved.",
			);
			await refresh();
			await leave();
		} catch (error) {
			toastError(error);
		} finally {
			setSaving(false);
		}
	};

	return (
		<form onSubmit={save} class="mx-auto max-w-3xl pb-28">
			<fieldset disabled={!canEdit()} class="contents">
				<PageHeader
					title={isNew() ? "New event" : draft.savedName || "Untitled event"}
					description={
						isNew()
							? "Name the event, then set when ordering runs and the days bouquets go out."
							: undefined
					}
					actions={
						<Show when={!isNew()}>
							<Link
								to="/admin/logs"
								search={{ area: "events", item: params().eventId }}
								class={adminButton.secondary}
							>
								Change history
							</Link>
						</Show>
					}
				/>
				<ViewOnlyNote access={access().user} permission="events.manage" />

				<div class="grid gap-10">
					<SettingsSection title="Event">
						<SettingsRow
							label="Name"
							for="event-name"
							description="As the shop calls it, with the year."
						>
							<input
								id="event-name"
								aria-describedby="event-name-hint"
								value={draft.name}
								onInput={(e) => setDraft("name", e.currentTarget.value)}
								required
								maxLength={80}
								placeholder="e.g. Battalion Hop 2026"
								class={adminInput}
							/>
						</SettingsRow>
					</SettingsSection>

					<SettingsSection
						title="Ordering"
						description="For customers: the shop opens for orders at the first time and stops at the second, by itself, on the shop’s clock (Manila time)."
					>
						<SettingsRow label="Opens" for="event-open">
							<input
								id="event-open"
								type="datetime-local"
								value={draft.ordersOpenAt}
								onInput={(e) =>
									setOrdering("ordersOpenAt", e.currentTarget.value)
								}
								required
								class={adminInput}
							/>
						</SettingsRow>
						<SettingsRow
							label="Closes"
							for="event-close"
							description="Orders stop at this time."
						>
							<input
								id="event-close"
								type="datetime-local"
								aria-describedby="event-close-hint"
								value={draft.ordersCloseAt}
								min={draft.ordersOpenAt || undefined}
								onInput={(e) =>
									setOrdering("ordersCloseAt", e.currentTarget.value)
								}
								required
								class={adminInput}
							/>
						</SettingsRow>
					</SettingsSection>

					<SettingsSection
						title="Admin"
						description={`For staff: the event is current from the first time to the second, so orders can still be fulfilled after customers stop ordering. It starts as ordering opens and ends ${ADMIN_DAYS_AFTER_CLOSE} days after it closes, unless you change them.`}
					>
						<SettingsRow
							label="Admin starts"
							for="event-admin-start"
							description="By the time ordering opens."
						>
							<input
								id="event-admin-start"
								type="datetime-local"
								value={draft.adminStartAt}
								max={draft.ordersOpenAt || undefined}
								onInput={(e) => setDraft("adminStartAt", e.currentTarget.value)}
								required
								class={adminInput}
							/>
						</SettingsRow>
						<SettingsRow
							label="Admin ends"
							for="event-admin-end"
							description="Then the event is done."
						>
							<input
								id="event-admin-end"
								type="datetime-local"
								value={draft.adminEndAt}
								min={draft.ordersCloseAt || undefined}
								onInput={(e) => setDraft("adminEndAt", e.currentTarget.value)}
								required
								class={adminInput}
							/>
						</SettingsRow>
						<SettingsRow
							label="Status"
							description="Set by the admin times. Only one event is current: if two overlap, the one taking orders is."
						>
							<p class="text-sm font-medium" aria-live="polite">
								{statusNow()
									? `${EVENT_STATUSES[statusNow() ?? "upcoming"].label} now`
									: "Set the admin times"}
							</p>
						</SettingsRow>
					</SettingsSection>

					<SettingsSection
						title="Most orders"
						description="While this event is current, the shop takes orders until it has this many, then shows it’s fully booked. Cancelled orders don’t count."
					>
						<SettingsRow
							label="Most orders"
							for="event-max-orders"
							description={
								isNew()
									? "Leave empty for no limit."
									: `${orders()} ${orders() === 1 ? "order" : "orders"} so far. Leave empty for no limit.`
							}
						>
							<input
								id="event-max-orders"
								type="number"
								inputMode="numeric"
								min={1}
								max={EVENT_MAX_ORDERS_LIMIT}
								step={1}
								aria-describedby="event-max-orders-hint"
								value={draft.maxOrders}
								onInput={(e) => setDraft("maxOrders", e.currentTarget.value)}
								placeholder="No limit"
								class={adminInput}
							/>
							<Show
								when={
									!isNew() &&
									draft.maxOrders.trim() &&
									Number(draft.maxOrders) <= orders()
								}
							>
								<p class="mt-1.5 text-sm text-warning-foreground">
									That’s no more than the orders it has, so it would be fully
									booked while current.
								</p>
							</Show>
						</SettingsRow>
					</SettingsSection>

					<SettingsSection
						title="Delivery days"
						description="The days bouquets are delivered to cadets. While this is the current event, checkout offers these days, and Delivery dates edits them."
					>
						<Show
							when={draft.deliveryDates.length}
							fallback={
								<p class="px-5 py-4 text-sm text-petal-900/60">
									No delivery days yet. Add at least one below.
								</p>
							}
						>
							<ul class="divide-y divide-petal-100">
								<For each={draft.deliveryDates}>
									{(date) => (
										<li class="flex items-center justify-between gap-3 px-5 py-3">
											<span class="text-sm font-medium">
												{formatDeliveryDate(date)}
											</span>
											<button
												type="button"
												class={adminButton.ghost}
												onClick={() =>
													setDraft(
														"deliveryDates",
														draft.deliveryDates.filter((d) => d !== date),
													)
												}
												aria-label={`Remove ${formatDeliveryDate(date)}`}
											>
												Remove
											</button>
										</li>
									)}
								</For>
							</ul>
						</Show>
						<div class="flex flex-wrap items-end gap-2 bg-petal-50/60 px-5 py-4">
							<label class="flex min-w-48 flex-1 flex-col gap-1.5 text-sm font-medium">
								Add a day
								<input
									type="date"
									class={adminInput}
									value={adding()}
									min={draft.ordersOpenAt.slice(0, 10) || undefined}
									onInput={(e) => setAdding(e.currentTarget.value)}
									// Enter adds the day rather than saving the whole form.
									onKeyDown={(e) => {
										if (e.key === "Enter") {
											e.preventDefault();
											addDay();
										}
									}}
								/>
							</label>
							<button
								type="button"
								class={adminButton.secondary}
								disabled={!adding()}
								onClick={addDay}
							>
								Add
							</button>
						</div>
					</SettingsSection>

					<SettingsSection title="Notes">
						<div class="p-5">
							<label for="event-notes" class="sr-only">
								Notes
							</label>
							<TextArea
								id="event-notes"
								value={draft.notes}
								onInput={(e) => setDraft("notes", e.currentTarget.value)}
								maxLength={1000}
								rows={4}
								placeholder="Optional. Venue, who to coordinate with, anything to remember for next year."
								class={cn(adminInput, "h-auto py-2.5 leading-relaxed")}
							/>
						</div>
					</SettingsSection>
				</div>

				<Show when={canEdit()}>
					<div class="fixed inset-x-0 bottom-0 z-30 border-t border-petal-100 bg-white/95 px-4 py-3 backdrop-blur lg:left-[var(--admin-sidebar,240px)]">
						<div class="mx-auto flex max-w-3xl items-center justify-end gap-2">
							<Show when={!isNew() && ordersTotal() > 0}>
								<p class="mr-auto max-w-xs text-xs text-petal-900/70">
									{loaded()?.status === "done"
										? "It has orders, so it stays to keep them together."
										: "It has orders, so it stays. It turns done after its admin end."}
								</p>
							</Show>
							<Show when={!isNew() && ordersTotal() === 0}>
								<ConfirmButton
									class={cn(adminButton.danger, "mr-auto")}
									title={`Delete ${draft.savedName}?`}
									description="It goes for good. Its change history stays on Logs."
									confirmLabel="Delete event"
									onConfirm={async () => {
										try {
											await deleteEventFn({ data: { id: params().eventId } });
											toastSuccess("Event deleted.");
											await refresh();
											await leave();
										} catch (error) {
											toastError(error);
										}
									}}
								>
									Delete
								</ConfirmButton>
							</Show>
							<Link
								to="/admin/events"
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
								{saving() ? "Saving…" : isNew() ? "Add event" : "Save changes"}
							</button>
						</div>
					</div>
				</Show>
			</fieldset>
		</form>
	);
}
