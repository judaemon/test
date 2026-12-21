import { createFileRoute, useRouter } from "@tanstack/solid-router";
import { createSignal, For, Show } from "solid-js";

import { needs } from "~/components/admin/access";
import {
	adminButton,
	adminCard,
	adminInput,
	ConfirmButton,
	Field,
	PageHeader,
	toastError,
	toastSuccess,
} from "~/components/admin/ui";
import { ColorSwatch } from "~/components/order/company-label";
import { PasswordInput } from "~/components/ui/password-input";
import { COMPANIES, companyColor } from "~/lib/cadets";
import {
	ACCOUNT_NAME_MAX,
	accountNameProblem,
	COLLECTOR_NAME_MAX,
	COLLECTOR_PASSWORD_MIN,
	collectorPasswordProblem,
	generateCollectorPassword,
	normalizeAccountName,
} from "~/lib/collectors";
import { can } from "~/lib/permissions";
import { cn } from "~/lib/utils";
import {
	type CollectorSummary,
	createCollectorFn,
	listCollectorsFn,
	removeCollectorFn,
	resetCollectorPasswordFn,
	updateCollectorFn,
} from "~/server/admin/collectors";

export const Route = createFileRoute("/admin/_dashboard/collectors")({
	beforeLoad: needs("collectors.view"),
	loader: { handler: () => listCollectorsFn(), staleReloadMode: "blocking" },
	head: () => ({ meta: [{ title: "Cash collectors · ORAIA Admin" }] }),
	component: CollectorsPage,
});

/** "Supshop 2030" → "supshop2030": the account name the owner suggested. */
const suggestedAccount = (company: string, event: string) =>
	normalizeAccountName(`${company}${event}`).replace(/[^a-z0-9]/g, "");

