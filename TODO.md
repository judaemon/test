# TODO

- **Rename "flowers" to something broader.** The flowers list (Admin → Flowers,
  the `flowers` and `flower_colors` tables, `FlowerRecord`, recipe `flower`
  fields) also holds greenery like Eucalyptus and Ornamental asparagus, which
  aren't flowers. Pick a word that covers both (e.g. "stems" or "ingredients")
  and rename the admin page, shop copy, tables and types together.
- **Send email, and verify accounts.** The templates and a Mailpit-only
  `sendEmail()` are ready (see "Email" in the README). Still needed: a provider
  (probably Amazon SES) and a verified sender address, added in
  `src/server/email/transport.ts` and allowed only in production.
  - Order emails: checkout already collects an address (`orders.email`). Send
    the order details, then restore the commented-out note under the Email
    field in `src/routes/checkout.tsx`.
  - Account verification: confirm a customer's email when they sign up, using
    Better Auth's `emailVerification` and `requireEmailVerification` options.
    Password reset by email would use the same setup.
- **Make checkout simple enough for a five-year-old.** Shoppers should never
  have to think: one clear next step at a time, big buttons, plain words, and
  no surprises at the end (e.g. a sale that doesn't apply to cash).
