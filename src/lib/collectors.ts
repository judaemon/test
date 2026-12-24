import { COMPANIES } from "~/lib/cadets";

/**
 * Cash collectors: the company S4/R4 who take cash for their company's
 * orders in one event. They sign in at /collect with an account name the
 * admin makes up (e.g. "alfasupshop2030"), not an email, and can only see
 * and mark their own company's cash orders for that event.
 */

/** better-auth's `role` for them: not staff, not a customer. */
export const COLLECTOR_AUTH_ROLE = "collector";

export const COLLECTOR_NAME_MAX = 60;
export const ACCOUNT_NAME_MIN = 3;
export const ACCOUNT_NAME_MAX = 40;
export const COLLECTOR_PASSWORD_MIN = 10;

/** Account names are typed on a phone: no spaces, any case. */
export const normalizeAccountName = (value: string) =>
	value.trim().toLowerCase();

export function accountNameProblem(value: string): string | undefined {
	const name = normalizeAccountName(value);
	if (name.length < ACCOUNT_NAME_MIN)
		return `Use at least ${ACCOUNT_NAME_MIN} characters.`;
	if (name.length > ACCOUNT_NAME_MAX)
		return `Keep it under ${ACCOUNT_NAME_MAX} characters.`;
	if (!/^[a-z0-9][a-z0-9._-]*$/.test(name))
		return "Use letters and numbers only (dots, dashes and underscores are fine), with no spaces.";
	return undefined;
}

const lettersAndDigits = (value: string) =>
	value.toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * A collector's password can't be worked out from what everyone knows: the
 * account name, or the company and event (e.g. "AlfaSupshop2030"). Anyone who
 * learns the pattern could otherwise sign in as any company.
 */
export function collectorPasswordProblem(
	password: string,
	about: { accountName: string; company: string; eventName: string },
): string | undefined {
	if (password.length < COLLECTOR_PASSWORD_MIN)
		return `Use a password with at least ${COLLECTOR_PASSWORD_MIN} characters.`;
	if (password.length > 128) return "That password is too long.";
	const plain = lettersAndDigits(password);
	const account = lettersAndDigits(about.accountName);
	const company = lettersAndDigits(about.company);
	const event = lettersAndDigits(about.eventName);
	if (account && plain.includes(account))
		return "Don’t put the account name in the password: anyone could guess it.";
	if (company && event && plain.includes(company) && plain.includes(event))
		return "Don’t build the password from the company and event: anyone could guess it. Use Generate.";
	if (event && plain === event)
		return "Don’t use the event name as the password: anyone could guess it.";
	return undefined;
}

/** A password that's easy to read out and type: three short words of letters and digits. */
export function generateCollectorPassword(): string {
	// No 0/O, 1/l/I: it's read off a screen and typed on a phone.
	const letters = "abcdefghjkmnpqrstuvwxyz";
	const digits = "23456789";
	const pick = (from: string, count: number) => {
		const bytes = crypto.getRandomValues(new Uint32Array(count));
		return Array.from(bytes, (n) => from[n % from.length]).join("");
	};
	return [pick(letters, 4), pick(digits, 4), pick(letters, 4)].join("-");
}

/**
 * The sign-in system needs an email, so each account name gets one on a
 * domain that can never receive mail. Nobody sees or types it.
 */
export const collectorEmail = (accountName: string) =>
	`${normalizeAccountName(accountName)}@collectors.oraia.invalid`;

/** True for the made-up emails above: only collector accounts may use them. */
export const isCollectorEmail = (email: string) =>
	email.trim().toLowerCase().endsWith("@collectors.oraia.invalid");

export const isCompanyName = (value: string) =>
	COMPANIES.some((company) => company.name === value);

/** One order on a collector's list. */
export interface CollectOrder {
	id: string;
	number: string;
	name: string;
	className: string;
	serialNumber: string;
	total: number;
	currency: string;
	/** The cash is in: the payment is marked paid or verified. */
	received: boolean;
	/** Who marked it, and when; unset until it's marked. */
	receivedBy?: string;
	receivedAt?: string;
	/** Cancelled after the cash came in: it's owed back. */
	cancelled: boolean;
	/** The shop has started on it, so only the admin can undo the payment. */
	locked: boolean;
	createdAt: string;
}

export interface CollectorPage {
	collector: { name: string; accountName: string; company: string };
	/**
	 * Signed in to the admin rather than as a collector: staff who can check
	 * payments use the page without signing in again. `companies` lists the
	 * ones they can switch between, when there's more than one.
	 */
	staff?: { companies: string[] };
	/** Null when the admin removed the event the account was for. */
	event: { id: string; name: string } | null;
	orders: CollectOrder[];
}