function CollectorsPage() {
	const data = Route.useLoaderData();
	const context = Route.useRouteContext();
	const router = useRouter();
	const canManage = () =>
		can(context().user, "collectors.manage") &&
		can(context().user, "orders.payments");
	/** The account being edited, "new" while adding one, or none. */
	const [editing, setEditing] = createSignal<CollectorSummary | "new">();
	const [resetting, setResetting] = createSignal<CollectorSummary>();
	const signInLink = () =>
		typeof window === "undefined"
			? "/collect"
			: `${window.location.origin}/collect`;

	const done = async (message: string) => {
		toastSuccess(message);
		setEditing(undefined);
		setResetting(undefined);
		await router.invalidate();
	};

	return (
		<div class="mx-auto max-w-4xl pb-16">
			<PageHeader
				title="Cash collectors"
				description={
					<>
						Accounts for each company’s S4/R4 who collect cash. They sign in at{" "}
						<button
							type="button"
							class="font-medium text-petal-700 underline underline-offset-2"
							onClick={async () => {
								await navigator.clipboard?.writeText(signInLink());
								toastSuccess("Sign-in link copied.");
							}}
						>
							{signInLink()}
						</button>{" "}
						with the account name and password you set, and see only their
						company’s cash orders for their event. Everything they mark shows in
						each order’s history.
					</>
				}
				actions={
					<Show when={canManage() && editing() !== "new"}>
						<button
							type="button"
							class={adminButton.primary}
							onClick={() => setEditing("new")}
						>
							Add a collector
						</button>
					</Show>
				}
			/>

			<Show when={editing() === "new"}>
				<CollectorForm
					events={data().events}
					onCancel={() => setEditing(undefined)}
					onSaved={() =>
						done("Collector added. Send them the link and password.")
					}
				/>
			</Show>

			<Show
				when={data().collectors.length > 0}
				fallback={
					<Show when={editing() !== "new"}>
						<p
							class={cn(
								adminCard,
								"px-5 py-10 text-center text-sm text-petal-900/60",
							)}
						>
							No cash collectors yet.
						</p>
					</Show>
				}
			>
				<ul class="grid gap-3">
					<For each={data().collectors}>
						{(collector) => (
							<Show
								when={
									editing() !== "new" &&
									(editing() as CollectorSummary | undefined)?.userId ===
										collector.userId
								}
								fallback={
									<li class={cn(adminCard, "px-5 py-4")}>
										<div class="flex flex-wrap items-start justify-between gap-3">
											<div class="min-w-0">
												<p class="font-semibold">{collector.name}</p>
												<p class="mt-0.5 flex flex-wrap items-center gap-x-2 text-sm text-petal-900/70">
													<span class="inline-flex items-center gap-1.5">
														<ColorSwatch
															color={companyColor(collector.company)}
															class="size-2.5"
														/>
														{collector.company}
													</span>
													<span aria-hidden="true">·</span>
													<Show
														when={collector.eventName}
														fallback={
															<span class="font-medium text-error-foreground">
																Event removed: choose another
															</span>
														}
													>
														{collector.eventName}
													</Show>
												</p>
												<p class="mt-1 text-sm text-petal-900/60">
													Account name{" "}
													<code class="rounded bg-petal-50 px-1.5 py-0.5 font-mono text-petal-900">
														{collector.accountName}
													</code>
												</p>
											</div>
											<Show when={canManage()}>
												<div class="flex flex-wrap gap-2">
													<button
														type="button"
														class={adminButton.secondary}
														onClick={() => setEditing(collector)}
													>
														Edit
													</button>
													<button
														type="button"
														class={adminButton.secondary}
														onClick={() =>
															setResetting(
																resetting()?.userId === collector.userId
																	? undefined
																	: collector,
															)
														}
													>
														Reset password
													</button>
													<ConfirmButton
														class={adminButton.danger}
														title={`Remove ${collector.name}?`}
														description="They’re signed out and can’t sign in again. The cash they marked stays in each order’s history."
														confirmLabel="Remove"
														onConfirm={async () => {
															try {
																await removeCollectorFn({
																	data: { userId: collector.userId },
																});
																await done(`${collector.name} removed.`);
															} catch (error) {
																toastError(error);
															}
														}}
													>
														Remove
													</ConfirmButton>
												</div>
											</Show>
										</div>
										<Show when={resetting()?.userId === collector.userId}>
											<ResetPassword
												collector={collector}
												onCancel={() => setResetting(undefined)}
												onSaved={() =>
													done(
														`New password set. ${collector.name} was signed out everywhere.`,
													)
												}
											/>
										</Show>
									</li>
								}
							>
								<CollectorForm
									collector={collector}
									events={data().events}
									onCancel={() => setEditing(undefined)}
									onSaved={() => done("Changes saved.")}
								/>
							</Show>
						)}
					</For>
				</ul>
			</Show>
		</div>
	);
}

