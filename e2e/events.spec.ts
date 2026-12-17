import { expect, type Page, test } from "@playwright/test";

import {
	fillEvent,
	go,
	newEvent,
	openPage,
	pickEvent,
	picker,
	placeOrder,
	signIn,
} from "./helpers";

/**
 * The shop runs event by event: each event's orders start at #1, and a
 * finished event's orders stay in the admin to look back on. One story, in
 * order, on a fresh shop.
 */
test.describe.configure({ mode: "serial" });

let admin: Page;
let shopper: Page;
const pageErrors: string[] = [];
const closers: (() => Promise<void>)[] = [];

test.beforeAll(async ({ browser }) => {
	for (const role of ["admin", "shopper"] as const) {
		const opened = await openPage(browser);
		opened.page.on("pageerror", (error) =>
			pageErrors.push(`${role}: ${error}`),
		);
		closers.push(opened.close);
		if (role === "admin") admin = opened.page;
		else shopper = opened.page;
	}
	await signIn(admin);
});

test.afterAll(async () => {
	for (const close of closers) await close();
});

// No uncaught errors on any page, in any step.
test.afterEach(() => {
	expect(pageErrors).toEqual([]);
});

const springOrders: { number: string; url: string }[] = [];

test("with no current event the shop only shows, and takes no orders", async () => {
	await go(shopper, "/shop");
	await shopper.locator('a[href^="/products/"]').first().click();
	await expect(shopper.getByRole("button", { name: "Add to Bag" })).toHaveCount(
		0,
	);
});

test("with no events, event pages are empty and offer to add one", async () => {
	await go(admin, "/admin/orders");
	const empty = admin.getByRole("region", { name: "No events yet" });
	await expect(empty).toContainText("The shop is view only");
	// One message, not a banner on top of it.
	await expect(
		admin.getByRole("region", { name: "No event right now" }),
	).toHaveCount(0);
	await expect(
		admin.getByRole("heading", { level: 1, name: "Orders" }),
	).toHaveCount(0);
	await expect(picker(admin)).toHaveAccessibleName(/No event, no events yet/);
	await picker(admin).click();
	await expect(
		admin.getByRole("dialog").getByRole("link", { name: "+ Add an event" }),
	).toBeVisible();
	await admin.keyboard.press("Escape");
	await empty.getByRole("link", { name: "+ Add an event" }).click();
	await expect(admin).toHaveURL(/\/admin\/events\/new/);
});

test("making the first event current asks before opening the shop", async () => {
	await newEvent(admin, { name: "Spring Ball", status: "Current" });
	const confirm = admin.getByRole("alertdialog");
	await expect(confirm).toContainText("Open the shop for Spring Ball?");
	await expect(confirm).toContainText("numbered from #1");
	await confirm.getByRole("button", { name: "Open the shop" }).click();
	await expect(
		admin.getByText(
			"Spring Ball is the current event. Its orders are numbered from #1.",
		),
	).toBeVisible();
	await expect(picker(admin)).toHaveAccessibleName(
		/Event in view: Spring Ball, current/,
	);
});

test("orders in the current event are numbered from #1", async () => {
	springOrders.push(
		await placeOrder(shopper, { lastName: "Ayala", email: "ayala@e2e.test" }),
	);
	springOrders.push(
		await placeOrder(shopper, { lastName: "Bautista", email: "bau@e2e.test" }),
	);
	expect(springOrders.map((order) => order.number)).toEqual(["#1", "#2"]);
});

test("the admin lists the event's orders, and the picker counts them", async () => {
	await go(admin, "/admin/orders");
	await expect(admin.getByText("Ayala").first()).toBeVisible();
	await expect(admin.getByText("Bautista").first()).toBeVisible();
	await picker(admin).click();
	await expect(
		admin.getByRole("option", { name: /Spring Ball.*2 orders/ }),
	).toBeVisible();
	await admin.keyboard.press("Escape");
});

test("an event with orders can't be deleted; it says to mark it done", async () => {
	await go(admin, "/admin/events");
	await admin
		.getByRole("link", { name: /Spring Ball/ })
		.first()
		.click();
	await expect(admin.locator("#event-name")).toHaveValue("Spring Ball");
	await expect(admin.getByRole("button", { name: "Delete" })).toHaveCount(0);
	await expect(admin.getByText(/It has orders, so it stays/)).toBeVisible();
});

