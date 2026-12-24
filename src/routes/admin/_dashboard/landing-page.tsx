import { createFileRoute, Link, useRouter } from "@tanstack/solid-router";
import { createSignal, For, type JSX, Match, Show, Switch } from "solid-js";
import { createStore } from "solid-js/store";
import { needs } from "~/components/admin/access";

import {
	adminButton,
	adminCard,
	adminInput,
	PageHeader,
	SettingsSection,
	TextArea,
	toastError,
	toastSuccess,
} from "~/components/admin/ui";
import { ShopClosed } from "~/components/site/shop-closed";
import { formatDeliveryDate } from "~/lib/checkout";
import {
	isCalendarDate,
	shortDeliveryDate,
	tidyDates,
} from "~/lib/delivery-dates";
import {
	DEFAULT_LANDING,
	LANDING_LIMITS,
	type LandingPage,
	spokenDays,
} from "~/lib/landing";
import { can } from "~/lib/permissions";
import { cn } from "~/lib/utils";
import { getShopAdminFn, saveLandingFn } from "~/server/shop-status";

export const Route = createFileRoute("/admin/_dashboard/landing-page")({
	beforeLoad: needs("shop.view"),
	loader: () => getShopAdminFn(),
	head: () => ({ meta: [{ title: "Landing page · ORAIA Admin" }] }),
	component: LandingPageEditor,
});

/** The form as it's edited: points one per line. */
interface Draft extends Omit<LandingPage, "points"> {
	points: string;
}

const sameDays = (a: readonly string[], b: readonly string[]) =>
	a.length === b.length && a.every((day, i) => day === b[i]);

/**
 * The current event's landing page: what visitors see while it's fully
 * booked. The thank-you on the left, and on the right the form where people
 * say they'd like a bouquet at the event, with the days it offers. A live
 * preview beside it. The names people leave are on Interested buyers.
 */
