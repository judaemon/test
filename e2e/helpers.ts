import { type Browser, expect, type Page } from "@playwright/test";

import { E2E_ADMIN } from "./env";

/** A calendar day this many days from today, as YYYY-MM-DD. */
export function day(offset: number) {
	const date = new Date();
	date.setDate(date.getDate() + offset);
	return date.toLocaleDateString("en-CA");
}

/**
 * A browser page that fails the test on any uncaught error, so a broken
 * page can't pass just because the text we look for is still there.
 */
export async function openPage(browser: Browser) {
	const context = await browser.newContext();
	const page = await context.newPage();
	const errors: string[] = [];
	page.on("pageerror", (error) => errors.push(String(error)));
	return { page, errors, close: () => context.close() };
}

/**
 * Opens a page and waits until it works: Solid has hooked up its buttons.
 * Typing into a page before that is lost when it comes alive.
 */
export async function go(page: Page, path: string) {
	await page.goto(path);
	await page.waitForFunction(() =>
		[...document.querySelectorAll("button, a, input")].some(
			(element) => "$$click" in element,
		),
	);
}

export async function signIn(page: Page) {
	await go(page, "/admin/login");
	await page.getByLabel("Email").fill(E2E_ADMIN.email);
	await page.getByLabel("Password", { exact: true }).fill(E2E_ADMIN.password);
	await page.getByRole("button", { name: /sign in/i }).click();
	await page.waitForURL(/\/admin(?!\/login)/);
}

export interface EventDraft {
	name: string;
	/** Days from today: when ordering opens and closes, and the delivery day. */
	opens?: number;
	closes?: number;
	delivers?: number;
}

/**
 * Fills the event editor; the caller saves. Its status follows the dates:
 * by default ordering opened yesterday, so it's current.
 */
export async function fillEvent(page: Page, draft: EventDraft) {
	await page.locator("#event-name").fill(draft.name);
	await page.locator("#event-open").fill(`${day(draft.opens ?? -1)}T09:00`);
	await page.locator("#event-close").fill(`${day(draft.closes ?? 10)}T23:59`);
	await page.getByLabel("Add a day").fill(day(draft.delivers ?? 14));
	await page.getByRole("button", { name: "Add", exact: true }).click();
}

/**
 * Ends an event: its ordering and admin times move into the past, so it's
 * done. The caller is on its editor.
 */
export async function endEvent(page: Page) {
	await page.locator("#event-open").fill(`${day(-4)}T09:00`);
	await page.locator("#event-close").fill(`${day(-3)}T09:00`);
	await page.locator("#event-admin-end").fill(`${day(-2)}T09:00`);
	await page.getByRole("button", { name: "Save changes" }).click();
}

export async function newEvent(page: Page, draft: EventDraft) {
	await go(page, "/admin/events/new");
	await fillEvent(page, draft);
	await page.getByRole("button", { name: "Add event" }).click();
}

/** The top-bar button that says which event's orders are in view. */
export const picker = (page: Page) =>
	page.getByRole("button", { name: /^Event in view/ });

export async function pickEvent(page: Page, name: string | RegExp) {
	await picker(page).click();
	await page.getByRole("option", { name }).click();
	// Picking closes the list, so the page underneath shows the change.
	await expect(page.getByRole("listbox", { name: "Events" })).toHaveCount(0);
	await expect(picker(page)).toHaveAccessibleName(
		typeof name === "string" ? new RegExp(`Event in view: ${name}`) : name,
	);
}

export interface Shopper {
	lastName: string;
	email: string;
}

/**
 * Buys one bouquet as a guest, paying cash, and returns the order number
 * the confirmation page shows.
 */
export async function placeOrder(page: Page, shopper: Shopper) {
	await go(page, "/shop");
	await page.locator('a[href^="/products/"]').first().click();
	await page.getByRole("button", { name: "Add to Bag" }).click();
	// The bag counts it before checkout can see it.
	await expect(page.getByLabel(/^Open bag, [1-9]/).first()).toBeVisible();
	await go(page, "/checkout");

	await page.locator("#select-cl-1-trigger").click();
	await page.getByRole("option", { name: "1CL" }).click();
	await page.locator("#select-cl-3-trigger").click();
	await page.getByRole("option", { name: /Alfa/ }).first().click();
	await page.locator('input[name="serialNumber"]').fill("55001");
	await page.locator('input[name="lastName"]').fill(shopper.lastName);
	await page.locator('input[name="firstName"]').fill("Tester");
	await page.locator('input[name="email"]').fill(shopper.email);
	await page
		.locator('input[name="deliveryDate"]')
		.first()
		.check({ force: true });
	await page
		.locator('input[name="paymentMethod"][value="cash"]')
		.check({ force: true });

	await page.getByRole("button", { name: /Place order/ }).click();
	const review = page.getByRole("dialog");
	await review.getByRole("checkbox").check({ force: true });
	await review.getByRole("button", { name: /Place order/ }).click();

	await page.waitForURL(/\/order\/[0-9a-f-]{36}/);
	const number = page.getByText(/^#\d+$/).first();
	await expect(number).toBeVisible();
	return {
		number: (await number.textContent())?.trim() ?? "",
		url: page.url(),
	};
}