test("“Not yet” leaves the current event as it is", async () => {
	await go(admin, "/admin/events/new");
	await fillEvent(admin, { name: "Summer Ball", status: "Current" });
	await admin.getByRole("button", { name: "Add event" }).click();
	const confirm = admin.getByRole("alertdialog");
	await expect(confirm).toContainText("Make Summer Ball the current event?");
	await expect(confirm).toContainText("Spring Ball is the current event now");
	await expect(confirm).toContainText("2 orders stay");
	await confirm.getByRole("button", { name: "Not yet" }).click();
	await expect(confirm).toHaveCount(0);
	// Nothing saved: still on the new event form, Spring Ball still current.
	await expect(admin).toHaveURL(/\/admin\/events\/new/);
	await go(admin, "/admin/orders");
	await expect(picker(admin)).toHaveAccessibleName(/Spring Ball, current/);
});

test("making a new event current finishes the old one and starts fresh", async () => {
	await go(admin, "/admin/events/new");
	await fillEvent(admin, { name: "Summer Ball", status: "Current" });
	await admin.getByRole("button", { name: "Add event" }).click();
	await admin
		.getByRole("alertdialog")
		.getByRole("button", { name: "Make it current" })
		.click();
	await expect(
		admin.getByText(
			"Summer Ball is the current event. Its orders are numbered from #1.",
		),
	).toBeVisible();
});

test("with two events and none chosen, event pages ask which first", async () => {
	// A device that has never chosen (making an event current chooses it).
	await admin.context().clearCookies({ name: "oraia-admin-event" });
	await go(admin, "/admin/orders");
	await expect(
		admin.getByRole("heading", { name: "Choose an event" }),
	).toBeVisible();
	await expect(picker(admin)).toHaveAccessibleName(/Choose an event/);
	// The orders aren't shown until an event is picked.
	await expect(admin.getByText("Ayala")).toHaveCount(0);
	const table = admin.getByRole("table");
	await expect(
		table.getByRole("row", { name: /Spring Ball.*Done.*2/ }),
	).toBeVisible();
	await expect(
		table.getByRole("row", { name: /Summer Ball.*Current/ }),
	).toBeVisible();
	// Search narrows the list.
	await admin.getByPlaceholder("Search by event name…").fill("spring");
	await expect(table.getByRole("row", { name: /Summer Ball/ })).toHaveCount(0);
	await admin.getByPlaceholder("Search by event name…").fill("");

	await table.getByRole("button", { name: "Summer Ball" }).click();
	await expect(
		admin.getByRole("heading", { name: "Choose an event" }),
	).toHaveCount(0);
	await expect(picker(admin)).toHaveAccessibleName(/Summer Ball, current/);
	await expect(admin.getByText("Ayala")).toHaveCount(0);

	// Chosen once, other event pages open straight away.
	await go(admin, "/admin/reports");
	await expect(
		admin.getByRole("heading", { name: "Choose an event" }),
	).toHaveCount(0);
});

test("the switcher searches, and groups events by status", async () => {
	await go(admin, "/admin/orders");
	await picker(admin).click();
	await expect(
		admin.getByRole("option", { name: /Spring Ball.*2 orders/ }),
	).toBeVisible();
	await expect(admin.getByRole("group", { name: "Done" })).toContainText(
		"Spring Ball",
	);
	await expect(
		admin.getByRole("option", { name: /Summer Ball/, selected: true }),
	).toBeVisible();
	await admin.getByRole("combobox", { name: "Search events" }).fill("zzz");
	await expect(admin.getByText("No event matches “zzz”")).toBeVisible();
	await admin.getByRole("combobox", { name: "Search events" }).fill("spr");
	await expect(
		admin.getByRole("listbox", { name: "Events" }).getByRole("option"),
	).toHaveCount(1);
	await expect(admin.getByText(/^2 events$/)).toBeVisible();
	await expect(
		admin.getByRole("link", { name: /Go to all events/ }),
	).toBeVisible();
	await admin.keyboard.press("Escape");
	await expect(picker(admin)).toHaveAccessibleName(/Summer Ball, current/);
});

