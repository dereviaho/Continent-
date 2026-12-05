# Profit codes and production readiness

## Deployment order for this change

1. Use an isolated Supabase test database and Vercel preview (never point the preview at the restaurant production database).
2. Apply migration 20261203000007_profit_product_codes.sql to the test database. For an already initialized database, apply the migration only; do not rerun all-in-one.sql.
3. Sign in as a manager, add a catalogue item with unit kg and code 001001. Refresh the page: the code must retain its leading zeroes. Try assigning the same code to a second product within the same organization; the API must reject it.
4. Sign in as a restaurant employee. Confirm that they cannot edit the catalogue. Open a sample invoice with a recognized item and an alternate supplier name previously linked to that item. Verify the existing catalogue code appears, and that switching to another item or an uncoded item updates the code shown. Confirm the invoice. Reload it and check the item, quantity, unit, and code.
5. In the merge flow, confirm that a coded item cannot be discarded as the source of a merge. An uncoded duplicate can be merged into the coded item.
6. Verify the production database backup and restore procedure before applying the additive migration in production. Apply the migration before releasing the app build. If the app needs to be rolled back, leave the additive column and saved codes in place.

## Before declaring production readiness

- Verify camera upload and receipt recognition on a phone using a representative invoice; exercise all relevant restaurant roles and confirm cross-restaurant access is denied.
- Obtain the actual purchase-receipt import template accepted by the installed Profit module. Verify the required columns, warehouse and supplier identifiers, date and decimal formats, and the source unit versus the Profit unit. Never silently assume a conversion (such as package to kg) or invent a code for an unmapped item.
- In the Profit test environment, check import of one confirmed invoice and document the response to a repeated import. Codes stay text all the way to the generated spreadsheet. Do not post an invoice to a live warehouse as a test.
- Profit remains the source for sales/recipe consumption and the stocktake. Verify expected versus actual stock for one restaurant before rolling out across the network.

## Photo recognition through Vercel AI Gateway (opt-in)

Existing direct Anthropic and OpenAI connections are unchanged. The new route
is inactive unless `AI_PROVIDER=vercel_gateway`, `AI_MODEL` is an explicitly
selected Gateway model ID (`provider/model`), and Vercel supplies its short-lived
`VERCEL_OIDC_TOKEN`. Do not store a static copy of that token. Verify team credit
and model eligibility before enabling the route, and use a synthetic invoice
first. The model needs vision, structured JSON, and file input if PDF is enabled.
Photo/PDF data will be sent to the selected model through Vercel; confirm the
provider and applicable data terms for real invoices. No Gateway retries or
additional AI requests for product matching are made by this configuration.

Without a provider, a verified uploaded photo remains attached to an editable
manual draft. The Profit match runs independently from OCR: a single normalized
exact match can fill a code, fuzzy or ambiguous matches need employee selection,
and approval persists the mapping in the same database transaction. The existing
organization-level uniqueness constraint is still enforced.
