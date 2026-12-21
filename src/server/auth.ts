import { type BetterAuthOptions, betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
import { getMigrations } from "better-auth/db/migration";
import { admin } from "better-auth/plugins";
import { tanstackStartCookies } from "better-auth/tanstack-start/solid";

import { COLLECTOR_AUTH_ROLE, isCollectorEmail } from "~/lib/collectors";
import { siblingOrigins } from "~/lib/origins";
import { getDb, liveDb } from "./db";
import { adoptAdminAccounts, OWNER_ROLE_ID } from "./migrations/roles";

/**
 * One account system. better-auth's `role` only says who is staff:
 *  - "customer": anyone who signs up on the shop (the default role).
 *  - "user":     staff, added from Admin → Staff. The first, the owner, is
 *                seeded from ADMIN_EMAIL / ADMIN_PASSWORD.
 * What staff can do comes from their roles in Admin → Roles (roles-repo.ts),
 * and a person can have several. "admin" accounts from before that become
 * Owners on start-up, so nobody holds better-auth's own admin role and its
 * admin endpoints stay closed. Sign-ups can't choose their role: the admin
 * plugin marks `role` as input: false.
 */
const options = {
	// Follows the database across an import, without a restart.
	database: liveDb(),
	trustedOrigins: siblingOrigins(process.env.BETTER_AUTH_URL),
	emailAndPassword: {
		enabled: true,
		minPasswordLength: 10,
	},
	session: {
		expiresIn: 60 * 60 * 24 * 7,
		updateAge: 60 * 60 * 24,
	},
	databaseHooks: {
		user: {
			create: {
				// Collector sign-ins use made-up emails (see lib/collectors). Only the
				// admin, creating a collector, may use one: a shopper signing up
				// with it could take the account name before the admin does.
				before: async (user) => {
					const role = (user as { role?: string }).role;
					if (isCollectorEmail(user.email) && role !== COLLECTOR_AUTH_ROLE)
						throw new APIError("BAD_REQUEST", {
							message: "That email can’t be used. Try another.",
						});
				},
			},
			update: {
				// Nobody moves their own account onto a collector email. The admin
				// renaming a collector does this from the server, outside a request.
				before: async (user, context) => {
					if (context && user.email && isCollectorEmail(user.email))
						throw new APIError("BAD_REQUEST", {
							message: "That email can’t be used. Try another.",
						});
				},
			},
		},
	},
	// Must stay last so it can set cookies for every other plugin's responses.
	plugins: [admin({ defaultRole: "customer" }), tanstackStartCookies()],
} satisfies BetterAuthOptions;

const createAuth = () => betterAuth(options);
export type Auth = ReturnType<typeof createAuth>;

let authPromise: Promise<Auth> | undefined;

/**
 * Migrates the auth tables *before* constructing better-auth (it checks the
 * schema on start-up), then seeds the owner account on first run.
 */
export function getAuth() {
	authPromise ??= (async () => {
		const { runMigrations } = await getMigrations(options);
		await runMigrations();
		const auth = createAuth();
		await seedOwner(auth);
		adoptAdminAccounts(getDb());
		return auth;
	})();
	return authPromise;
}

async function seedOwner(auth: Auth) {
	const { n } = getDb().query('SELECT COUNT(*) AS n FROM "user"').get() as {
		n: number;
	};
	if (n > 0) return;
	const email = process.env.ADMIN_EMAIL;
	const password = process.env.ADMIN_PASSWORD;
	if (!email || !password) {
		console.warn(
			"[oraia] No admin accounts yet. Set ADMIN_EMAIL and ADMIN_PASSWORD and restart to create the owner account.",
		);
		return;
	}
	if (password.length < options.emailAndPassword.minPasswordLength) {
		console.error(
			`[oraia] ADMIN_PASSWORD must be at least ${options.emailAndPassword.minPasswordLength} characters. Owner account not created.`,
		);
		return;
	}
	try {
		// Called without request headers, so the admin plugin allows it.
		const { user } = await auth.api.createUser({
			body: { email, password, name: "Owner", role: "user" },
		});
		getDb()
			.query(
				"INSERT OR IGNORE INTO user_roles (user_id, role_id) VALUES ($id, $role)",
			)
			.run({ id: user.id, role: OWNER_ROLE_ID });
		console.info(`[oraia] Created owner account ${email}.`);
	} catch (error) {
		// Never let a bad seed value take sign-in down for everyone.
		console.error("[oraia] Couldn’t create the owner account:", error);
	}
}