test("clearing the selection empties event pages until one is picked", async () => {
	await go(admin, "/admin/orders");
	await picker(admin).click();
	await admin.getByRole("button", { name: "Clear selection" }).click();
	await expect(
		admin.getByRole("heading", { name: "Choose an event" }),
	).toBeVisible();
	await expect(picker(admin)).toHaveAccessibleName(/Choose an event/);
	// Nothing chosen: nothing to clear.
	await picker(admin).click();
	await expect(
		admin.getByRole("button", { name: "Clear selection" }),
	).toHaveCount(0);
	await admin.keyboard.press("Escape");
	await admin
		.getByRole("table")
		.getByRole("button", { name: "Summer Ball" })
		.click();
	await expect(picker(admin)).toHaveAccessibleName(/Summer Ball, current/);
});

let summerFirst: { number: string; url: string };

test("the new event's first order is #1 again", async () => {
	summerFirst = await placeOrder(shopper, {
		lastName: "Cruz",
		email: "cruz@e2e.test",
	});
	expect(summerFirst.number).toBe("#1");
});

test("a past event is a click away, with a way back", async () => {
	await go(admin, "/admin/orders");
	await expect(admin.getByText("Cruz").first()).toBeVisible();
	await expect(admin.getByText("Ayala")).toHaveCount(0);

	await pickEvent(admin, /Spring Ball/);
	const notice = admin.getByRole("region", { name: "Event in view" });
	await expect(notice).toContainText("Spring Ball is done");
	await expect(notice).toContainText("not Summer Ball");
	await expect(admin.getByText("Ayala").first()).toBeVisible();
	await expect(admin.getByText("Cruz")).toHaveCount(0);

	await notice.getByRole("button", { name: "Back to Summer Ball" }).click();
	await expect(notice).toHaveCount(0);
	await expect(admin.getByText("Cruz").first()).toBeVisible();
});

test("the event in view follows you to every page of orders", async () => {
	await pickEvent(admin, /Spring Ball/);
	for (const path of [
		"/admin/order-log",
		"/admin/reports",
		"/admin/cards",
		"/admin/florists",
		"/admin/logs",
	]) {
		await go(admin, path);
		await expect(
			admin.getByRole("region", { name: "Event in view" }),
			path,
		).toContainText("Spring Ball");
		await expect(picker(admin)).toHaveAccessibleName(/Spring Ball, done/);
	}
	// Pages that aren't about one event's orders show neither.
	await go(admin, "/admin/products");
	await expect(
		admin.getByRole("region", { name: "Event in view" }),
	).toHaveCount(0);
	await expect(picker(admin)).toHaveCount(0);
	await go(admin, "/admin/orders");
	await pickEvent(admin, /Summer Ball/);
});

test("an old event's order opens to its own event", async () => {
	await pickEvent(admin, /Spring Ball/);
	await go(admin, "/admin/orders");
	await admin.getByText("Ayala").first().click();
	await expect(admin.getByRole("heading", { name: "Order #1" })).toBeVisible();
	await expect(admin.getByText(/Spring Ball/).first()).toBeVisible();
	await pickEvent(admin, /Summer Ball/);
});

test("printing from a done event asks first; the current one just prints", async () => {
	await go(admin, "/admin/reports");
	await admin.evaluate(() => {
		const w = window as unknown as { printed: number };
		w.printed = 0;
		window.print = () => {
			w.printed += 1;
		};
	});
	const printed = () =>
		admin.evaluate(() => (window as unknown as { printed: number }).printed);
	const printPage = admin.getByRole("button", { name: "Print this page" });

	await pickEvent(admin, /Spring Ball/);
	await printPage.click();
	const ask = admin.getByRole("alertdialog");
	await expect(ask).toContainText("Print from Spring Ball?");
	await expect(ask).toContainText("not Summer Ball’s");
	await ask.getByRole("button", { name: "Don’t print" }).click();
	await expect(ask).toHaveCount(0);
	expect(await printed()).toBe(0);

	await printPage.click();
	await ask.getByRole("button", { name: "Print Spring Ball" }).click();
	expect(await printed()).toBe(1);

	await pickEvent(admin, /Summer Ball/);
	await printPage.click();
	await expect(ask).toHaveCount(0);
	expect(await printed()).toBe(2);
});

