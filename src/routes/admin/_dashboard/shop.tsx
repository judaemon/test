import { createFileRoute, Link, useRouter } from "@tanstack/solid-router";
import { createSignal, For, Show } from "solid-js";
import { needs } from "~/components/admin/access";

import { ShopDataSection } from "~/components/admin/shop-data";
import {
	adminButton,
	PageHeader,
	SettingsRow,
	SettingsSection,
	Toggle,
	toastError,
	toastSuccess,
} from "~/components/admin/ui";
import { dateTimeLabel } from "~/lib/events";
import { can } from "~/lib/permissions";
import type { ShopMode } from "~/lib/shop-status";
import { cn } from "~/lib/utils";
import { setDedicationCardsFn } from "~/server/dedication-cards";
import { getShopAdminFn, setFullyBookedFn } from "~/server/shop-status";

export const Route = createFileRoute("/admin/_dashboard/shop")({
	beforeLoad: needs("shop.view"),
	loader: () => getShopAdminFn(),
	head: () => ({ meta: [{ title: "Shop · ORAIA Admin" }] }),
	component: ShopPage,
});

/** The three ways the shop runs, in the order an event goes through them. */
const MODES: { mode: ShopMode; title: string; text: string }[] = [
	{
		mode: "open",
		title: "Taking orders",
		text: "While the current event’s ordering is open and it has room: customers fill their bag, build bouquets and check out.",
	},
	{
		mode: "closed",
		title: "Fully booked",
		text: "Once the current event has its most orders: shopping pages show your fully booked message, and people can leave their name to buy at the event.",
	},
	{
		mode: "view",
		title: "View only",
		text: "When no event is current, or before its ordering opens and once it closes: the home page shows your bouquets to look at, with ways to message you. No bag, builder or checkout.",
	},
];

/**
 * Shop settings: how the shop runs right now, which follows the events, and,
 * with "Download the shop’s data", a full copy of it.
 */
function ShopPage() {
	const loaded = Route.useLoaderData();
	const context = Route.useRouteContext();
	const canExport = () => can(context().user, "data.export");
	const mode = () => loaded().status.mode;
	const event = () => loaded().event;

	/** Why it's in this mode, in a sentence or two. */
	const reason = () => {
		const current = event();
		const ordering = loaded().status.ordering;
		if (loaded().status.fullyBooked)
			return "You turned on fully booked, so shopping pages show the landing page until you turn it off.";
		if (!current) return "No event is current.";
		if (current.status !== "current")
			return `No event is current, so the shop is view only. ${current.name} is ${current.status === "done" ? "done" : "upcoming"}: an event is current between its admin start and end.`;
		if (ordering?.phase === "soon")
			return `${current.name} is current. Ordering opens ${dateTimeLabel(ordering.opensAt)}.`;
		if (ordering?.phase === "over")
			return `${current.name} is current, but its ordering closed ${dateTimeLabel(ordering.closesAt)}.`;
		const closes = ordering
			? ` Ordering closes ${dateTimeLabel(ordering.closesAt)}.`
			: "";
		if (current.maxOrders === null)
			return `${current.name} is current, with no most orders set.${closes}`;
		const left = current.maxOrders - current.orders;
		return left > 0
			? `${current.name} is current: ${current.orders} of ${current.maxOrders} orders, ${left} to go.${closes}`
			: `${current.name} is current and full: ${current.orders} orders, with ${current.maxOrders} the most.`;
	};

	return (
		<div class="mx-auto max-w-3xl pb-16">
			<PageHeader
				title="Shop"
				description="How the shop runs follows your events. Change the event, and the shop changes with it."
			/>
			<div class="grid gap-10">
				<SettingsSection
					title="Ordering"
					description="Orders already placed, payments and tracking keep working in every mode. Cancelled orders don’t count toward an event’s most."
					footer={
						<>
							<p class="me-auto text-sm text-petal-900/70">{reason()}</p>
							<Show
								when={event()}
								fallback={
									<Link to="/admin/events" class={adminButton.secondary}>
										Go to Events
									</Link>
								}
							>
								{(current) => (
									<Link
										to="/admin/events/$eventId"
										params={{ eventId: current().id }}
										class={adminButton.secondary}
									>
										Open the event
									</Link>
								)}
							</Show>
						</>
					}
				>
					<For each={MODES}>
						{(option) => {
							const now = () => mode() === option.mode;
							return (
								<SettingsRow
									class={cn(now() && "bg-petal-50/70")}
									label={option.title}
									description={option.text}
									extra={
										<Show when={option.mode === "closed"}>
											<Link
												to="/admin/landing-page"
												class="mt-1.5 inline-flex items-center gap-1 rounded text-sm font-medium text-petal-700 underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-petal-500"
											>
												Edit the fully booked message
												<span aria-hidden="true">→</span>
											</Link>
										</Show>
									}
									end
								>
									<Show when={now()}>
										<NowBadge mode={option.mode} />
									</Show>
								</SettingsRow>
							);
						}}
					</For>
				</SettingsSection>

				<FullyBookedSection
					on={loaded().status.fullyBooked === true}
					canChange={can(context().user, "shop.manage")}
				/>

				<DedicationCardsSection
					on={loaded().dedicationCards}
					canChange={can(context().user, "shop.manage")}
				/>

				<Show when={canExport()}>
					<ShopDataSection canImport={can(context().user, "data.import")} />
				</Show>
			</div>
		</div>
	);
}

