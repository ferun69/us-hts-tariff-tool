# Publishing checklist

Nothing has been published and no accounts have been created.

## Apify Store
1. Create an Apify account. In Apify Console → Actors, create a new Actor and upload this folder (or run `apify login` + `apify push`).
2. The Dockerfile builds the HTS index and compiles the code.
3. In monetization settings choose **Pay per event** and add `hts-lookup`, `hts-search`, `us-duty-estimate`, `trade-programs-list`. `batch_estimate_us_duty` charges `us-duty-estimate` once per successfully estimated line.
4. Publish to Apify Store.

## MCPize
1. Create an MCPize developer account and connect Stripe Connect for payouts.
2. Deploy with `npx mcpize deploy` (uses `mcpize.yaml`) or connect the GitHub repo.
3. Set pricing and publish to the marketplace.
