import {
	createFileRoute,
	Link,
	notFound,
	useNavigate,
} from "@tanstack/solid-router";
import { createSignal, For, Index, Show } from "solid-js";
import { createStore } from "solid-js/store";
import { needsFor, ViewOnlyNote } from "~/components/admin/access";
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
	type CategoryKind,
	DETAIL_FIELDS_MAX,
	DETAIL_LABEL_MAX,
} from "~/lib/arrangements";
import { editorCrumbs, field } from "~/lib/crumbs";
import { can } from "~/lib/permissions";
import { cn } from "~/lib/utils";
import {
	deleteArrangementTypeFn,
	getArrangementTypeAdmin,
	saveArrangementTypeFn,
} from "~/server/admin/arrangement-types";

export const Route = createFileRoute("/admin/_dashboard/categories/$typeId")({
	beforeLoad: needsFor("catalog.view", "catalog.parts"),
	staticData: {
		crumbs: editorCrumbs("New category", "Untitled category", field("name")),
	},
	loader: async ({ params }) => {
		if (params.typeId === "new") return null;
		const type = await getArrangementTypeAdmin({ data: params.typeId });
		if (!type) throw notFound();
		return type;
	},
	// The form copies what's loaded once, so it must never open on a kept
	// copy that's refreshed behind it: drop it on leaving, load anew each time.
	gcTime: 0,
	component: ArrangementTypeEditor,
});

/** The two kinds, worded for the owner rather than for code. */
const KINDS: { value: CategoryKind; title: string; text: string }[] = [
	{
		value: "made",
		title: "Made by our florists",
		text: "Arranged from flowers, like bouquets and corsages. Each one lists its flowers and goes on the florists’ sheets.",
	},
	{
		value: "ready",
		title: "Ready-made items",
		text: "Things you buy or keep in stock, like Lego flowers, eternal flowers or stuffed toys. No flowers to list and no florist needed.",
	},
];

/**
 * One tap adds these; most ready-made items need one or two. Toys and Lego
 * use the first ones, pastries the last.
 */
const SUGGESTED_DETAILS = [
	"Pieces",
	"Item code",
	"Height",
	"Box size",
	"Material",
	"Age",
	"Flavor",
	"Serves",
	"Allergens",
];

/** A row of the details list; `was` is its label when the form opened. */
interface DetailDraft {
	key: string;
	label: string;
	was?: string;
}

const count = (n: number, one: string, many: string) =>
	`${n} ${n === 1 ? one : many}`;