function CollectorForm(props: {
	collector?: CollectorSummary;
	events: { id: string; name: string; status: string }[];
	onCancel: () => void;
	onSaved: () => void;
}) {
	const start = props.collector;
	const firstEvent =
		props.events.find((event) => event.status === "current") ?? props.events[0];
	const [company, setCompany] = createSignal(start?.company ?? "");
	const [eventId, setEventId] = createSignal(
		start?.eventName ? start.eventId : (firstEvent?.id ?? ""),
	);
	const [name, setName] = createSignal(start?.name ?? "");
	const [accountName, setAccountName] = createSignal(start?.accountName ?? "");
	// Follows company and event until the admin types their own.
	const [accountTyped, setAccountTyped] = createSignal(!!start);
	const [password, setPassword] = createSignal("");
	const [error, setError] = createSignal<string>();
	const [busy, setBusy] = createSignal(false);
	const eventName = () =>
		props.events.find((event) => event.id === eventId())?.name ?? "";
	const suggest = () => {
		if (!accountTyped() && company() && eventName())
			setAccountName(suggestedAccount(company(), eventName()));
		if (!start && company() && !name().trim()) setName(`${company()} S4/R4`);
	};
	const accountProblem = () =>
		accountName() ? accountNameProblem(accountName()) : undefined;

	const save = async (event: SubmitEvent) => {
		event.preventDefault();
		setError(undefined);
		if (!company()) return setError("Choose a company.");
		if (!eventId())
			return setError("Choose an event. Add one in Events first.");
		const problem = accountNameProblem(accountName());
		if (problem) return setError(`Account name: ${problem}`);
		if (!start) {
			const weak = collectorPasswordProblem(password(), {
				accountName: accountName(),
				company: company(),
				eventName: eventName(),
			});
			if (weak) return setError(weak);
		}
		setBusy(true);
		try {
			const details = {
				name: name(),
				accountName: accountName(),
				company: company(),
				eventId: eventId(),
			};
			if (start)
				await updateCollectorFn({ data: { userId: start.userId, ...details } });
			else
				await createCollectorFn({ data: { ...details, password: password() } });
			props.onSaved();
		} catch (failure) {
			setError(
				failure instanceof Error
					? failure.message
					: "Couldn’t save. Try again.",
			);
		} finally {
			setBusy(false);
		}
	};

	return (
		<form
			onSubmit={save}
			class={cn(adminCard, "mb-3 grid gap-4 px-5 py-5 sm:grid-cols-2")}
		>
			<h2 class="text-lg font-semibold sm:col-span-2">
				{start ? `Edit ${start.name}` : "Add a cash collector"}
			</h2>
			<Field label="Company">
				<select
					class={adminInput}
					value={company()}
					onChange={(event) => {
						setCompany(event.currentTarget.value);
						suggest();
					}}
				>
					<option value="" disabled selected={!company()}>
						Choose a company
					</option>
					<For each={COMPANIES}>
						{(option) => (
							<option value={option.name} selected={company() === option.name}>
								{option.name}
							</option>
						)}
					</For>
				</select>
			</Field>
			<Field
				label="Event"
				hint="They see this event’s orders only, even after it’s done."
			>
				<select
					class={adminInput}
					value={eventId()}
					onChange={(event) => {
						setEventId(event.currentTarget.value);
						suggest();
					}}
				>
					<Show when={props.events.length === 0}>
						<option value="">No events yet</option>
					</Show>
					<Show when={start && !start.eventName}>
						<option value="" selected={!eventId()} disabled>
							Removed event: choose another
						</option>
					</Show>
					<For each={props.events}>
						{(option) => (
							<option value={option.id} selected={eventId() === option.id}>
								{option.name}
								{option.status === "current" ? " (current)" : ""}
							</option>
						)}
					</For>
				</select>
			</Field>
			<Field label="Name" hint="Shown in order history when they mark cash.">
				<input
					class={adminInput}
					value={name()}
					maxLength={COLLECTOR_NAME_MAX}
					placeholder="Alfa S4/R4"
					required
					onInput={(event) => setName(event.currentTarget.value)}
				/>
			</Field>
			<Field
				label="Account name"
				hint="What they type to sign in. No spaces; capitals don’t matter."
			>
				<input
					class={adminInput}
					value={accountName()}
					maxLength={ACCOUNT_NAME_MAX}
					autocapitalize="none"
					autocomplete="off"
					spellcheck={false}
					placeholder="alfasupshop2030"
					required
					aria-invalid={accountProblem() ? "true" : undefined}
					onInput={(event) => {
						setAccountTyped(true);
						setAccountName(event.currentTarget.value);
					}}
				/>
			</Field>
			<Show when={accountProblem()}>
				<p class="-mt-2 text-xs text-error-foreground sm:col-start-2">
					{accountProblem()}
				</p>
			</Show>
			<Show when={!start}>
				<Field
					label="Password"
					hint={`At least ${COLLECTOR_PASSWORD_MIN} characters, and not made from the company, event or account name. Generate makes a strong one.`}
				>
					<PasswordInput
						class={adminInput}
						value={password()}
						autocomplete="new-password"
						required
						onInput={(event) => {
							setPassword(event.currentTarget.value);
							setError(undefined);
						}}
					/>
				</Field>
				<GeneratePassword
					password={password()}
					onGenerate={(made) => {
						setPassword(made);
						setError(undefined);
					}}
				/>
			</Show>
			<Show when={error()}>
				<p
					role="alert"
					class="rounded-xl bg-error px-3 py-2 text-sm text-error-foreground sm:col-span-2"
				>
					{error()}
				</p>
			</Show>
			<div class="flex justify-end gap-2 sm:col-span-2">
				<button
					type="button"
					class={adminButton.secondary}
					onClick={props.onCancel}
				>
					Cancel
				</button>
				<button type="submit" class={adminButton.primary} disabled={busy()}>
					{busy() ? "Saving…" : start ? "Save" : "Add collector"}
				</button>
			</div>
		</form>
	);
}

