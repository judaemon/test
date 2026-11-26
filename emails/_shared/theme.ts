/**
 * ORAIA's colors and type for email (see DESIGN.md). Email clients ignore web
 * fonts and most CSS, so headings fall back to Georgia and styles are inline.
 */
export const color = {
	cream: "#fbf7f0",
	petal50: "#fdf4f6",
	petal100: "#fbe6ec",
	petal200: "#f6cdd8",
	petal700: "#9e3d58",
	petal900: "#5c1f31",
	sage600: "#5f6f51",
	ink: "#3b2a2f",
	muted: "#7a6a6f",
	white: "#ffffff",
	warnBg: "#fdf6e3",
	warnInk: "#8a5a12",
} as const;

export const serif = "Fraunces, Georgia, 'Times New Roman', serif";
export const sans =
	"-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";

/** ₱2,999, or ₱2,999.50 when there are centavos; same as the shop. */
export function peso(amount: number, currency = "PHP") {
	const digits = Number.isInteger(amount) ? 0 : 2;
	return new Intl.NumberFormat("en-PH", {
		style: "currency",
		currency,
		minimumFractionDigits: digits,
		maximumFractionDigits: digits,
	}).format(amount);
}

/** Where links and images point. Previews and Mailpit use the live site's images. */
export const DEFAULT_SITE_URL = "https://oraiashop.com";
