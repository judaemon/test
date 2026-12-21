import { createFileRoute, redirect } from "@tanstack/solid-router";
import { createSignal, onMount, Show } from "solid-js";

import { adminButton, adminInput, Field } from "~/components/admin/ui";
import { FlowerMark } from "~/components/site/brand";
import { PasswordInput } from "~/components/ui/password-input";
import { authClient } from "~/lib/auth-client";
import { collectorEmail } from "~/lib/collectors";
import { getCollectPageFn, getCollectSignInStateFn } from "~/server/collect";

/**
 * Where a company's cash collector signs in, with the account name and
 * password the admin gave them (Admin → Cash collectors).
 */
export const Route = createFileRoute("/collect/sign-in")({
	beforeLoad: async () => {
		const state = await getCollectSignInStateFn();
		if (state.collector) throw redirect({ to: "/collect" });
		return { other: state.other };
	},
	head: () => ({
		meta: [
			{ title: "Sign in · Cash collection · ORAIA" },
			{ name: "robots", content: "noindex, nofollow" },
		],
	}),
	component: CollectSignIn,
});

function CollectSignIn() {
	const context = Route.useRouteContext();
	const other = () => context().other;
	const [error, setError] = createSignal<string | null>(null);
	const [busy, setBusy] = createSignal(false);
	// Enabled once the page is interactive, so sign-in always goes through JS.
	const [ready, setReady] = createSignal(false);
	onMount(() => setReady(true));

	const handleSubmit = async (event: SubmitEvent) => {
		event.preventDefault();
		const form = new FormData(event.currentTarget as HTMLFormElement);
		const account = String(form.get("account") ?? "").trim();
		setBusy(true);
		setError(null);
		const { error: signInError } = await authClient.signIn.email({
			email: collectorEmail(account),
			password: String(form.get("password") ?? ""),
		});
		if (signInError) {
			setBusy(false);
			setError(
				signInError.status === 401
					? "That account name and password don’t match."
					: signInError.status === 429
						? "Too many tries. Wait a minute, then try again."
						: "Couldn’t sign in right now. Please try again.",
			);
			return;
		}
		// The account signed in, but it may not be a collector's (staff or a
		// shopper using this page): the list page turns those away.
		if (!(await getCollectPageFn())) {
			await authClient.signOut();
			setBusy(false);
			setError("That account isn’t set up for cash collection. Ask the admin.");
			return;
		}
		window.location.assign("/collect");
	};

	return (
		<main class="flex min-h-screen items-center justify-center bg-cream px-4 py-12 text-petal-900">
			<div class="w-full max-w-sm">
				<div class="mb-8 flex flex-col items-center gap-3 text-center">
					<FlowerMark class="size-12" />
					<h1 class="font-display type-soft text-3xl font-semibold">
						Cash collection
					</h1>
					<p class="text-sm text-petal-900/65">
						For company S4/R4 collecting cash for ORAIA orders.
					</p>
				</div>
				<Show when={other()}>
					{(account) => (
						<div
							role="note"
							class="mb-4 rounded-2xl border border-warning-foreground/30 bg-warning px-4 py-3 text-sm text-warning-foreground"
						>
							<p class="font-semibold">
								You’re signed in as {account().name}
								{account().staff ? " in the admin" : ""}.
							</p>
							<p class="mt-1">
								Signing in here as a collector signs you out of that account on
								this browser. To try the collector page, use a private window or
								another browser.
							</p>
						</div>
					)}
				</Show>
				<form
					method="post"
					onSubmit={handleSubmit}
					class="flex flex-col gap-4 rounded-3xl border border-petal-100 bg-white p-6 shadow-sm"
				>
					<Field label="Account name">
						<input
							name="account"
							required
							autocomplete="username"
							autocapitalize="none"
							autocorrect="off"
							spellcheck={false}
							class={adminInput}
						/>
					</Field>
					<Field label="Password">
						<PasswordInput
							name="password"
							required
							autocomplete="current-password"
							class={adminInput}
						/>
					</Field>
					<Show when={error()}>
						<p
							role="alert"
							class="rounded-xl bg-error px-3 py-2 text-sm text-error-foreground"
						>
							{error()}
						</p>
					</Show>
					<button
						type="submit"
						disabled={busy() || !ready()}
						class={`${adminButton.primary} w-full`}
					>
						{busy() ? "Signing in…" : "Sign in"}
					</button>
				</form>
				<p class="mt-6 text-center text-xs text-petal-900/50">
					Forgot your password? Ask the ORAIA admin to reset it.
				</p>
			</div>
		</main>
	);
}
