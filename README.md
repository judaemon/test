Welcome to your new TanStack Start app!

# Getting Started

To run this application:

```bash
bun install
bun --bun run dev
```

# Building For Production

To build this application for production:

```bash
bun --bun run build
bun run start
```

The server must run on Bun: products, orders and staff accounts live in a SQLite database via `bun:sqlite`.

# ORAIA admin

The admin lives at `/admin` (to-do board, orders and payment checks, products & stock, payment accounts, staff).

**First owner account.** There is no public sign-up. Add these to `.env.local`, then restart the server once; the owner account is created on first start and the variables are ignored after that:

```bash
ADMIN_EMAIL=you@example.com
ADMIN_PASSWORD=a-long-password   # at least 10 characters
```

**Demo data.** For local testing, `bun run db:seed` adds demo accounts (`owner@oraia.test` / `oraia-owner-2026`, `staff@oraia.test` / `oraia-staff-2026`), demo bouquets (Odette, Celeste and Mirabel cover each stock and pre-order case) and 16 orders spread across the board, payment methods and payment states. `bun run db:seed --reset` wipes products, orders, payment settings and accounts first. `bun run db:seed:sizes` only gives the starter sizes builder prices (Petite free, Classic ₱200, Impressive ₱450, Grand ₱800) and switches the bouquet builder on. `bun run db:seed:stock` puts the stock and pre-order cases back (2 left then pre-order, pre-order with slots, sold out, pre-order closed, a set ready date, no limit, the last one) after test orders use them up, and prints where to see each. It refuses to run with `NODE_ENV=production`.

Owners add staff from **Admin → Staff**. Staff can run the board, orders and stock; owners can also change payment accounts and staff.

**Data.** Everything is stored under `.data/` (git-ignored):

| Path | Contents | Env override |
| --- | --- | --- |
| `.data/oraia.sqlite` | products, orders, payment accounts, staff accounts | `DATABASE_PATH` |
| `.data/uploads/products`, `payments` | product photos and QR codes (public) | `UPLOAD_DIR` |
| `.data/uploads/proofs` | customers' payment screenshots (staff only) | `UPLOAD_DIR` |

Back up `.data/` regularly. The database is created and seeded with the starter catalog and sample payment accounts on first run; replace the sample QR codes from **Admin → Payments** before taking real orders.

**Events.** Orders belong to the event that was current when they were placed (Admin → Events), and each event numbers its orders from #1. The shop-wide count keeps going underneath (`orders.number`, shown as `Order.seq`): the order printer follows it, and `/pay/o<count>` opens an older event's order whose plain number now means the current event's. The event picker in the admin's top bar chooses which event Orders, Reports, Cards, Florists and Logs show (remembered per browser; picking the current event goes back to following whichever is current); it starts on the current event. Making a new event current from its editor marks the old one done in the same step (it asks first, as does anything that opens or closes the shop), and an event with orders can’t be deleted, only marked done. While a done event is in view, printing (cards, reports, the supplier checklist) asks first, so last event’s cards don’t get printed by mistake.

**Catalog snapshot.** `.data/` is never committed, because it also holds orders, accounts and payment details. To keep the catalog in git, run `bun run catalog:export` before committing: it saves products, stock, custom bouquet settings and their photos to `catalog-snapshot/`. On a fresh install, `bun run catalog:import` restores them. It refuses if the shop already has orders, since its stock may be newer; `--force` replaces the catalog anyway and leaves orders alone.

**Copy of the live shop.** To test with the real shop (bouquets, flowers, orders, accounts and every photo), the owner can click **Download all data** under Admin → Staff, then run `bun run data:import <file.zip>` with the dev server stopped. Or set `DATA_EXPORT_TOKEN` on the live server and `PROD_URL` + the same token in your local `.env`, and run `bun run data:pull`. Your current `.data/` is moved to `.data-backups/` first, never deleted. Login sessions are left out of the export, so sign in with your own password. The zip holds real customers' data: keep it private.

## Email