function ResetPassword(props: {
	collector: CollectorSummary;
	onCancel: () => void;
	onSaved: () => void;
}) {
	const [password, setPassword] = createSignal("");
	const [error, setError] = createSignal<string>();
	const [busy, setBusy] = createSignal(false);
	const save = async (event: SubmitEvent) => {
		event.preventDefault();
		const weak = collectorPasswordProblem(password(), {
			accountName: props.collector.accountName,
			company: props.collector.company,
			eventName: props.collector.eventName ?? "",
		});
		if (weak) return setError(weak);
		setBusy(true);
		setError(undefined);
		try {
			await resetCollectorPasswordFn({
				data: { userId: props.collector.userId, password: password() },
			});
			props.onSaved();
		} catch (failure) {
			setError(
				failure instanceof Error
					? failure.message
					: "Couldn’t save. Try again.",
			);
		} finally {
			setBusy(false);
		}
	};
	return (
		<form
			onSubmit={save}
			class="mt-4 flex flex-wrap items-end gap-2 border-t border-petal-100 pt-4"
		>
			<Field label="New password" class="min-w-56 flex-1">
				<PasswordInput
					class={adminInput}
					value={password()}
					autocomplete="new-password"
					onInput={(event) => {
						setPassword(event.currentTarget.value);
						setError(undefined);
					}}
				/>
			</Field>
			<GeneratePassword
				password={password()}
				onGenerate={(made) => {
					setPassword(made);
					setError(undefined);
				}}
			/>
			<button
				type="button"
				class={adminButton.secondary}
				onClick={props.onCancel}
			>
				Cancel
			</button>
			<button type="submit" class={adminButton.primary} disabled={busy()}>
				{busy() ? "Saving…" : "Set password"}
			</button>
			<Show when={error()}>
				<p role="alert" class="w-full text-sm text-error-foreground">
					{error()}
				</p>
			</Show>
		</form>
	);
}

/**
 * Makes a strong password and shows it, so the admin can copy it to send.
 * It isn't kept anywhere: once saved, only a reset sets a new one.
 */
function GeneratePassword(props: {
	password: string;
	onGenerate: (password: string) => void;
}) {
	const [made, setMade] = createSignal("");
	return (
		<div class="flex flex-wrap items-center gap-2 self-end">
			<button
				type="button"
				class={adminButton.secondary}
				onClick={() => {
					const password = generateCollectorPassword();
					setMade(password);
					props.onGenerate(password);
				}}
			>
				Generate
			</button>
			<Show when={made() && made() === props.password}>
				<code class="rounded bg-petal-50 px-2 py-1 font-mono text-sm">
					{made()}
				</code>
				<button
					type="button"
					class={adminButton.ghost}
					onClick={async () => {
						await navigator.clipboard?.writeText(made());
						toastSuccess("Password copied.");
					}}
				>
					Copy
				</button>
			</Show>
		</div>
	);
}