test("pay links find the right order across events", async () => {
	// The current event's #1 pays at /pay/1.
	await go(shopper, summerFirst.url);
	const payNow = shopper.locator('a[href^="/pay/"]').first();
	await expect(payNow).toHaveAttribute("href", /\/pay\/1(\?|$)/);
	await go(shopper, "/pay/1");
	await expect(shopper.getByText(/#1\b/).first()).toBeVisible();

	// Spring Ball's #1 can't be /pay/1 any more: its link names it exactly.
	await go(shopper, springOrders[0].url);
	const oldLink = shopper.locator('a[href^="/pay/"]').first();
	const href = (await oldLink.getAttribute("href")) ?? "";
	expect(href).toMatch(/\/pay\/(o\d+|[0-9a-f-]{36})/);
	await go(shopper, href);
	// Which #1 it is, exactly, is covered by the pay key tests in
	// src/server/event-numbers.test.ts; here the old link still opens.
	await expect(
		shopper.getByRole("heading", { name: "Pay for your order" }),
	).toBeVisible();
	await expect(shopper.getByText("Order #1")).toBeVisible();
});

test("an event with no orders can be deleted", async () => {
	await newEvent(admin, { name: "Autumn Ball", status: "Upcoming" });
	await expect(admin.getByText("Event added.")).toBeVisible();
	await go(admin, "/admin/events");
	await admin
		.getByRole("link", { name: /Autumn Ball/ })
		.first()
		.click();
	await admin.getByRole("button", { name: "Delete" }).click();
	await admin.getByRole("button", { name: "Delete event" }).click();
	await expect(admin.getByText("Event deleted.")).toBeVisible();
	await go(admin, "/admin/events");
	await expect(admin.getByText("Autumn Ball")).toHaveCount(0);
});

test("making a past event current again carries its numbers on", async () => {
	await go(admin, "/admin/events");
	await admin
		.getByRole("link", { name: /Spring Ball/ })
		.first()
		.click();
	await expect(admin.locator("#event-name")).toHaveValue("Spring Ball");
	await admin.getByRole("radio", { name: /^Current/ }).check();
	await admin.getByRole("button", { name: "Save changes" }).click();
	const confirm = admin.getByRole("alertdialog");
	await expect(confirm).toContainText("Make Spring Ball the current event?");
	await expect(confirm).toContainText("carry on after its 2 orders");
	await expect(confirm).not.toContainText("#1");
	await confirm.getByRole("button", { name: "Make it current" }).click();
	await expect(
		admin.getByText(/Spring Ball is the current event\. New orders carry on/),
	).toBeVisible();

	const third = await placeOrder(shopper, {
		lastName: "Dizon",
		email: "dizon@e2e.test",
	});
	expect(third.number).toBe("#3");
});

test("stopping the current event asks first, then the shop is view only", async () => {
	await go(admin, "/admin/events");
	await admin
		.getByRole("link", { name: /Spring Ball/ })
		.first()
		.click();
	await expect(admin.locator("#event-name")).toHaveValue("Spring Ball");
	await admin.getByRole("radio", { name: /^Done/ }).check();
	await admin.getByRole("button", { name: "Save changes" }).click();
	const confirm = admin.getByRole("alertdialog");
	await expect(confirm).toContainText("Stop taking orders for Spring Ball?");
	await confirm.getByRole("button", { name: "Keep it current" }).click();
	await expect(confirm).toHaveCount(0);

	await admin.getByRole("button", { name: "Save changes" }).click();
	await confirm.getByRole("button", { name: "Stop orders" }).click();
	await expect(admin.getByText(/The shop is view only/)).toBeVisible();

	await go(shopper, "/shop");
	await shopper.locator('a[href^="/products/"]').first().click();
	await expect(shopper.getByRole("heading").first()).toBeVisible();
	await expect(shopper.getByRole("button", { name: "Add to Bag" })).toHaveCount(
		0,
	);

	// Following the current event and none is: no event's data, until one
	// is picked, on every event page.
	await go(admin, "/admin/orders");
	const notice = admin.getByRole("region", { name: "No event right now" });
	await expect(notice).toContainText("No event right now");
	await expect(notice).toContainText("until you make an event current");
	await expect(
		admin.getByRole("heading", { name: "Choose an event" }),
	).toBeVisible();
	await expect(admin.getByText("Dizon")).toHaveCount(0);
	for (const path of ["/admin/cards", "/admin/reports", "/admin/florists"]) {
		await go(admin, path);
		await expect(
			admin.getByRole("heading", { name: "Choose an event" }),
			path,
		).toBeVisible();
	}
	await expect(
		admin.getByRole("region", { name: "Event in view" }),
	).toHaveCount(0);
	await picker(admin).click();
	await expect(
		admin.getByText("No event is running right now. The shop is view only."),
	).toBeVisible();
	await admin.keyboard.press("Escape");
});