Email templates are in `emails/`, built with [React Email](https://react.email): order received, payment confirmed, payment problem, confirm email and reset password. Nothing sends them yet. Checkout and sign-up will call `sendEmail()` from `src/server/email/send.ts` once a provider is chosen (probably Amazon SES).

**No real email leaves this machine.** The only transport is [Mailpit](https://mailpit.axllent.org), a local inbox that catches every message and delivers none. This matters because a copy of the live shop (`bun run data:pull`) holds real customers' addresses.

| `EMAIL_TRANSPORT` | What happens |
| --- | --- |
| unset | `mailpit` in development, `off` in production |
| `mailpit` | Sent to Mailpit. `MAILPIT_HOST` must be this machine (or the `mailpit` container), and the server on its web port must answer as Mailpit, or nothing is sent |
| `off` | Nothing is sent; the server logs a line with the address masked |
| anything else (`ses`, `smtp`, …) | Refused with an error: no provider is connected yet |

- `bun run mailpit`: start Mailpit in Docker (inbox at http://localhost:8025, SMTP on 1025). If you have another Mailpit running on those ports, that one works too.
- `bun run email:test`: send every template, with made-up data, to Mailpit. Add a name to send just one, e.g. `bun run email:test order-received`.
- `bun run email:dev`: live preview of the templates at http://localhost:3002 while you edit them. **Don't use its Send button**: it sends through React Email's hosted service to whatever address you type, bypassing Mailpit. Use `bun run email:test` instead.

Templates are React, not Solid: `vite.config.ts` keeps the Solid compiler away from `emails/`, and each file starts with `/** @jsxImportSource react */`. Each one has `PreviewProps` with a made-up customer at `oraia.test`; keep it that way.

## Testing

- `bun run test`: the unit tests in `src` (pricing, checkout rules, per-event order numbers, logs, and the email guard). They run on a throwaway database.
- `bun run test:e2e`: browser tests in `e2e/` with Playwright. They start their own dev server on port 3210 with a fresh database in the temp folder, so your data and a dev server on 3000 are left alone. The first time, run `bunx playwright install chromium`. They walk through the events story: opening the shop, orders numbered from #1, switching to a new event, looking back at the old one, pay links, stopping orders, and printing from a done event. A failed run leaves screenshots and a trace in `e2e/.results` and a report in `e2e/.report`.

## Styling

This project uses [Tailwind CSS](https://tailwindcss.com/) for styling.

### Removing Tailwind CSS

If you prefer not to use Tailwind CSS:

1. Remove the demo pages in `src/routes/demo/`
2. Replace the Tailwind import in `src/styles.css` with your own styles
3. Remove `tailwindcss()` from the plugins array in `vite.config.ts`
4. Remove `@tailwindcss/vite` and `tailwindcss` from `package.json`


## Deploy with Nitro

This project uses Nitro as a generic server adapter, so it can run on any Node-compatible host.

```bash
npm run build
node dist/server/index.mjs
```

The build output is a self-contained Node server. To deploy, push the `dist/` directory to your host (Render, Fly.io, your own VPS, etc.) and run the server command above.

For host-specific presets (Vercel, Netlify, Cloudflare, AWS Lambda, etc.) and tuning, see https://v3.nitro.build/deploy.


## Solid-UI

This installation of Solid-UI follows the manual instructions but was modified to work with Tailwind V4.

To install the components, run the following command (this install button):

```bash
bunx --bun solidui-cli@latest add button
```


## Setting up Better Auth

1. Generate and set the `BETTER_AUTH_SECRET` environment variable in your `.env.local`:

   ```bash
   bunx --bun @better-auth/cli secret
   ```

2. Visit the [Better Auth documentation](https://www.better-auth.com) to unlock the full potential of authentication in your app.

### Adding a Database (Optional)

Better Auth can work in stateless mode, but to persist user data, add a database:

```typescript
// src/lib/auth.ts
import { betterAuth } from "better-auth";
import { Pool } from "pg";

export const auth = betterAuth({
  database: new Pool({
    connectionString: process.env.DATABASE_URL,
  }),
  // ... rest of config
});
```

Then run migrations:

```bash
bunx --bun @better-auth/cli migrate
```



## Routing

This project uses [TanStack Router](https://tanstack.com/router) with file-based routing. Routes are managed as files in `src/routes`.

### Adding A Route

To add a new route to your application just add a new file in the `./src/routes` directory.

TanStack will automatically generate the content of the route file for you.

Now that you have two routes you can use a `Link` component to navigate between them.

### Adding Links

To use SPA (Single Page Application) navigation you will need to import the `Link` component from `@tanstack/solid-router`.

```tsx
import { Link } from "@tanstack/solid-router";
```

Then anywhere in your JSX you can use it like so:

```tsx
<Link to="/about">About</Link>
```

This will create a link that will navigate to the `/about` route.

More information on the `Link` component can be found in the [Link documentation](https://tanstack.com/router/v1/docs/framework/solid/api/router/linkComponent).

### Using A Layout

In the File Based Routing setup the layout is located in `src/routes/__root.tsx`. Anything you add to the root route will appear in all the routes.

More information on layouts can be found in the [Layouts documentation](https://tanstack.com/router/latest/docs/framework/solid/guide/routing-concepts#layouts).

## Server Functions

TanStack Start provides server functions that allow you to write server-side code that seamlessly integrates with your client components.

```tsx
import { createServerFn } from '@tanstack/solid-start'

const getServerTime = createServerFn({
  method: 'GET',
}).handler(async () => {
  return new Date().toISOString()
})
```

## Data Fetching

There are multiple ways to fetch data in your application. You can use TanStack Query to fetch data from a server. But you can also use the `loader` functionality built into TanStack Router to load the data for a route before it's rendered.

For example:

```tsx
import { createFileRoute } from '@tanstack/solid-router'

export const Route = createFileRoute('/people')({
  loader: async () => {
    const response = await fetch('https://swapi.dev/api/people')
    return response.json()
  },
  component: PeopleComponent,
})

function PeopleComponent() {
  const data = Route.useLoaderData()
  return (
    <ul>
      <For each={data().results}>
        {(person) => <li>{person.name}</li>}
      </For>
    </ul>
  )
}
```

Loaders simplify your data fetching logic dramatically. Check out more information in the [Loader documentation](https://tanstack.com/router/latest/docs/framework/solid/guide/data-loading#loader-parameters).




## Linting & Formatting

This project uses [Biome](https://biomejs.dev/) for linting and formatting. The following scripts are available:


```bash
bun --bun run lint
bun --bun run format
bun --bun run check
```


# Learn More

You can learn more about all of the offerings from TanStack in the [TanStack documentation](https://tanstack.com).

For TanStack Start specific documentation, visit [TanStack Start](https://tanstack.com/start).
