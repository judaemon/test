import { createFileRoute, Link, notFound } from "@tanstack/solid-router";
import { createSignal, For, Index, onCleanup, onMount, Show } from "solid-js";
import { createStore, produce } from "solid-js/store";
import { needsFor, ViewOnlyNote } from "~/components/admin/access";
import { createCropper } from "~/components/admin/image-cropper";
import { useLeaveForm } from "~/components/admin/leave-form";
import { saveThumbnailFor } from "~/components/admin/photo-thumbnails";
import {
	newRecipeRow,
	type RecipeDraft,
	RecipeRows,
	toRecipeDraft,
} from "~/components/admin/recipe-rows";
import {
	adminButton,
	adminCard,
	adminInput,
	ConfirmButton,
	Field,
	PageHeader,
	TextArea,
	Toggle,
	toastError,
	toastSuccess,
} from "~/components/admin/ui";
import { WrapperList } from "~/components/admin/wrapper-select";
import { ZoomableImage } from "~/components/zoom/zoomable-image";
import {
	categoryHasWrapper,
	categoryNoun,
	DEFAULT_ARRANGEMENT,
	DETAIL_VALUE_MAX,
	findArrangementType,
	OPTION_NAME_MAX,
	OPTION_NAMES,
	optionExample,
	optionIsColor,
	productOptionName,
	productTakesCards,
	READY_NAME_MAX,
	sizesForType,
} from "~/lib/arrangements";
import { editorCrumbs, field } from "~/lib/crumbs";
import { findFlowerKind } from "~/lib/custom-bouquet";
import { randomFlowerCode } from "~/lib/flower-codes";
import { formatRecipeItem, sameRecipe } from "~/lib/flowers";
import { can } from "~/lib/permissions";
import {
	flowerCodeKey,
	formatReadyDate,
	PHOTO_CAPTION_MAX,
	PHOTO_TAGS,
	photoTag,
	preorderReadyDate,
	stockLabel,
	swatchBackground,
} from "~/lib/product";
import type { BouquetSize } from "~/lib/sizes";
import { slugify } from "~/lib/slug";
import { shopNow } from "~/lib/time";
import {
	useArrangementTypes,
	useCustomSettings,
	useSizes,
} from "~/lib/use-catalog";
import { cn } from "~/lib/utils";
import { watermarkPhoto } from "~/lib/watermark";
import {
	deleteProductFn,
	getAdminProductFn,
	listFlowerCodes,
	saveProductFn,
	uploadBouquetPhoto,
	uploadProductImage,
} from "~/server/admin/catalog";
import type { AdminProduct, PhotoTag, ProductVariant } from "~/types/product";

interface EditorSearch {
	/** Opens scrolled to this style, from a row on Signature bouquets. */
	color?: string;
	/** A new product starts in this category, e.g. from Categories → + Product. */
	type?: string;
}

export const Route = createFileRoute("/admin/_dashboard/products/$productId")({
	beforeLoad: needsFor("catalog.view", "catalog.arrangements"),
	staticData: {
		crumbs: editorCrumbs(
			"New product",
			"Untitled product",
			field("title", "product"),
		),
	},
	validateSearch: (search: Record<string, unknown>): EditorSearch => ({
		color: typeof search.color === "string" ? search.color : undefined,
		type:
			typeof search.type === "string" ? search.type.slice(0, 64) : undefined,
	}),
	loader: async ({ params }) => {
		const codes = await listFlowerCodes();
		if (params.productId === "new") return { product: null, codes };
		const product = await getAdminProductFn({ data: params.productId });
		if (!product) throw notFound();
		return { product, codes };
	},
	// The form copies the bouquet once, so it must never open on a kept
	// copy that's refreshed behind it: drop it on leaving, load anew each time.
	gcTime: 0,
	component: ProductEditor,
});

interface VariantDraft {
	/** Stable key for rendering; new colors have no `id` until saved. */
	key: string;
	id?: string;
	colorName: string;
	colorHex: string;
	/** Empty for a single color. */
	colorHex2: string;
	price: string;
	isAvailable: boolean;
	/** Ready-made bouquets; blank when made to order, with no limit. */
	readyStock: string;
	takesPreorders: boolean;
	/** Blank for no limit. */
	preorderSlots: string;
	/** How the pre-order's ready time is given, if at all. */
	readyMode: "" | "days" | "date";
	readyDays: string;
	/** `YYYY-MM-DD`. */
	readyDate: string;
	images: string[];
	/** Kept in step with `images`. */
	imageTags: PhotoTag[];
	/** Kept in step with `images`; "" for none. */
	imageCaptions: string[];
	/** Off: the style uses the bouquet's flowers. */
	ownRecipe: boolean;
	/** Kept while the switch is off, so turning it back on loses nothing. */
	recipe: RecipeDraft[];
	/** Wrappers from Admin → Wrappers, used together; may hold an unpicked "". */
	wrapperIds: string[];
	/** Shows the AI background note under this style's photos. */
	aiPhotos: boolean;
	/** Its category's details, by label, e.g. { Pieces: "179" }. */
	details: Record<string, string>;
}

/** A typed stock count; blank is no limit. */
const stockInput = (value: string) =>
	value.trim() === "" ? null : Number(value);

/** What the shop will say about a style as drafted, e.g. "Available · 5 left". */
function shopperSees(v: VariantDraft) {
	if (!v.isAvailable) return "Unavailable";
	const ready = stockInput(v.readyStock);
	const slots = stockInput(v.preorderSlots);
	const preorder = ready === 0 && v.takesPreorders;
	const stock = preorder ? slots : ready;
	const label = stockLabel({
		inStock: stock !== 0,
		preorder,
		...(stock === null ? {} : { stock }),
	} as ProductVariant);
	if (stock === 0) return label;
	if (!preorder) return label ? `Available · ${label}` : "Available";
	const readyBy = preorderReadyDate({
		readyInDays:
			v.readyMode === "days" ? Number(v.readyDays) || undefined : undefined,
		readyOn: v.readyMode === "date" ? v.readyDate : undefined,
	});
	return readyBy ? `${label} · ready ${formatReadyDate(readyBy)}` : label;
}

interface ProductDraft {
	title: string;
	description: string;
	/** An id from Admin → Arrangement types. */
	arrangement: string;
	size: BouquetSize | "";
	isVisible: boolean;
	/** Card & note at checkout as set here; null follows the category. */
	cards: boolean | null;
	/** What shoppers choose on a ready-made item ("Size"); blank for Color. */
	optionName: string;
	recipe: RecipeDraft[];
	variants: VariantDraft[];
	/** Shown to shoppers who open the arrangement's page. */
	notice: { enabled: boolean; image: string; text: string };
}

/** Keeps all four buttons of the bottom bar on one line on phones. */
const barButton = "px-3 sm:px-4";

const newVariant = (): VariantDraft => ({
	key: crypto.randomUUID(),
	colorName: "",
	colorHex: "#f2a6b8",
	colorHex2: "",
	price: "",
	isAvailable: true,
	readyStock: "",
	takesPreorders: false,
	preorderSlots: "",
	readyMode: "",
	readyDays: "3",
	readyDate: "",
	images: [],
	imageTags: [],
	imageCaptions: [],
	ownRecipe: false,
	recipe: [],
	wrapperIds: [],
	aiPhotos: true,
	details: {},
});