/** Marks the mode the shop is in: green while orders come in, rose otherwise. */
function NowBadge(props: { mode: ShopMode }) {
	return (
		<span
			class={cn(
				"inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold",
				props.mode === "open"
					? "bg-success text-success-foreground"
					: "bg-petal-100 text-petal-700",
			)}
		>
			<span aria-hidden="true" class="size-1.5 rounded-full bg-current" />
			On now
		</span>
	);
}

/**
 * Fully booked by hand: the owner can show the landing page anytime, e.g.
 * to stop orders early, whatever the current event and its orders.
 */
function FullyBookedSection(props: { on: boolean; canChange: boolean }) {
	const router = useRouter();
	const [on, setOn] = createSignal(props.on);
	const [saving, setSaving] = createSignal(false);
	const change = async (next: boolean) => {
		setSaving(true);
		setOn(next);
		try {
			const saved = await setFullyBookedFn({ data: { on: next } });
			setOn(saved.fullyBooked === true);
			await router.invalidate();
			toastSuccess(
				next
					? "Fully booked is on. Shopping pages show the landing page now."
					: "Fully booked is off. The shop follows the event again.",
			);
		} catch (error) {
			setOn(!next);
			toastError(error);
		} finally {
			setSaving(false);
		}
	};
	return (
		<SettingsSection
			title="Fully booked"
			description="Turn it on anytime to stop new orders and show the landing page, where people can leave their name to buy at the event."
		>
			<SettingsRow
				label="Show the fully booked page"
				description={
					on()
						? "On: shopping pages show the landing page, whatever the event and its orders."
						: "Off: the shop turns fully booked by itself once the current event has its most orders."
				}
				extra={
					<Link
						to="/admin/landing-page"
						class="mt-1.5 inline-flex items-center gap-1 rounded text-sm font-medium text-petal-700 underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-petal-500"
					>
						Edit the landing page
						<span aria-hidden="true">→</span>
					</Link>
				}
				end
			>
				<Toggle
					label={on() ? "On" : "Off"}
					checked={on()}
					onChange={change}
					disabled={saving() || !props.canChange}
				/>
			</SettingsRow>
		</SettingsSection>
	);
}

/**
 * Whether shoppers write dedication cards at checkout. Off, checkout and
 * order edits tell them a free note card comes with the order instead.
 */
function DedicationCardsSection(props: { on: boolean; canChange: boolean }) {
	const [on, setOn] = createSignal(props.on);
	const [saving, setSaving] = createSignal(false);
	const change = async (next: boolean) => {
		setSaving(true);
		setOn(next);
		try {
			setOn(await setDedicationCardsFn({ data: { on: next } }));
			toastSuccess(
				next
					? "Shoppers can write dedication cards again."
					: "Dedication cards are off. Shoppers are told about the free note card.",
			);
		} catch (error) {
			setOn(!next);
			toastError(error);
		} finally {
			setSaving(false);
		}
	};
	return (
		<SettingsSection
			title="Checkout"
			description="Notes for the florist stay either way. Cards already written on orders still print."
		>
			<SettingsRow
				label="Dedication cards"
				description={
					on()
						? "Shoppers can add a free printed dedication card to each bouquet."
						: "Off: checkout says every order comes with a free note card to claim and write when they get their order."
				}
				end
			>
				<Toggle
					label={on() ? "On" : "Off"}
					checked={on()}
					onChange={change}
					disabled={saving() || !props.canChange}
				/>
			</SettingsRow>
		</SettingsSection>
	);
}