function LandingPageEditor() {
	const initial = Route.useLoaderData();
	const router = useRouter();
	const context = Route.useRouteContext();
	const canChange = () => can(context().user, "shop.manage");
	const mode = () => initial().status.mode;
	const event = () => initial().event;
	const deliveryDates = () => event()?.deliveryDates ?? [];
	/** Names left for this event: the ones this page collects. */
	const wishCount = () =>
		initial().wishes.filter((wish) => wish.eventId === event()?.id).length;

	/** The page as a draft; its days start as the delivery days when it has none. */
	const toDraft = (page: LandingPage): Draft => ({
		...page,
		points: page.points.join("\n"),
		days: page.days.length ? page.days : [...deliveryDates()],
	});
	const fromDraft = (draft: Draft): LandingPage => ({
		...draft,
		points: draft.points
			.split("\n")
			.map((p) => p.trim())
			.filter(Boolean),
		// The same as the delivery days: follow them if they change later.
		days: sameDays(tidyDates(draft.days), deliveryDates())
			? []
			: tidyDates(draft.days),
	});

	const [saved, setSaved] = createSignal(
		toDraft(initial().landing ?? DEFAULT_LANDING),
	);
	const [draft, setDraft] = createStore<Draft>({ ...saved() });
	const [adding, setAdding] = createSignal("");
	const [saving, setSaving] = createSignal(false);

	const page = () => fromDraft(draft);
	const edited = () =>
		JSON.stringify(fromDraft(draft)) !== JSON.stringify(fromDraft(saved()));
	const isOriginal = () =>
		JSON.stringify(fromDraft(draft)) ===
		JSON.stringify(fromDraft(toDraft(DEFAULT_LANDING)));
	const missing = () =>
		!draft.heading.trim() ||
		!draft.message.trim() ||
		!draft.label.trim() ||
		!draft.title.trim() ||
		!draft.intro.trim() ||
		!draft.button.trim() ||
		!draft.thanks.trim() ||
		!draft.days.length;

	const addDay = () => {
		const date = adding();
		if (!isCalendarDate(date)) return toastError("Pick a day first.");
		if (draft.days.includes(date))
			return toastError(`${formatDeliveryDate(date)} is already on the list.`);
		if (draft.days.length >= LANDING_LIMITS.days)
			return toastError(
				`The form can offer up to ${LANDING_LIMITS.days} days.`,
			);
		setDraft("days", tidyDates([...draft.days, date]));
		setAdding("");
	};

	const save = async (submit: SubmitEvent) => {
		submit.preventDefault();
		const current = event();
		if (!current) return;
		setSaving(true);
		try {
			const next = await saveLandingFn({
				data: { eventId: current.id, landing: fromDraft(draft) },
			});
			setSaved(toDraft(next));
			setDraft({ ...toDraft(next) });
			await router.invalidate();
			toastSuccess(
				mode() === "closed"
					? "Saved. Shopping pages show the new landing page now."
					: `Saved. It shows when ${current.name} is fully booked.`,
			);
		} catch (error) {
			toastError(error);
		} finally {
			setSaving(false);
		}
	};

	return (
		<div class="mx-auto max-w-6xl pb-16">
			<PageHeader
				title="Landing page"
				description={
					<Show
						when={event()}
						fallback="What visitors see on the shop when the current event is fully booked."
					>
						{(current) => (
							<>
								What visitors see on the shop when{" "}
								<strong class="font-semibold text-petal-900">
									{current().name}
								</strong>{" "}
								is fully booked. Each event has its own.
							</>
						)}
					</Show>
				}
			/>

			<Show
				when={event()}
				fallback={
					<div class={cn(adminCard, "px-5 py-6")}>
						<p class="font-semibold">No events yet.</p>
						<p class="mt-1 text-sm text-petal-900/70">
							Each event has its own landing page. Add an event to set one up.
						</p>
						<Link to="/admin/events" class={cn(adminButton.secondary, "mt-4")}>
							Go to Events
						</Link>
					</div>
				}
			>
				{/* No event is current: say whose page this is, and how it goes live. */}
				<Show when={event() && event()?.status !== "current"}>
					<div
						class={cn(
							adminCard,
							"mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 text-sm",
						)}
					>
						<p class="min-w-0 flex-1">
							<strong class="font-semibold">No event is current.</strong> You’re
							editing {event()?.name}’s landing page (
							{event()?.status === "done" ? "done" : "upcoming"}). It shows once
							that event is current and fully booked.
						</p>
						<Link
							to="/admin/events/$eventId"
							params={{ eventId: event()?.id ?? "" }}
							class="shrink-0 rounded font-medium text-petal-700 underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-petal-500"
						>
							Open the event <span aria-hidden="true">→</span>
						</Link>
					</div>
				</Show>
				{/* Whether this page is live right now, and where to change that. */}
				<p
					class={cn(
						"mb-8 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl border px-4 py-3 text-sm",
						mode() === "closed"
							? "border-petal-200 bg-petal-50"
							: "border-petal-100 bg-white",
					)}
				>
					<span
						aria-hidden="true"
						class={cn(
							"size-2 shrink-0 rounded-full",
							mode() === "closed" ? "bg-petal-700" : "bg-petal-900/25",
						)}
					/>
					<span class="min-w-0 flex-1">
						<Switch>
							<Match when={mode() === "closed"}>
								<strong class="font-semibold">Showing now.</strong>{" "}
								{event()?.name} is fully booked, so shopping pages show this
								page.
							</Match>
							<Match when={mode() === "open"}>
								<strong class="font-semibold">Not showing now.</strong> The shop
								is taking orders. Visitors see this once {event()?.name} has its
								most orders.
							</Match>
							<Match when={mode() === "view"}>
								<strong class="font-semibold">Not showing now.</strong> The shop
								is view only, so the home page shows your bouquets with ways to
								message you.
							</Match>
						</Switch>
					</span>
					<Link
						to="/admin/shop"
						class="shrink-0 rounded font-medium text-petal-700 underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-petal-500"
					>
						Change on Shop <span aria-hidden="true">→</span>
					</Link>
				</p>

				<div class="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-start">
					<form onSubmit={save} class="grid min-w-0 gap-8">
						{/* The event's own details, filled in wherever they're typed. */}
						<div class={cn(adminCard, "px-5 py-4 text-sm")}>
							<p class="font-medium">Words that fill themselves in</p>
							<p class="mt-1 text-petal-900/70">
								Type these anywhere below and the page shows this event’s
								details, so the words stay right from event to event.
							</p>
							<dl class="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5">
								<dt>
									<code class="rounded-md bg-petal-50 px-1.5 py-0.5 font-medium text-petal-700">
										{"{event}"}
									</code>
								</dt>
								<dd class="text-petal-900/80">{event()?.name}</dd>
								<dt>
									<code class="rounded-md bg-petal-50 px-1.5 py-0.5 font-medium text-petal-700">
										{"{days}"}
									</code>
								</dt>
								<dd class="text-petal-900/80">
									{spokenDays(draft.days)}
									<span class="text-petal-900/55"> (the days on the form)</span>
								</dd>
							</dl>
						</div>
						<fieldset disabled={!canChange()} class="contents">
							<SettingsSection
								title="Left side: the message"
								description="The thank-you people see first. Leave a blank line between paragraphs."
							>
								<div class="grid gap-4 p-5">
									<Field id="landing-heading" label="Heading">
										<input
											id="landing-heading"
											class={adminInput}
											value={draft.heading}
											maxLength={LANDING_LIMITS.heading}
											onInput={(e) =>
												setDraft("heading", e.currentTarget.value)
											}
										/>
									</Field>
									<Field
										id="landing-message"
										label="Message"
										count={`${draft.message.length} / ${LANDING_LIMITS.message}`}
									>
										<TextArea
											id="landing-message"
											class={cn(
												adminInput,
												"h-auto min-h-48 py-2.5 leading-relaxed",
											)}
											value={draft.message}
											maxLength={LANDING_LIMITS.message}
											onInput={(e) =>
												setDraft("message", e.currentTarget.value)
											}
										/>
									</Field>
								</div>
							</SettingsSection>

							<SettingsSection
								title="Right side: the form"
								description="Where people leave their name for a bouquet at the event. Say what it means for them, like whether you hold one for them and when they pay."
								footer={
									<Show
										when={canChange()}
										fallback={
											<p class="me-auto text-sm text-petal-900/60">
												View only: changing this needs “Change the landing
												page”.
											</p>
										}
									>
										<button
											type="button"
											class={cn(adminButton.ghost, "me-auto")}
											disabled={isOriginal()}
											onClick={() => setDraft({ ...toDraft(DEFAULT_LANDING) })}
										>
											Use the original
										</button>
										<Show when={edited()}>
											<button
												type="button"
												class={adminButton.secondary}
												onClick={() => setDraft({ ...saved() })}
											>
												Undo changes
											</button>
										</Show>
										<button
											type="submit"
											class={adminButton.primary}
											disabled={saving() || !edited() || missing()}
										>
											{saving() ? "Saving…" : "Save landing page"}
										</button>
									</Show>
								}
							>
								<div class="grid gap-4 p-5">
									<div class="grid gap-4 sm:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
										<Field id="landing-label" label="Tag">
											<input
												id="landing-label"
												class={adminInput}
												value={draft.label}
												maxLength={LANDING_LIMITS.label}
												onInput={(e) =>
													setDraft("label", e.currentTarget.value)
												}
											/>
										</Field>
										<Field id="landing-button" label="Button">
											<input
												id="landing-button"
												class={adminInput}
												value={draft.button}
												maxLength={LANDING_LIMITS.button}
												onInput={(e) =>
													setDraft("button", e.currentTarget.value)
												}
											/>
										</Field>
									</div>
									<Field id="landing-title" label="Title">
										<input
											id="landing-title"
											class={adminInput}
											value={draft.title}
											maxLength={LANDING_LIMITS.title}
											onInput={(e) => setDraft("title", e.currentTarget.value)}
										/>
									</Field>
									<Field id="landing-intro" label="Text">
										<TextArea
											id="landing-intro"
											class={cn(
												adminInput,
												"h-auto min-h-24 py-2.5 leading-relaxed",
											)}
											value={draft.intro}
											maxLength={LANDING_LIMITS.intro}
											onInput={(e) => setDraft("intro", e.currentTarget.value)}
										/>
									</Field>
									<Field
										id="landing-points"
										label="Points"
										hint={`One per line, up to ${LANDING_LIMITS.points}. When a point has two sentences, the first is bold.`}
									>
										<TextArea
											id="landing-points"
											aria-describedby="landing-points-hint"
											class={cn(
												adminInput,
												"h-auto min-h-24 py-2.5 leading-relaxed",
											)}
											value={draft.points}
											onInput={(e) => setDraft("points", e.currentTarget.value)}
										/>
									</Field>

									<fieldset class="grid gap-2">
										<legend class="mb-1.5 text-sm font-medium">
											Days people can pick
										</legend>
										<Show
											when={draft.days.length}
											fallback={
												<p class="text-sm text-error-foreground">
													Add at least one day.
												</p>
											}
										>
											<ul class="flex flex-wrap gap-2">
												<For each={draft.days}>
													{(day) => (
														<li class="inline-flex h-9 items-center gap-1 rounded-full border border-petal-200 bg-white ps-3.5 pe-1 text-sm font-medium">
															{shortDeliveryDate(day)}
															<button
																type="button"
																class="inline-flex size-7 items-center justify-center rounded-full text-petal-900/60 outline-none hover:bg-petal-100 hover:text-petal-900 focus-visible:ring-2 focus-visible:ring-petal-500"
																aria-label={`Remove ${shortDeliveryDate(day)}`}
																onClick={() =>
																	setDraft(
																		"days",
																		draft.days.filter((d) => d !== day),
																	)
																}
															>
																<span aria-hidden="true">×</span>
															</button>
														</li>
													)}
												</For>
											</ul>
										</Show>
										<div class="mt-1 flex flex-wrap items-end gap-2">
											<label class="flex min-w-44 flex-1 flex-col gap-1.5 text-sm text-petal-900/70">
												Add a day
												<input
													type="date"
													class={adminInput}
													value={adding()}
													onInput={(e) => setAdding(e.currentTarget.value)}
													// Enter adds the day rather than saving the form.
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
												onClick={addDay}
											>
												Add
											</button>
										</div>
										<p class="text-sm text-petal-900/60">
											<Show
												when={!sameDays(tidyDates(draft.days), deliveryDates())}
												fallback="The event’s delivery days. Changing them here changes only this form."
											>
												Only this form offers these days; the event’s delivery
												days stay as they are.{" "}
												<button
													type="button"
													class="rounded font-medium text-petal-700 underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-petal-500"
													onClick={() => setDraft("days", [...deliveryDates()])}
												>
													Use the delivery days
												</button>
											</Show>
										</p>
									</fieldset>

									<Field
										id="landing-thanks"
										label="Thank-you note"
										hint="Shown under “Thank you, Ana!” once they’ve sent the form."
									>
										<TextArea
											id="landing-thanks"
											aria-describedby="landing-thanks-hint"
											class={cn(
												adminInput,
												"h-auto min-h-20 py-2.5 leading-relaxed",
											)}
											value={draft.thanks}
											maxLength={LANDING_LIMITS.thanks}
											onInput={(e) => setDraft("thanks", e.currentTarget.value)}
										/>
									</Field>
								</div>
							</SettingsSection>
						</fieldset>

						{/* The names left on this page have their own table. */}
						<Link
							to="/admin/interested"
							search={{ event: event()?.id }}
							class="group flex items-center gap-4 rounded-2xl border border-petal-100 bg-white px-5 py-4 transition-colors outline-none hover:border-petal-200 hover:bg-petal-50/60 focus-visible:ring-2 focus-visible:ring-petal-500"
						>
							<span class="min-w-0 flex-1">
								<span class="block font-semibold">
									Interested buyers{" "}
									<span class="font-normal tabular-nums text-petal-900/55">
										({wishCount()})
									</span>
								</span>
								<span class="mt-0.5 block text-sm text-petal-900/65">
									People who left their name on {event()?.name}’s page. See,
									search and copy them on their own page.
								</span>
							</span>
							<span
								aria-hidden="true"
								class="text-petal-700 transition-transform group-hover:translate-x-0.5"
							>
								→
							</span>
						</Link>
					</form>

					{/* What people see, updating as you type. */}
					<section
						aria-labelledby="landing-preview"
						class="min-w-0 lg:sticky lg:top-24"
					>
						<h2 id="landing-preview" class="text-lg font-semibold">
							Preview
						</h2>
						<p class="mt-0.5 text-sm text-petal-900/65">
							Updates as you type.
							<Show when={edited()}> Not saved yet.</Show>
						</p>
						<div class="mt-4 overflow-hidden rounded-2xl border border-petal-100 shadow-[0_12px_32px_-20px_rgb(92_31_49/0.35)]">
							<ShopClosed
								days={page().days.length ? page().days : deliveryDates()}
								heading={draft.heading || DEFAULT_LANDING.heading}
								message={draft.message || DEFAULT_LANDING.message}
								form={{
									label: draft.label || DEFAULT_LANDING.label,
									title: draft.title || DEFAULT_LANDING.title,
									intro: draft.intro || DEFAULT_LANDING.intro,
									points: page().points,
									button: draft.button || DEFAULT_LANDING.button,
									thanks: draft.thanks || DEFAULT_LANDING.thanks,
								}}
								eventName={event()?.name}
								preview
							/>
						</div>
					</section>
				</div>
			</Show>
		</div>
	);
}

/** A labelled control, with an optional hint under it or a count beside it. */
function Field(props: {
	id: string;
	label: string;
	hint?: string;
	count?: string;
	children: JSX.Element;
}) {
	return (
		<div class="flex flex-col gap-1.5">
			<span class="flex items-baseline justify-between gap-2">
				<label for={props.id} class="text-sm font-medium">
					{props.label}
				</label>
				<Show when={props.count}>
					<span class="text-xs tabular-nums text-petal-900/50">
						{props.count}
					</span>
				</Show>
			</span>
			{props.children}
			<Show when={props.hint}>
				<p id={`${props.id}-hint`} class="text-xs text-petal-900/60">
					{props.hint}
				</p>
			</Show>
		</div>
	);
}
