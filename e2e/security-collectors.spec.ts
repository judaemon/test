import { expect, test } from "@playwright/test";

import { E2E_URL } from "./env";
import { go, newEvent, openPage, signIn } from "./helpers";

/**
 * Cash collectors (Admin → Cash collectors) from the outside: nobody else can
 * take their sign-in emails, their passwords can't be guessed from the
 * company and event, and their account reaches only /collect. Runs after
 * events.spec, which needs a shop with no current event.
 */

test("cash collector accounts can't be abused", async ({ browser }) => {
	const a = await openPage(browser);
	await signIn(a.page);
	await newEvent(a.page, { name: "Sec Ball", status: "Current" });
	await a.page
		.getByRole("alertdialog")
		.getByRole("button", { name: "Open the shop" })
		.click();

	// Squatting: a shopper can't sign up with a collector email.
	const squat = await a.page.request.post(`${E2E_URL}/api/auth/sign-up/email`, {
		headers: { origin: E2E_URL },
		data: {
			email: "bravosecball@collectors.oraia.invalid",
			password: "SomePassword123",
			name: "X",
		},
	});
	expect(squat.status()).toBe(400);
	const normal = await browser.newContext();
	const ok = await normal.request.post(`${E2E_URL}/api/auth/sign-up/email`, {
		headers: { origin: E2E_URL },
		data: { email: "real@e2e.test", password: "SomePassword123", name: "Real" },
	});
	expect(ok.status()).toBe(200);
	// …nor move their account onto one.
	const moved = await normal.request.post(`${E2E_URL}/api/auth/change-email`, {
		headers: { origin: E2E_URL },
		data: { newEmail: "alfa@collectors.oraia.invalid" },
	});
	expect(moved.status()).not.toBe(200);
	await normal.close();

	// Sidebar link to the collector page, in a new tab.
	await go(a.page, "/admin/orders");
	const link = a.page.getByRole("link", { name: /Collector page/ });
	await expect(link).toHaveAttribute("href", "/collect");
	await expect(link).toHaveAttribute("target", "_blank");
	const [tab] = await Promise.all([a.page.waitForEvent("popup"), link.click()]);
	await tab.waitForURL(/\/collect\/sign-in/);
	await expect(
		tab.getByText(/You’re signed in as Owner in the admin/),
	).toBeVisible();
	await tab.close();

	// Weak password refused; generated one accepted.
	await go(a.page, "/admin/collectors");
	await a.page.getByRole("button", { name: "Add a collector" }).click();
	await a.page.getByLabel("Company").selectOption("Bravo");
	const pw = a.page.getByRole("textbox", { name: /^Password/ });
	await pw.fill("BravoSecBall");
	await a.page.getByRole("button", { name: "Add collector" }).click();
	await expect(a.page.getByText(/anyone could guess it/)).toBeVisible();
	await a.page.getByRole("button", { name: "Generate" }).click();
	const generated = await pw.inputValue();
	expect(generated).toMatch(/^[a-z]{4}-[2-9]{4}-[a-z]{4}$/);
	await a.page.getByRole("button", { name: "Add collector" }).click();
	await expect(a.page.getByText("Collector added")).toBeVisible();

	// Server refuses a guessable password even without the form.
	// (Reset with a weak one.)
	await a.page.getByRole("button", { name: "Reset password" }).click();
	await a.page
		.getByRole("textbox", { name: /New password/ })
		.fill("bravosecball");
	await a.page
		.getByRole("button", { name: "Set password", exact: true })
		.click();
	await expect(a.page.getByText(/anyone could guess it/)).toBeVisible();
	await a.page.getByRole("button", { name: "Cancel", exact: true }).click();

	// Rename the account: sign-in follows the new name.
	await a.page.getByRole("button", { name: "Edit" }).click();
	await a.page.getByLabel("Account name").fill("bravocash");
	await a.page.getByRole("button", { name: "Save" }).click();
	await expect(a.page.getByText("Changes saved")).toBeVisible();

	// Not listed among shop users.
	await go(a.page, "/admin/users");
	await expect(a.page.getByText("collectors.oraia.invalid")).toHaveCount(0);

	const c = await openPage(browser);
	await go(c.page, "/collect/sign-in");
	await c.page.getByLabel("Account name").fill("bravosecball");
	await c.page.getByRole("textbox", { name: /^Password/ }).fill(generated);
	await c.page.getByRole("button", { name: "Sign in" }).click();
	await expect(c.page.getByText("don’t match")).toBeVisible();
	await c.page.getByLabel("Account name").fill("bravocash");
	await c.page.getByRole("button", { name: "Sign in" }).click();
	await expect(
		c.page.getByRole("heading", { name: "Bravo cash" }),
	).toBeVisible();

	// A collector calling admin server functions gets nothing.
	await go(c.page, "/admin/collectors");
	await expect(c.page).toHaveURL(/\/admin\/login/);
	await a.close();
	await c.close();
});