function toDraft(
	product: AdminProduct | null,
	/** A new product's category, when it was opened from one. */
	startType = DEFAULT_ARRANGEMENT,
): ProductDraft {
	if (!product) {
		return {
			title: "",
			description: "",
			arrangement: startType,
			size: "",
			isVisible: true,
			cards: null,
			optionName: "",
			recipe: [newRecipeRow()],
			variants: [newVariant()],
			notice: { enabled: false, image: "", text: "" },
		};
	}
	return {
		title: product.title,
		description: product.description,
		arrangement: product.arrangement,
		size: product.size,
		isVisible: product.isVisible,
		cards: product.cardsSetting,
		optionName: product.optionSetting ?? "",
		notice: { ...product.notice },
		recipe: toRecipeDraft(product.recipe),
		variants: product.variants.map((v) => ({
			key: v.id,
			id: v.id,
			colorName: v.colorName,
			colorHex: v.colorHex ?? "#f2a6b8",
			colorHex2: v.colorHex2 ?? "",
			price: String(v.price ?? product.basePrice),
			isAvailable: v.isAvailable,
			readyStock: v.readyStock === undefined ? "" : String(v.readyStock),
			takesPreorders: v.takesPreorders,
			preorderSlots:
				v.preorderSlots === undefined ? "" : String(v.preorderSlots),
			readyMode: v.readyOn ? "date" : v.readyInDays ? "days" : "",
			readyDays: String(v.readyInDays ?? 3),
			readyDate: v.readyOn ?? "",
			images: [...v.images],
			imageTags: v.images.map((_, i) => photoTag(v, i)),
			imageCaptions: v.images.map((_, i) => v.imageCaptions?.[i] ?? ""),
			ownRecipe: v.hasOwnRecipe,
			recipe: v.hasOwnRecipe ? toRecipeDraft(v.recipe) : [],
			wrapperIds: [...v.wrapperIds],
			aiPhotos: v.aiPhotos ?? true,
			details: { ...v.detailValues },
		})),
	};
}