function ArrangementTypeEditor() {
	const access = Route.useRouteContext();
	const canEdit = () => can(access().user, "catalog.parts");
	const loaded = Route.useLoaderData();
	const params = Route.useParams();
	const { refresh, leave, stepBack } = useLeaveForm({
		routeId: Route.id,
		fallback: { to: "/admin/categories" },
	});
	const navigate = useNavigate();
	const isNew = () => params().typeId === "new";
	const [draft, setDraft] = createStore({
		savedName: loaded()?.name ?? "",
		name: loaded()?.name ?? "",
		pluralName: loaded()?.pluralName ?? "",
		description: loaded()?.description ?? "",
		// A new category is most likely the new kind of thing to sell.
		kind: (loaded()?.kind ?? "ready") as CategoryKind,
		hasWrapper: loaded()?.hasWrapper ?? true,
		details: (loaded()?.detailFields ?? []).map(
			(label): DetailDraft => ({ key: crypto.randomUUID(), label, was: label }),
		),
	});
	const [saving, setSaving] = createSignal(false);
	const usedIn = () => loaded()?.usedIn ?? 0;
	const sizeCount = () => loaded()?.sizeCount ?? 0;
	const kindChanged = () => !!loaded() && loaded()?.kind !== draft.kind;

	const hasDetail = (label: string) =>
		draft.details.some(
			(d) => d.label.trim().toLowerCase() === label.toLowerCase(),
		);
	const repeated = (index: number) => {
		const label = draft.details[index]?.label.trim().toLowerCase();
		return (
			!!label &&
			draft.details.some(
				(d, i) => i !== index && d.label.trim().toLowerCase() === label,
			)
		);
	};
	const addDetail = (label = "") => {
		if (draft.details.length >= DETAIL_FIELDS_MAX) return;
		setDraft("details", (list) => [
			...list,
			{ key: crypto.randomUUID(), label },
		]);
		if (!label)
			requestAnimationFrame(() =>
				document
					.querySelector<HTMLInputElement>("[data-detail-row]:last-child input")
					?.focus(),
			);
	};
	const moveDetail = (from: number, to: number) =>
		setDraft("details", (list) => {
			const next = [...list];
			const [row] = next.splice(from, 1);
			if (row) next.splice(to, 0, row);
			return next;
		});

	/** "Lego flower" → "Lego flowers", until the owner types their own. */
	const [pluralTouched, setPluralTouched] = createSignal(!!loaded());
	const setName = (name: string) => {
		setDraft("name", name);
		if (!pluralTouched())
			setDraft("pluralName", name.trim() ? `${name.trim()}s` : "");
	};

	const save = async (event: SubmitEvent) => {
		event.preventDefault();
		if (draft.details.some((_, i) => repeated(i))) {
			toastError(new Error("Two details have the same name. Change one."));
			return;
		}
		setSaving(true);
		try {
			const saved = await saveArrangementTypeFn({
				data: {
					id: isNew() ? "" : params().typeId,
					type: {
						name: draft.name,
						pluralName: draft.pluralName,
						description: draft.description,
						kind: draft.kind,
						hasWrapper: draft.hasWrapper,
						detailFields: draft.details.map((d) => ({
							label: d.label,
							...(d.was ? { was: d.was } : {}),
						})),
					},
				},
			});
			if (!saved) throw new Error("Couldn’t save the category.");
			toastSuccess(
				isNew()
					? `${saved.name} added. Now add its first product.`
					: "Changes saved.",
			);
			// The shop and the product editor read categories from the root route.
			await refresh();
			// A new category is empty until it has a product: start one, in it.
			if (isNew())
				await navigate({
					to: "/admin/products/$productId",
					params: { productId: "new" },
					search: { type: saved.id },
					replace: true,
				});
			else await leave();
		} catch (error) {
			toastError(error);
		} finally {
			setSaving(false);
		}
	};

	const deleteNote = () => {
		const reasons = [
			usedIn() > 0 && `${count(usedIn(), "product is", "products are")} in it`,
			sizeCount() > 0 && `${count(sizeCount(), "size is", "sizes are")} for it`,
		].filter(Boolean);
		return reasons.length
			? `${reasons.join(" and ")}, so it can’t be deleted until they’re moved to another category.`
			: "Its shop tab goes for good. Past orders keep its name.";
	};

	return (
		<form onSubmit={save} class="mx-auto max-w-3xl pb-24">
			<fieldset disabled={!canEdit()} class="contents">
				<Link
					to="/admin/categories"
					onClick={stepBack}
					class={cn(adminButton.ghost, "-ml-2 mb-2")}
				>
					← Categories
				</Link>
				<PageHeader
					title={
						isNew() ? "New category" : draft.savedName || "Untitled category"
					}
					description={
						isNew()
							? "A new kind of thing to sell, like Lego flowers or stuffed toys. It shows as a tab in the shop once it has a product."
							: undefined
					}
				/>
				<ViewOnlyNote access={access().user} permission="catalog.parts" />

				<section class={cn(adminCard, "grid gap-4 p-5 sm:grid-cols-2")}>
					<Field label="Name" hint="One of them, e.g. Lego flower.">
						<input
							value={draft.name}
							onInput={(e) => setName(e.currentTarget.value)}
							required
							maxLength={30}
							placeholder="e.g. Lego flower"
							class={adminInput}
						/>
					</Field>
					<Field label="Shop tab" hint="What the tab says, e.g. Lego flowers.">
						<input
							value={draft.pluralName}
							onInput={(e) => {
								setPluralTouched(true);
								setDraft("pluralName", e.currentTarget.value);
							}}
							required
							maxLength={40}
							placeholder="e.g. Lego flowers"
							class={adminInput}
						/>
					</Field>
					<Field
						label="Description"
						hint="Optional. Shown on each product in this category."
						class="sm:col-span-2"
					>
						<input
							value={draft.description}
							onInput={(e) => setDraft("description", e.currentTarget.value)}
							maxLength={120}
							placeholder="e.g. Flowers you build yourself, and they never wilt."
							class={adminInput}
						/>
					</Field>
				</section>

				<h2 class="mt-6 text-lg font-semibold">What are these?</h2>
				<p class="mb-3 text-sm text-petal-900/60">
					This decides what you fill in for each product.
				</p>
				<section class={cn(adminCard, "p-5")}>
					<fieldset>
						<legend class="sr-only">What are these?</legend>
						<div class="grid gap-2 sm:grid-cols-2">
							<For each={KINDS}>
								{(kind) => (
									<label class="cursor-pointer">
										<input
											type="radio"
											name="kind"
											value={kind.value}
											checked={draft.kind === kind.value}
											onChange={() => setDraft("kind", kind.value)}
											class="peer sr-only"
										/>
										<span class="flex h-full flex-col gap-1 rounded-xl border border-petal-200 bg-white px-4 py-3 text-sm transition-colors hover:border-petal-300 peer-checked:border-petal-700 peer-checked:bg-petal-50 peer-checked:shadow-[inset_0_0_0_1px] peer-checked:shadow-petal-700 peer-focus-visible:ring-2 peer-focus-visible:ring-petal-500">
											<span class="font-semibold">{kind.title}</span>
											<span class="text-petal-900/65">{kind.text}</span>
										</span>
									</label>
								)}
							</For>
						</div>
					</fieldset>
					<Show when={draft.kind === "made"}>
						<div class="mt-4 flex flex-col gap-1">
							<Toggle
								label="Comes in a wrapper"
								checked={draft.hasWrapper}
								onChange={(checked) => setDraft("hasWrapper", checked)}
							/>
							<span class="text-xs text-petal-900/55">
								On for bouquets. Off for things that are worn, like corsages and
								boutonnières.
							</span>
						</div>
					</Show>
					<Show when={kindChanged() && usedIn() > 0}>
						<p class="mt-4 rounded-xl border border-warning-foreground/30 bg-warning px-3 py-2 text-sm text-warning-foreground">
							{draft.kind === "ready"
								? `Its ${count(usedIn(), "product", "products")} will stop showing flowers and wrappers, and new orders won’t go on florist sheets. Their flowers are kept, in case you change it back.`
								: `Its ${count(usedIn(), "product", "products")} will need flowers, and new orders will go on florist sheets.`}{" "}
							Orders already placed stay as they were ordered.
						</p>
					</Show>
				</section>

				<h2 class="mt-6 text-lg font-semibold">Details to show</h2>
				<p class="mb-3 text-sm text-petal-900/60">
					Facts shoppers see on each product, like Pieces: 179. You fill them in
					for each style, and every order keeps a copy. Optional.
				</p>
				<section class={cn(adminCard, "p-5")}>
					<Show
						when={draft.details.length > 0}
						fallback={
							<p class="mb-3 text-sm text-petal-900/55">No details yet.</p>
						}
					>
						<ol class="mb-3 flex flex-col gap-2">
							<Index each={draft.details}>
								{(detail, index) => (
									<li data-detail-row class="flex items-center gap-1.5">
										<input
											value={detail().label}
											onInput={(e) =>
												setDraft(
													"details",
													index,
													"label",
													e.currentTarget.value,
												)
											}
											maxLength={DETAIL_LABEL_MAX}
											placeholder="e.g. Pieces"
											aria-label={`Detail ${index + 1} name`}
											aria-invalid={repeated(index) ? "true" : undefined}
											class={cn(
												adminInput,
												"min-w-0 flex-1",
												repeated(index) &&
													"border-destructive focus-visible:border-destructive",
											)}
										/>
										<button
											type="button"
											class={adminButton.ghost}
											disabled={index === 0}
											onClick={() => moveDetail(index, index - 1)}
											aria-label={`Move ${detail().label || "this detail"} up`}
										>
											↑
										</button>
										<button
											type="button"
											class={adminButton.ghost}
											disabled={index === draft.details.length - 1}
											onClick={() => moveDetail(index, index + 1)}
											aria-label={`Move ${detail().label || "this detail"} down`}
										>
											↓
										</button>
										<button
											type="button"
											class={cn(adminButton.ghost, "text-error-foreground")}
											onClick={() =>
												setDraft("details", (list) =>
													list.filter((_, i) => i !== index),
												)
											}
											aria-label={`Remove ${detail().label || "this detail"}`}
										>
											✕
										</button>
									</li>
								)}
							</Index>
						</ol>
					</Show>
					<Show when={draft.details.some((_, i) => repeated(i))}>
						<p role="alert" class="mb-3 text-xs text-destructive">
							Two details have the same name.
						</p>
					</Show>
					<Show
						when={draft.details.length < DETAIL_FIELDS_MAX}
						fallback={
							<p class="text-xs text-petal-900/55">
								That’s the most a category can have ({DETAIL_FIELDS_MAX}).
							</p>
						}
					>
						<div class="flex flex-wrap items-center gap-2">
							<button
								type="button"
								class={adminButton.secondary}
								onClick={() => addDetail()}
							>
								+ Add detail
							</button>
							<For
								each={SUGGESTED_DETAILS.filter((label) => !hasDetail(label))}
							>
								{(label) => (
									<button
										type="button"
										onClick={() => addDetail(label)}
										class="inline-flex h-10 items-center rounded-full border border-dashed border-petal-300 px-3 text-sm text-petal-900/75 transition-colors hover:border-petal-500 hover:bg-petal-50 outline-none focus-visible:ring-2 focus-visible:ring-petal-500 sm:h-8"
									>
										+ {label}
									</button>
								)}
							</For>
						</div>
					</Show>
				</section>

				<Show when={draft.kind === "made"}>
					<p class="mt-4 text-xs text-petal-900/55">
						<Show
							when={sizeCount() > 0}
							fallback="No sizes for this category yet, so its products don’t show one. "
						>
							{count(sizeCount(), "size", "sizes")} for this category.{" "}
						</Show>
						Add or change them in{" "}
						<Link
							to="/admin/sizes"
							class="underline underline-offset-2 hover:text-petal-900"
						>
							Sizes
						</Link>
						.
					</p>
				</Show>

				<Show when={canEdit()}>
					<div class="fixed inset-x-0 bottom-0 z-30 border-t border-petal-100 bg-white/95 px-4 py-3 backdrop-blur lg:left-[var(--admin-sidebar,240px)]">
						<div class="mx-auto flex max-w-3xl items-center justify-end gap-2">
							<Show when={!isNew()}>
								<ConfirmButton
									class={cn(adminButton.danger, "mr-auto")}
									title={`Delete ${draft.savedName}?`}
									description={deleteNote()}
									confirmLabel="Delete category"
									onConfirm={async () => {
										try {
											await deleteArrangementTypeFn({
												data: { id: params().typeId },
											});
											toastSuccess("Category deleted.");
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
								to="/admin/categories"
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
										? "Add category"
										: "Save changes"}
							</button>
						</div>
					</div>
				</Show>
			</fieldset>
		</form>
	);
}