function ProductEditor() {
	const access = Route.useRouteContext();
	const canEdit = () => can(access().user, "catalog.arrangements");
	// The flower list is the one staff keep in Admin → Flowers.
	const custom = useCustomSettings();
	const sizes = useSizes();
	const arrangementTypes = useArrangementTypes();
	/** The sizes this arrangement's type comes in. */
	const typeSizes = () => sizesForType(sizes(), draft.arrangement);
	const flowerKind = (name: string) => findFlowerKind(name, custom());
	/** Live total while editing; filler isn't counted. */
	const recipeStems = (recipe: RecipeDraft[]) =>
		recipe.reduce(
			(sum, item) =>
				sum +
				(item.flower && !item.filler
					? Math.max(0, Number(item.count) || 0)
					: 0),
			0,
		);
	const data = Route.useLoaderData();
	const loaded = () => data().product;
	/** The category as it's chosen in the form now. */
	const category = () =>
		findArrangementType(arrangementTypes(), draft.arrangement);
	/** Lego flowers, stuffed toys…: no flowers, wrapper or florist. */
	const readyMade = () => category()?.kind === "ready";
	const wrapped = () => categoryHasWrapper(category());
	const detailFields = () => category()?.detailFields ?? [];
	/** Shoppers can add a card and note to it at checkout. */
	const takesCards = () => productTakesCards(draft.cards, category());
	/** What shoppers choose between: "Theme" for flowers, else "Color", "Size"… */
	const optionName = () => productOptionName(draft.optionName, category());
	/** The ready-made choices as Shopee and Lazada call them; styles for flowers. */
	const vWord = () => (readyMade() ? "variation" : "style");
	const VWord = () => (readyMade() ? "Variation" : "Style");
	/** Shows the field to type a name other than the usual ones. */
	const [otherOption, setOtherOption] = createSignal(false);
	const optionPreset = () =>
		!otherOption() &&
		(OPTION_NAMES as readonly string[]).find(
			(name) => name.toLowerCase() === optionName().toLowerCase(),
		);
	/** What one of these is called, e.g. "bouquet" or "Lego flower". */
	const noun = () => categoryNoun(category()) || "product";
	/**
	 * The shop link the name gives, as the server works it out: a name that
	 * reads the same as a link (or a numbered copy, e.g. ana-2) keeps it.
	 */
	const linkHint = () => {
		const base = slugify(draft.title.trim());
		const saved = loaded()?.slug;
		const what = readyMade()
			? "What shoppers will call it, e.g. Sunflower Lego bouquet."
			: "A girl’s name, e.g. Odette.";
		if (!draft.title.trim()) return what;
		if (!saved || isNew())
			return `${what} Its shop link will be oraiashop.com/products/${base}.`;
		const keeps =
			saved === base ||
			(saved.startsWith(`${base}-`) &&
				/^\d+$/.test(saved.slice(base.length + 1)));
		return keeps
			? `Shop link: oraiashop.com/products/${saved}`
			: `Saving moves the shop link to oraiashop.com/products/${base}. The old link, /products/${saved}, will still open it.`;
	};
	const params = Route.useParams();
	const { refresh, leave, stepBack } = useLeaveForm({
		routeId: Route.id,
		fallback: { to: "/admin/products" },
	});
	const isNew = () => params().productId === "new";
	const search = Route.useSearch();
	// Opened from a category: start in it, if it's still there. Otherwise
	// the owner picks what they're adding first (or the only category there is).
	const startType = () => {
		const wanted = search().type;
		const types = arrangementTypes();
		if (wanted && types.some((type) => type.id === wanted)) return wanted;
		return types.length === 1 ? types[0].id : "";
	};
	const [draft, setDraft] = createStore<ProductDraft>(
		toDraft(loaded(), startType()),
	);
	const [saving, setSaving] = createSignal(false);
	let nameInput: HTMLInputElement | undefined;
	let otherInput: HTMLInputElement | undefined;
	// What the shop sees right now (the draft may have unsaved changes).
	const savedVisible = () => loaded()?.isVisible ?? true;
	const [uploading, setUploading] = createSignal<string | null>(null);

	const updateVariant = (index: number, patch: Partial<VariantDraft>) =>
		setDraft("variants", index, patch);

	const smoothly = (): ScrollBehavior =>
		window.matchMedia("(prefers-reduced-motion: reduce)").matches
			? "auto"
			: "smooth";

	/** "Top" only shows once there's somewhere to go back to. */
	const [scrolled, setScrolled] = createSignal(false);
	onMount(() => {
		const update = () => setScrolled(window.scrollY > 400);
		update();
		window.addEventListener("scroll", update, { passive: true });
		onCleanup(() => window.removeEventListener("scroll", update));
	});

	// Coming from a color's row: go to its card and mark it for a moment.
	const [openedColor, setOpenedColor] = createSignal(search().color);
	onMount(() => {
		const id = search().color;
		if (!id) return;
		// After the router has finished resetting the scroll for the new page.
		const scrollTimer = setTimeout(() => {
			document
				.querySelector(`[data-color-id="${CSS.escape(id)}"]`)
				?.scrollIntoView({ behavior: smoothly(), block: "start" });
		}, 100);
		const markTimer = setTimeout(() => setOpenedColor(undefined), 4000);
		onCleanup(() => {
			clearTimeout(scrollTimer);
			clearTimeout(markTimer);
		});
	});

	/**
	 * Adds a style and brings its card into view, ready to type its color.
	 * A ready-made item's new style starts as a copy of the last one's price
	 * and details, since styles of a set mostly differ in color.
	 */
	const addStyle = () => {
		const last = draft.variants.at(-1);
		const start = newVariant();
		if (readyMade() && last) {
			start.price = last.price;
			start.details = { ...last.details };
		}
		setDraft("variants", (list) => [...list, start]);
		requestAnimationFrame(() => {
			const card = [
				...document.querySelectorAll<HTMLElement>("[data-color-card]"),
			].at(-1);
			card?.scrollIntoView({ behavior: smoothly(), block: "start" });
			card?.querySelector("input")?.focus({ preventScroll: true });
		});
	};

	/** Fills in a girl's name no other bouquet uses. */
	const pickName = () => {
		const name = randomFlowerCode(
			data()
				.codes.filter((entry) => entry.productId !== params().productId)
				.map((entry) => entry.code),
		);
		if (name) setDraft("title", name);
		else toastError(new Error("Every name is in use. Type a new one instead."));
	};

	/** Another bouquet already has this name. */
	const nameTaken = () => {
		const key = flowerCodeKey(draft.title);
		return (
			!!key &&
			data().codes.some(
				(entry) =>
					entry.productId !== params().productId &&
					flowerCodeKey(entry.code) === key,
			)
		);
	};

	/** Another style of this bouquet has the same name. */
	const styleNameRepeated = (index: number) => {
		const name = draft.variants[index]?.colorName.trim().toLowerCase();
		return (
			!!name &&
			draft.variants.some(
				(variant, i) =>
					i !== index && variant.colorName.trim().toLowerCase() === name,
			)
		);
	};

	/** A flower's colors, from Admin → Flowers. */
	const flowerColors = (flower: string) =>
		custom().flowers.find((f) => f.name === flower)?.colors ?? [];
	/** What a style's recipe costs at the prices in Flowers. */
	const recipeCost = (recipe: RecipeDraft[]) =>
		recipe.reduce((sum, item) => {
			const colors = flowerColors(item.flower);
			const color =
				colors.length === 1
					? colors[0]
					: colors.find((c) => c.name === item.color);
			return sum + (color?.price ?? 0) * Math.max(0, Number(item.count) || 0);
		}, 0);

	/** The bouquet's flowers in a line, as shown on styles that use them. */
	const bouquetRecipeText = () =>
		draft.recipe
			.filter((item) => item.flower)
			.map((item) =>
				formatRecipeItem({
					flower: item.flower,
					count: Number(item.count) || 1,
					...(item.color ? { color: item.color } : {}),
					...(item.filler ? { filler: true } : {}),
				}),
			)
			.join(", ");

	/** The first time it's turned on, a style starts from the bouquet's flowers. */
	const setOwnRecipe = (index: number, ownRecipe: boolean) => {
		const style = draft.variants[index];
		if (!style) return;
		updateVariant(index, { ownRecipe });
		if (!ownRecipe || style.recipe.length > 0) return;
		const start = draft.recipe.filter((item) => item.flower);
		setDraft(
			"variants",
			index,
			"recipe",
			start.length
				? start.map((item) => ({ ...item, key: crypto.randomUUID() }))
				: [newRecipeRow()],
		);
	};

	/** Blank rows are left out rather than rejected. */
	const recipeToSave = (rows: RecipeDraft[]) =>
		rows
			.filter((item) => item.flower)
			.map((item) => {
				const kind = flowerKind(item.flower);
				return {
					flower: item.flower,
					count: Number(item.count),
					...(kind?.colors ? { color: item.color } : {}),
					...(item.filler ? { filler: true } : {}),
				};
			});

	/** A style switched to its own flowers that still match the bouquet's. */
	const copiesBouquet = (v: VariantDraft) =>
		v.ownRecipe &&
		v.recipe.some((item) => item.flower) &&
		sameRecipe(recipeToSave(v.recipe), recipeToSave(draft.recipe));

	const cropper = createCropper();

	/** The notice's picture, uncropped: posters come in any shape. */
	const [noticeUploading, setNoticeUploading] = createSignal(false);
	const uploadNotice = async (files: FileList | null) => {
		const file = files?.[0];
		if (!file) return;
		setNoticeUploading(true);
		try {
			const body = new FormData();
			body.set("file", file);
			const result = await uploadProductImage({ data: body });
			if (result.ok) {
				// A first notice is meant to be seen: switch it on with it.
				const first = !draft.notice.image && !draft.notice.text;
				setDraft("notice", "image", result.url);
				if (first) setDraft("notice", "enabled", true);
			} else toastError(new Error(result.message));
		} catch (error) {
			toastError(error);
		} finally {
			setNoticeUploading(false);
		}
	};

	const uploadImages = async (index: number, files: FileList | null) => {
		if (!files?.length) return;
		const variant = draft.variants[index];
		if (!variant) return;
		const chosen = Array.from(files);
		setUploading(variant.key);
		try {
			for (const [n, original] of chosen.entries()) {
				// Square photos keep the shop grid tidy; staff crop each one here.
				const file = await cropper.crop(original, {
					aspect: 1,
					title:
						chosen.length > 1
							? `Crop photo ${n + 1} of ${chosen.length}`
							: "Crop photo",
				});
				if (!file) continue;
				// Every bouquet photo carries the watermark; the clean crop is
				// kept (staff only) so the watermark can be redone later.
				const stamped = await watermarkPhoto(file);
				const body = new FormData();
				body.set("file", stamped, "photo.jpg");
				body.set("original", file);
				const result = await uploadBouquetPhoto({ data: body });
				if (!result.ok) {
					toastError(new Error(`${file.name}: ${result.message}`));
					continue;
				}
				// The shop's smaller copy; it falls back to this photo without one.
				void saveThumbnailFor(result.url, stamped).catch(() => undefined);
				setDraft(
					"variants",
					index,
					produce((variant) => {
						// Suggest the first view this color doesn't have a photo of yet.
						const tag =
							PHOTO_TAGS.find(
								(t) => t.value && !variant.imageTags.includes(t.value),
							)?.value ?? "";
						variant.images.push(result.url);
						variant.imageTags.push(tag);
						variant.imageCaptions.push("");
					}),
				);
			}
		} catch (error) {
			toastError(error);
		} finally {
			setUploading(null);
		}
	};

	const moveImage = (index: number, from: number, to: number) =>
		setDraft(
			"variants",
			index,
			produce((variant) => {
				const [image] = variant.images.splice(from, 1);
				const [tag] = variant.imageTags.splice(from, 1);
				const [caption] = variant.imageCaptions.splice(from, 1);
				if (image) {
					variant.images.splice(to, 0, image);
					variant.imageTags.splice(to, 0, tag ?? "");
					variant.imageCaptions.splice(to, 0, caption ?? "");
				}
			}),
		);

	const removeImage = (index: number, at: number) =>
		setDraft(
			"variants",
			index,
			produce((variant) => {
				variant.images.splice(at, 1);
				variant.imageTags.splice(at, 1);
				variant.imageCaptions.splice(at, 1);
			}),
		);

	const save = async (event: SubmitEvent) => {
		event.preventDefault();
		// Enter on a category before one is picked: nothing to save yet.
		if (isNew() && !category()) return;
		// Ready-made items' flowers are hidden and kept as they are.
		const noFlowers =
			!readyMade() &&
			draft.variants.find(
				(v) => v.ownRecipe && !v.recipe.some((item) => item.flower),
			);
		if (noFlowers) {
			toastError(
				new Error(
					`${noFlowers.colorName.trim() || "A new style"} is set to have its own flowers, but none are picked. Add some, or turn that off.`,
				),
			);
			return;
		}
		const copy = !readyMade() && draft.variants.find(copiesBouquet);
		if (copy) {
			toastError(
				new Error(
					`${copy.colorName.trim() || "A new style"}’s own flowers are the same as the bouquet’s. Change at least one, or turn off “This style has its own flowers”.`,
				),
			);
			return;
		}
		if (nameTaken()) {
			toastError(
				new Error(`There’s already a product called “${draft.title.trim()}”.`),
			);
			return;
		}
		setSaving(true);
		try {
			const saved = await saveProductFn({
				data: {
					productId: isNew() ? null : params().productId,
					product: {
						title: draft.title,
						description: draft.description,
						arrangement: draft.arrangement,
						size: typeSizes().some((s) => s.id === draft.size)
							? draft.size
							: "",
						isVisible: draft.isVisible,
						cards: draft.cards,
						optionName: draft.optionName.trim() || null,
						notice: { ...draft.notice },
						recipe: recipeToSave(draft.recipe),
						variants: draft.variants.map((v) => ({
							id: v.id,
							colorName: v.colorName,
							colorHex: v.colorHex,
							colorHex2: v.colorHex2,
							price: Number(v.price),
							isAvailable: v.isAvailable,
							readyStock: stockInput(v.readyStock),
							takesPreorders: v.takesPreorders && v.readyStock.trim() !== "",
							preorderSlots: stockInput(v.preorderSlots),
							readyInDays:
								v.readyMode === "days" ? stockInput(v.readyDays) : null,
							readyOn: v.readyMode === "date" ? v.readyDate : "",
							images: v.images,
							imageTags: v.imageTags,
							imageCaptions: v.imageCaptions,
							recipe: v.ownRecipe ? recipeToSave(v.recipe) : [],
							wrapperIds: v.wrapperIds.filter(Boolean),
							aiPhotos: v.aiPhotos,
							// Only what this category asks for; blank clears it.
							details: Object.fromEntries(
								detailFields().map((label) => [label, v.details[label] ?? ""]),
							),
						})),
					},
				},
			});
			if (!saved) throw new Error(`Couldn’t save the ${noun()}.`);
			const updated = "ordersUpdated" in saved ? saved.ordersUpdated : 0;
			toastSuccess(
				isNew()
					? `${draft.title.trim()} added.`
					: updated
						? `Changes saved. Its flowers and wrappers were updated on ${updated} open ${updated === 1 ? "order" : "orders"}.`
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
		<form onSubmit={save} class="mx-auto max-w-4xl pb-24">
			<fieldset disabled={!canEdit()} class="contents">
				{cropper.element()}
				<Link
					to="/admin/products"
					onClick={stepBack}
					class={cn(adminButton.ghost, "-ml-2 mb-2")}
				>
					← Products
				</Link>
				<PageHeader
					title={
						isNew() ? `New ${noun()}` : draft.title || `Untitled ${noun()}`
					}
					actions={
						<>
							<Show when={!isNew()}>
								<Link
									to="/admin/logs"
									search={{ area: "bouquets", item: params().productId }}
									class={adminButton.secondary}
								>
									Change history
								</Link>
							</Show>
							<Show when={!isNew() && loaded()?.isVisible}>
								<a
									href={`/products/${loaded()?.slug ?? params().productId}`}
									target="_blank"
									rel="noreferrer"
									class={adminButton.secondary}
								>
									View in shop
								</a>
							</Show>
						</>
					}
				/>
				<ViewOnlyNote
					access={access().user}
					permission="catalog.arrangements"
				/>

				<Show when={!isNew() && !savedVisible()}>
					<p class="mb-4 rounded-2xl border border-warning-foreground/30 bg-warning px-4 py-3 text-sm text-warning-foreground">
						<strong class="font-semibold">Hidden from the shop.</strong>{" "}
						Customers can’t see this {noun()}. Turn on “Show in shop” and save
						to publish it.
					</p>
				</Show>
				<section class={cn(adminCard, "mb-6 p-5")}>
					<fieldset>
						<legend
							class={cn(
								"mb-2 font-medium",
								category() ? "text-sm" : "text-base",
							)}
						>
							{isNew() ? "What are you adding?" : "Category"}
						</legend>
						<div class="grid gap-2 sm:grid-cols-3">
							<For each={arrangementTypes()}>
								{(type) => (
									<label class="cursor-pointer">
										<input
											type="radio"
											name="arrangement"
											value={type.id}
											checked={draft.arrangement === type.id}
											onChange={() => {
												const first = !category();
												setDraft("arrangement", type.id);
												// The rest of the form just opened: start at its name.
												if (first) queueMicrotask(() => nameInput?.focus());
												// A size belongs to one type; it can't come along.
												if (
													!sizesForType(sizes(), type.id).some(
														(size) => size.id === draft.size,
													)
												)
													setDraft("size", "");
											}}
											class="peer sr-only"
										/>
										<span class="flex h-full flex-col rounded-xl border border-petal-200 bg-white px-3 py-2 text-sm transition-colors hover:border-petal-300 peer-checked:border-petal-700 peer-checked:bg-petal-50 peer-checked:shadow-[inset_0_0_0_1px] peer-checked:shadow-petal-700 peer-focus-visible:ring-2 peer-focus-visible:ring-petal-500">
											<span class="font-semibold">{type.name}</span>
											<span class="text-xs text-petal-900/60">
												{type.kind === "ready"
													? "Ready-made, from stock"
													: "Made by our florists"}
											</span>
										</span>
									</label>
								)}
							</For>
						</div>
						<p class="mt-1.5 text-xs text-petal-900/55">
							<Show when={!category()}>
								Pick one and its form opens below.{" "}
							</Show>
							Not here? Add it in{" "}
							<Link
								to="/admin/categories"
								class="underline underline-offset-2 hover:text-petal-900"
							>
								Categories
							</Link>
							.
						</p>
					</fieldset>
				</section>
				{/* A new product's form opens once it has a category; a saved one's
				    always shows, even if its category can't be found. */}
				<Show when={category() || !isNew()}>
					<section class={cn(adminCard, "mb-6 grid gap-4 p-5 sm:grid-cols-2")}>
						<Field label="Name" hint={linkHint()} class="sm:col-span-2">
							<span class="flex gap-2">
								<input
									ref={nameInput}
									value={draft.title}
									onInput={(e) => setDraft("title", e.currentTarget.value)}
									maxLength={readyMade() ? READY_NAME_MAX : 30}
									required
									placeholder={
										readyMade() ? "e.g. Sunflower Lego bouquet" : "e.g. Odette"
									}
									aria-invalid={nameTaken() ? "true" : undefined}
									class={cn(
										adminInput,
										"min-w-0 flex-1",
										nameTaken() &&
											"border-destructive focus-visible:border-destructive",
									)}
								/>
								<Show when={!readyMade()}>
									<button
										type="button"
										aria-label="Pick a random name"
										onClick={pickName}
										class={cn(adminButton.secondary, "shrink-0 px-3")}
									>
										Random
									</button>
								</Show>
							</span>
							<Show when={nameTaken()}>
								<p role="alert" class="text-xs text-destructive">
									Another product already has this name.
								</p>
							</Show>
						</Field>
						<Field label="Description" class="sm:col-span-2">
							<TextArea
								value={draft.description}
								onInput={(e) => setDraft("description", e.currentTarget.value)}
								maxLength={2000}
								rows={4}
								class={cn(adminInput, "h-auto py-2 leading-relaxed")}
							/>
						</Field>
						<div class="flex flex-col justify-center gap-1">
							<Toggle
								label="Show in shop"
								checked={draft.isVisible}
								onChange={(checked) => setDraft("isVisible", checked)}
							/>
							<span class="text-xs text-petal-900/55">
								Turn off to keep working on it before customers see it.
							</span>
						</div>
						<div class="flex flex-col justify-center gap-1">
							<Toggle
								label="Card & note at checkout"
								checked={takesCards()}
								onChange={(checked) =>
									// Back to what its category does: follow the category again.
									setDraft(
										"cards",
										checked === productTakesCards(null, category())
											? null
											: checked,
									)
								}
							/>
							<span class="text-xs text-petal-900/55">
								{takesCards()
									? "Shoppers can add a dedication card and a note to each one."
									: "Shoppers aren’t asked for a card or note for this."}
								{draft.cards === null
									? ""
									: readyMade()
										? " Ready-made items usually have none."
										: " Flowers usually have them."}
							</span>
						</div>
						<Show when={typeSizes().length > 0}>
							<fieldset class="sm:col-span-2">
								<legend class="mb-2 text-sm font-medium">
									Size{" "}
									<span class="font-normal text-petal-900/55">
										— shown with the size guide
									</span>
								</legend>
								<div class="grid grid-cols-2 gap-2 sm:grid-cols-4">
									<For each={typeSizes()}>
										{(size) => (
											<label class="cursor-pointer">
												<input
													type="radio"
													name="size"
													value={size.id}
													checked={draft.size === size.id}
													onChange={() => setDraft("size", size.id)}
													class="peer sr-only"
												/>
												<span class="flex h-full flex-col rounded-xl border border-petal-200 bg-white px-3 py-2 text-sm transition-colors hover:border-petal-300 peer-checked:border-petal-700 peer-checked:bg-petal-50 peer-checked:shadow-[inset_0_0_0_1px] peer-checked:shadow-petal-700 peer-focus-visible:ring-2 peer-focus-visible:ring-petal-500">
													<span class="font-semibold">{size.name}</span>
													<span class="text-xs text-petal-900/60">
														{size.description}
													</span>
												</span>
											</label>
										)}
									</For>
								</div>
								<p class="mt-1.5 text-xs text-petal-900/55">
									<Show when={!draft.size}>
										No size chosen yet; the shop won’t show one.{" "}
									</Show>
									Sizes for each type, and their pictures, are set in{" "}
									<Link
										to="/admin/sizes"
										class="underline underline-offset-2 hover:text-petal-900"
									>
										Sizes
									</Link>
									.
								</p>
							</fieldset>
						</Show>
					</section>

					<h2 class="text-lg font-semibold">Notice for shoppers</h2>
					<p class="mb-3 text-sm text-petal-900/60">
						Something to tell everyone who opens this {noun()} in the shop, like
						a wrapper that changed. It pops up once per visit, and stays on the
						page as a banner they can open again.
					</p>
					<section
						class={cn(adminCard, "mb-6 grid gap-4 p-5 sm:grid-cols-[auto_1fr]")}
						aria-label="Notice for shoppers"
					>
						<div class="flex flex-col items-start gap-1 text-xs">
							<Show
								when={draft.notice.image}
								fallback={
									<span class="flex size-32 items-center justify-center rounded-lg border border-dashed border-petal-300 px-2 text-center text-petal-900/50">
										No picture
									</span>
								}
							>
								{(src) => (
									<ZoomableImage
										src={src()}
										alt="Notice picture"
										hoverPreview
										class="size-32 rounded-lg border border-black/10 bg-white object-contain"
									/>
								)}
							</Show>
							<span class="flex gap-2">
								<label
									class={cn(
										"cursor-pointer py-2 text-petal-700 underline-offset-2 hover:underline sm:py-0",
										noticeUploading() && "pointer-events-none opacity-60",
									)}
								>
									{noticeUploading()
										? "Uploading…"
										: draft.notice.image
											? "Replace"
											: "Add picture"}
									<input
										type="file"
										accept="image/png,image/jpeg,image/webp"
										class="sr-only"
										aria-label="Notice picture"
										onChange={(e) => {
											void uploadNotice(e.currentTarget.files);
											e.currentTarget.value = "";
										}}
									/>
								</label>
								<Show when={draft.notice.image}>
									<button
										type="button"
										class="py-2 text-error-foreground underline-offset-2 hover:underline sm:py-0"
										onClick={() => setDraft("notice", "image", "")}
									>
										Remove
									</button>
								</Show>
							</span>
						</div>
						<div class="grid content-start gap-4">
							<Field
								label="What it says"
								hint="Optional with a picture. Shown under it, e.g. “Only the wrapper changes; the flowers stay the same.”"
							>
								<TextArea
									value={draft.notice.text}
									onInput={(e) =>
										setDraft("notice", "text", e.currentTarget.value)
									}
									maxLength={600}
									rows={3}
									class={cn(adminInput, "h-auto py-2 leading-relaxed")}
								/>
							</Field>
							<div class="flex flex-col gap-1">
								<Toggle
									label="Show this notice in the shop"
									checked={draft.notice.enabled}
									onChange={(checked) => setDraft("notice", "enabled", checked)}
								/>
								<Show
									when={draft.notice.enabled}
									fallback={
										<span class="text-xs text-petal-900/55">
											Off: shoppers don’t see it. It’s kept here for next time.
										</span>
									}
								>
									<Show
										when={draft.notice.image || draft.notice.text.trim()}
										fallback={
											<span class="text-xs text-warning-foreground">
												Add a picture or some words first, or switch it off.
											</span>
										}
									>
										<span class="text-xs text-petal-900/55">
											On: shoppers see it when they open{" "}
											{draft.title.trim() || `this ${noun()}`}, once you save.
											Switch it off when it no longer applies.
										</span>
									</Show>
								</Show>
							</div>
						</div>
					</section>

					<Show when={!readyMade()}>
						<h2 class="text-lg font-semibold">Flowers</h2>
						<p class="mb-3 text-sm text-petal-900/60">
							What this {noun()} is made of. Every style uses these unless you
							give it its own flowers below.
						</p>
						<section
							class={cn(adminCard, "mb-6 p-5")}
							aria-label="Bouquet flowers"
						>
							<p class="mb-3 text-sm font-medium">
								{recipeStems(draft.recipe)} flowers{" "}
								<span class="font-normal text-petal-900/55">
									— ₱{recipeCost(draft.recipe).toLocaleString("en-PH")} at
									Flowers prices
								</span>
							</p>
							<RecipeRows
								rows={draft.recipe}
								onPatch={(row, patch) => setDraft("recipe", row, patch)}
								onChange={(rows) => setDraft("recipe", rows)}
							/>
						</section>
					</Show>

					<Show
						when={readyMade()}
						fallback={
							<>
								<h2 class="text-lg font-semibold">Styles</h2>
								<p class="mb-3 text-sm text-petal-900/60">
									The versions shoppers pick between, e.g. Pink and Cream. The
									shop calls them themes. One is enough if there’s only one.
								</p>
							</>
						}
					>
						<h2 class="text-lg font-semibold">Variations</h2>
						<p class="mb-3 text-sm text-petal-900/60">
							The choices shoppers pick from before adding it to their bag, like
							on Shopee or Lazada. Each has its own price, stock and photos. One
							is enough if there’s only one.
						</p>
						<fieldset class={cn(adminCard, "mb-4 p-5")}>
							<legend class="sr-only">What shoppers choose</legend>
							<p class="mb-3 text-sm font-medium" aria-hidden="true">
								Shoppers choose a
							</p>
							<div class="flex flex-wrap gap-2">
								<For each={OPTION_NAMES}>
									{(name) => (
										<button
											type="button"
											aria-pressed={optionPreset() === name}
											onClick={() => {
												setOtherOption(false);
												setDraft("optionName", name === "Color" ? "" : name);
											}}
											class={cn(
												"inline-flex h-10 items-center rounded-full border px-4 text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-petal-500 sm:h-9",
												optionPreset() === name
													? "border-petal-700 bg-petal-700 font-medium text-white"
													: "border-petal-200 text-petal-900/80 hover:border-petal-500 hover:bg-petal-50",
											)}
										>
											{name}
										</button>
									)}
								</For>
								<button
									type="button"
									aria-pressed={!optionPreset()}
									onClick={() => {
										// A usual name picked before isn't kept to type over.
										if (optionPreset()) setDraft("optionName", "");
										setOtherOption(true);
										queueMicrotask(() => otherInput?.focus());
									}}
									class={cn(
										"inline-flex h-10 items-center rounded-full border px-4 text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-petal-500 sm:h-9",
										!optionPreset()
											? "border-petal-700 bg-petal-700 font-medium text-white"
											: "border-dashed border-petal-300 text-petal-900/80 hover:border-petal-500 hover:bg-petal-50",
									)}
								>
									Something else
								</button>
							</div>
							<Show when={!optionPreset()}>
								<Field label="Name it" class="mt-4 max-w-xs">
									<input
										ref={otherInput}
										value={draft.optionName}
										onInput={(e) =>
											setDraft("optionName", e.currentTarget.value)
										}
										maxLength={OPTION_NAME_MAX}
										placeholder="e.g. Scent"
										class={adminInput}
									/>
								</Field>
							</Show>
							<p class="mt-3 text-xs text-petal-900/60">
								The shop will show “{optionName()}:” above the choices
								{optionIsColor(optionName())
									? ", as color dots."
									: ", as buttons with their names."}
							</p>
						</fieldset>
					</Show>

					<div class="flex flex-col gap-4">
						<Index each={draft.variants}>
							{(variant, index) => (
								<section
									data-color-card
									data-color-id={variant().id}
									class={cn(
										adminCard,
										"scroll-mt-32 p-5 transition-shadow duration-500 lg:scroll-mt-6",
										openedColor() &&
											openedColor() === variant().id &&
											"ring-2 ring-petal-500",
									)}
									aria-label={variant().colorName || `${VWord()} ${index + 1}`}
								>
									<p class="mb-4 font-semibold">
										{variant().colorName.trim() || `New ${vWord()}`}
										<span class="font-normal text-petal-900/55">
											{" "}
											· {vWord()} {index + 1} of {draft.variants.length}
										</span>
									</p>
									<div class="grid gap-4 sm:grid-cols-6">
										<Field
											label={readyMade() ? optionName() : "Style name"}
											class="sm:col-span-3"
										>
											<input
												value={variant().colorName}
												onInput={(e) =>
													updateVariant(index, {
														colorName: e.currentTarget.value,
													})
												}
												maxLength={40}
												required
												placeholder={
													readyMade()
														? optionExample(optionName())
															? `e.g. ${optionExample(optionName())}`
															: ""
														: "e.g. Pink"
												}
												aria-invalid={
													styleNameRepeated(index) ? "true" : undefined
												}
												class={adminInput}
											/>
											<Show when={styleNameRepeated(index)}>
												<p role="alert" class="text-xs text-destructive">
													Another {vWord()} has this name.
												</p>
											</Show>
										</Field>
										<Show when={!readyMade() || optionIsColor(optionName())}>
											<div class="flex flex-col gap-1.5 sm:col-span-3">
												<span class="text-sm font-medium">Swatch</span>
												<span class="flex items-center gap-2">
													<input
														type="color"
														value={variant().colorHex}
														onInput={(e) =>
															updateVariant(index, {
																colorHex: e.currentTarget.value,
															})
														}
														aria-label={`Swatch color for ${variant().colorName || "this style"}`}
														class="h-10 w-12 cursor-pointer rounded-lg border border-petal-200 bg-white p-1"
													/>
													<Show when={variant().colorHex2}>
														<input
															type="color"
															value={variant().colorHex2}
															onInput={(e) =>
																updateVariant(index, {
																	colorHex2: e.currentTarget.value,
																})
															}
															aria-label={`Second swatch color for ${variant().colorName || "this style"}`}
															class="h-10 w-12 cursor-pointer rounded-lg border border-petal-200 bg-white p-1"
														/>
													</Show>
													<span
														aria-hidden="true"
														class="size-7 shrink-0 rounded-full border border-black/10"
														style={{
															background: swatchBackground(
																variant().colorHex,
																variant().colorHex2,
															),
														}}
													/>
												</span>
												<label class="flex items-center gap-1.5 text-xs text-petal-900/70">
													<input
														type="checkbox"
														checked={!!variant().colorHex2}
														onChange={(e) =>
															updateVariant(index, {
																colorHex2: e.currentTarget.checked
																	? "#ffffff"
																	: "",
															})
														}
														class="accent-petal-700"
													/>
													Two colors
												</label>
											</div>
										</Show>
										<Field label="Price (₱)" class="sm:col-span-2">
											<input
												type="number"
												min="1"
												step="0.01"
												inputMode="decimal"
												value={variant().price}
												onInput={(e) =>
													updateVariant(index, { price: e.currentTarget.value })
												}
												required
												class={adminInput}
											/>
										</Field>
										<div class="flex flex-col justify-end gap-1 pb-1 sm:col-span-4">
											<Toggle
												label="Available"
												checked={variant().isAvailable}
												onChange={(checked) =>
													updateVariant(index, { isAvailable: checked })
												}
											/>
											<span class="text-xs text-petal-900/55">
												When off, shoppers still see it but can’t order it.
											</span>
										</div>
									</div>

									<div class="mt-5 grid gap-4 rounded-xl border border-petal-100 bg-petal-50/40 p-4 sm:grid-cols-6">
										<Field
											label={
												readyMade() ? "How many in stock" : "Ready-made stock"
											}
											hint={
												readyMade()
													? "How many you have to sell. Blank: no limit."
													: "Bouquets made ahead. Blank: made to order, no limit."
											}
											class="sm:col-span-2"
										>
											<input
												type="number"
												min="0"
												max="9999"
												step="1"
												inputMode="numeric"
												placeholder="No limit"
												value={variant().readyStock}
												onInput={(e) =>
													updateVariant(index, {
														readyStock: e.currentTarget.value,
													})
												}
												class={cn(adminInput, "tabular-nums")}
											/>
										</Field>
										<Show when={variant().readyStock.trim() !== ""}>
											<div class="flex flex-col justify-center gap-1 sm:col-span-2">
												<Toggle
													label="Pre-order when sold out"
													checked={variant().takesPreorders}
													onChange={(checked) =>
														updateVariant(index, { takesPreorders: checked })
													}
												/>
												<span class="text-xs text-petal-900/55">
													When off, it shows Sold out at 0.
												</span>
											</div>
											<Show when={variant().takesPreorders}>
												<Field
													label="Pre-order slots"
													hint="How many pre-orders to take. Blank: no limit."
													class="sm:col-span-2"
												>
													<input
														type="number"
														min="0"
														max="9999"
														step="1"
														inputMode="numeric"
														placeholder="No limit"
														value={variant().preorderSlots}
														onInput={(e) =>
															updateVariant(index, {
																preorderSlots: e.currentTarget.value,
															})
														}
														class={cn(adminInput, "tabular-nums")}
													/>
												</Field>
												<fieldset class="sm:col-span-6">
													<legend class="mb-1.5 text-sm font-medium">
														Pre-orders are ready
													</legend>
													<div class="flex flex-wrap items-center gap-2">
														<select
															aria-label="How the ready time is set"
															onChange={(e) =>
																updateVariant(index, {
																	readyMode: e.currentTarget
																		.value as VariantDraft["readyMode"],
																})
															}
															class={cn(adminInput, "w-auto")}
														>
															<option
																value=""
																selected={variant().readyMode === ""}
															>
																Not set
															</option>
															<option
																value="days"
																selected={variant().readyMode === "days"}
															>
																A number of days after ordering
															</option>
															<option
																value="date"
																selected={variant().readyMode === "date"}
															>
																On a set date
															</option>
														</select>
														<Show when={variant().readyMode === "days"}>
															<input
																type="number"
																min="1"
																max="365"
																step="1"
																inputMode="numeric"
																value={variant().readyDays}
																onInput={(e) =>
																	updateVariant(index, {
																		readyDays: e.currentTarget.value,
																	})
																}
																aria-label="Days after ordering"
																class={cn(adminInput, "w-20 tabular-nums")}
															/>
															<span class="text-sm text-petal-900/70">
																days after ordering
															</span>
														</Show>
														<Show when={variant().readyMode === "date"}>
															<input
																type="date"
																min={shopNow().date}
																value={variant().readyDate}
																onInput={(e) =>
																	updateVariant(index, {
																		readyDate: e.currentTarget.value,
																	})
																}
																required
																aria-label="Ready date"
																class={cn(adminInput, "w-auto")}
															/>
														</Show>
													</div>
													<p
														class={cn(
															"mt-1 text-xs",
															variant().readyMode === "date" &&
																variant().readyDate &&
																variant().readyDate < shopNow().date
																? "text-error-foreground"
																: "text-petal-900/55",
														)}
													>
														{variant().readyMode === "date" &&
														variant().readyDate &&
														variant().readyDate < shopNow().date
															? "This date has passed, so shoppers won’t see a ready date. Pick a new one."
															: variant().readyMode === "days"
																? "Like “ships in 3 days”: each order gets its own date."
																: variant().readyMode === "date"
																	? "Every pre-order is ready on this day, e.g. when a batch of flowers arrives."
																	: "Shoppers are told you’ll let them know when it’s ready."}
													</p>
												</fieldset>
											</Show>
										</Show>
										<p class="text-sm sm:col-span-6">
											<span class="text-petal-900/60">Shoppers see: </span>
											<strong class="font-semibold">
												{shopperSees(variant())}
											</strong>
											<span class="text-petal-900/60">
												{" "}
												· Orders take one off as they’re placed, and cancelled
												orders put it back.
											</span>
										</p>
									</div>

									<Show when={detailFields().length > 0}>
										<fieldset class="mt-5">
											<legend class="mb-2 text-sm font-medium">
												Details{" "}
												<span class="font-normal text-petal-900/55">
													— shown on the product page; leave any blank to hide
													it
												</span>
											</legend>
											<div class="grid gap-3 sm:grid-cols-3">
												<For each={detailFields()}>
													{(label) => (
														<Field label={label}>
															<input
																value={variant().details[label] ?? ""}
																onInput={(e) =>
																	setDraft(
																		"variants",
																		index,
																		"details",
																		label,
																		e.currentTarget.value,
																	)
																}
																maxLength={DETAIL_VALUE_MAX}
																class={adminInput}
															/>
														</Field>
													)}
												</For>
											</div>
										</fieldset>
									</Show>
									<Show when={readyMade() && detailFields().length === 0}>
										<p class="mt-5 rounded-xl bg-petal-50 px-3 py-2 text-sm text-petal-900/70">
											Want to show things like the number of pieces or an item
											code? Add them as details in{" "}
											<Link
												to="/admin/categories/$typeId"
												params={{ typeId: draft.arrangement }}
												class="underline underline-offset-2 hover:text-petal-900"
											>
												{category()?.name ?? "the category"}
											</Link>
											.
										</p>
									</Show>

									<Show when={!readyMade()}>
										<div class="mt-5 grid gap-4 sm:grid-cols-6">
											<fieldset
												class={wrapped() ? "sm:col-span-4" : "sm:col-span-6"}
											>
												<legend class="mb-2 text-sm font-medium">
													Flowers
												</legend>
												<Toggle
													label="This style has its own flowers"
													checked={variant().ownRecipe}
													onChange={(checked) => setOwnRecipe(index, checked)}
												/>
												<Show
													when={variant().ownRecipe}
													fallback={
														<p class="mt-2 rounded-xl bg-petal-50 px-3 py-2 text-sm text-petal-900/70">
															<Show
																when={bouquetRecipeText()}
																fallback="The bouquet has no flowers yet. Add them under Flowers above."
															>
																Uses the bouquet’s flowers:{" "}
																{bouquetRecipeText()}
															</Show>
														</p>
													}
												>
													<p class="mb-2 mt-2 text-xs text-petal-900/55">
														Only this style uses these:{" "}
														{recipeStems(variant().recipe)} flowers, ₱
														{recipeCost(variant().recipe).toLocaleString(
															"en-PH",
														)}{" "}
														at Flowers prices.
													</p>
													<Show when={copiesBouquet(variant())}>
														<p
															role="alert"
															class="mb-2 rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
														>
															These are the same as the bouquet’s flowers.
															Change at least one for this style, or turn this
															off.
														</p>
													</Show>
													<RecipeRows
														rows={variant().recipe}
														onPatch={(row, patch) =>
															setDraft("variants", index, "recipe", row, patch)
														}
														onChange={(rows) =>
															setDraft("variants", index, "recipe", rows)
														}
													/>
												</Show>
											</fieldset>
											<Show when={wrapped()}>
												<fieldset class="sm:col-span-2">
													<legend class="mb-2 text-sm font-medium">
														Wrappers
													</legend>
													<WrapperList
														label="Wrapper"
														wrappers={custom().wrappers}
														value={variant().wrapperIds}
														onChange={(wrapperIds) =>
															updateVariant(index, { wrapperIds })
														}
													/>
													<p class="mt-1.5 text-xs text-petal-900/55">
														From Wrappers. All of them go on the bouquet;
														shoppers and each order see every one.
													</p>
												</fieldset>
											</Show>
										</div>
									</Show>

									<div class="mt-5">
										<p class="mb-2 text-sm font-medium">
											Photos{" "}
											<span class="font-normal text-petal-900/55">
												— tag what each one shows and add a caption if you like;
												the first is the cover
											</span>
										</p>
										<div class="mb-3">
											<Toggle
												label="Backgrounds enhanced with AI"
												checked={variant().aiPhotos}
												onChange={(checked) =>
													updateVariant(index, { aiPhotos: checked })
												}
											/>
											<p class="mt-1 text-xs text-petal-900/55">
												When on, the shop shows a note under this {vWord()}’s
												photos. Turn it off if the photos weren’t edited with
												AI.
											</p>
										</div>
										<ul class="flex flex-wrap gap-3">
											<For each={variant().images}>
												{(image, imageIndex) => (
													<li class="group relative w-36">
														<ZoomableImage
															src={image}
															alt={`${variant().colorName || VWord()}, view ${imageIndex() + 1}`}
															caption={variant().colorName}
															class="size-36 rounded-xl border border-petal-100 bg-petal-50 object-cover"
														/>
														<select
															onChange={(e) =>
																setDraft(
																	"variants",
																	index,
																	"imageTags",
																	imageIndex(),
																	e.currentTarget.value as PhotoTag,
																)
															}
															aria-label={`What photo ${imageIndex() + 1} shows`}
															class="mt-1 h-10 w-full rounded-lg border border-petal-200 bg-white px-1 text-base font-medium text-petal-900 outline-none focus-visible:ring-2 focus-visible:ring-petal-500 sm:h-7 sm:text-[11px]"
														>
															<For each={PHOTO_TAGS}>
																{(tag) => (
																	<option
																		value={tag.value}
																		selected={
																			(variant().imageTags[imageIndex()] ??
																				"") === tag.value
																		}
																	>
																		{tag.short}
																	</option>
																)}
															</For>
														</select>
														<TextArea
															value={
																variant().imageCaptions[imageIndex()] ?? ""
															}
															onInput={(e) =>
																setDraft(
																	"variants",
																	index,
																	"imageCaptions",
																	imageIndex(),
																	e.currentTarget.value,
																)
															}
															maxLength={PHOTO_CAPTION_MAX}
															rows={3}
															placeholder="Caption (optional)"
															aria-label={`Caption for photo ${imageIndex() + 1}`}
															class="mt-1 block w-full resize-none rounded-lg border border-petal-200 bg-white px-2 py-1.5 text-base leading-snug text-petal-900 outline-none placeholder:text-petal-900/40 focus-visible:ring-2 focus-visible:ring-petal-500 sm:text-xs"
														/>
														<div class="mt-1 flex justify-between">
															<button
																type="button"
																class={adminButton.ghost}
																disabled={imageIndex() === 0}
																onClick={() =>
																	moveImage(
																		index,
																		imageIndex(),
																		imageIndex() - 1,
																	)
																}
																aria-label={`Move photo ${imageIndex() + 1} earlier`}
															>
																←
															</button>
															<button
																type="button"
																class={cn(
																	adminButton.ghost,
																	"text-error-foreground",
																)}
																onClick={() => removeImage(index, imageIndex())}
																aria-label={`Remove photo ${imageIndex() + 1}`}
															>
																✕
															</button>
															<button
																type="button"
																class={adminButton.ghost}
																disabled={
																	imageIndex() === variant().images.length - 1
																}
																onClick={() =>
																	moveImage(
																		index,
																		imageIndex(),
																		imageIndex() + 1,
																	)
																}
																aria-label={`Move photo ${imageIndex() + 1} later`}
															>
																→
															</button>
														</div>
													</li>
												)}
											</For>
											<li>
												<label
													class={cn(
														"flex size-36 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-petal-200 bg-white text-center text-xs text-petal-900/60 transition-colors hover:border-petal-300 hover:bg-petal-50",
														uploading() === variant().key &&
															"pointer-events-none opacity-60",
													)}
												>
													<span class="text-xl leading-none">+</span>
													{uploading() === variant().key
														? "Uploading…"
														: "Add photos"}
													<input
														type="file"
														accept="image/png,image/jpeg,image/webp"
														multiple
														class="sr-only"
														onChange={(e) => {
															void uploadImages(index, e.currentTarget.files);
															e.currentTarget.value = "";
														}}
													/>
												</label>
											</li>
										</ul>
									</div>

									<div class="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-petal-100 pt-3">
										<Show
											when={draft.variants.length > 1}
											fallback={
												<span class="text-xs text-petal-900/50">
													Every product needs at least one {vWord()}.
												</span>
											}
										>
											<Show
												when={variant().id}
												fallback={
													<button
														type="button"
														class={adminButton.ghost}
														onClick={() =>
															setDraft("variants", (list) =>
																list.filter((_, i) => i !== index),
															)
														}
													>
														Remove {vWord()}
													</button>
												}
											>
												<ConfirmButton
													class={cn(adminButton.ghost, "text-error-foreground")}
													title={`Remove ${variant().colorName}?`}
													description="It disappears from the shop when you save. Past orders keep their details."
													confirmLabel="Remove"
													onConfirm={() =>
														setDraft("variants", (list) =>
															list.filter((_, i) => i !== index),
														)
													}
												>
													Remove {vWord()}
												</ConfirmButton>
											</Show>
										</Show>
									</div>
								</section>
							)}
						</Index>
					</div>

					<Show when={scrolled()}>
						<button
							type="button"
							aria-label="Back to top"
							onClick={() => window.scrollTo({ top: 0, behavior: smoothly() })}
							class="fixed bottom-20 right-4 z-30 inline-flex h-11 items-center gap-1 rounded-full border border-petal-200 bg-white px-4 text-sm font-medium text-petal-900 shadow-md transition-colors hover:bg-petal-50 outline-none focus-visible:ring-2 focus-visible:ring-petal-500"
						>
							<span aria-hidden="true">↑</span> Top
						</button>
					</Show>

					<Show when={canEdit()}>
						<div class="fixed inset-x-0 bottom-0 z-30 border-t border-petal-100 bg-white/95 px-4 py-3 backdrop-blur lg:left-[var(--admin-sidebar,240px)]">
							<div class="mx-auto flex max-w-4xl items-center justify-end gap-1.5 sm:gap-2">
								<Show when={!isNew()}>
									<ConfirmButton
										class={cn(adminButton.danger, barButton)}
										title={`Delete ${draft.title || `this ${noun()}`}?`}
										description={`This removes it and all its ${vWord()}s from the shop for good. Past orders keep their details and photos.`}
										confirmLabel="Delete"
										onConfirm={async () => {
											try {
												await deleteProductFn({
													data: { productId: params().productId },
												});
												toastSuccess(`${draft.title || "Product"} deleted.`);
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
								<button
									type="button"
									class={cn(adminButton.secondary, barButton, "mr-auto")}
									onClick={addStyle}
								>
									+ <span class="hidden sm:inline">Add {vWord()}</span>
									<span class="sm:hidden">{VWord()}</span>
								</button>
								<Link
									to="/admin/products"
									onClick={stepBack}
									class={cn(adminButton.secondary, barButton)}
								>
									Cancel
								</Link>
								<button
									type="submit"
									class={cn(adminButton.primary, barButton, "sm:px-5")}
									disabled={saving() || uploading() !== null}
								>
									<Show when={!saving()} fallback="Saving…">
										{isNew() ? "Create" : "Save"}
										<span class="hidden sm:inline">
											{isNew() ? noun() : "changes"}
										</span>
									</Show>
								</button>
							</div>
						</div>
					</Show>
				</Show>
			</fieldset>
		</form>
	);
}
