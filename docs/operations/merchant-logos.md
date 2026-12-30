# Merchant logos

The app reads logos from `https://logos.tryoutlayr.com/merchants/<domain>`, a Worker in `apps/logos`. It serves only the `merchants/` folder of the `outlayr-files` bucket, because that bucket also holds users' private photos, so never turn on public access for the bucket.

A stored logo answers with an `ETag` and a 30 day `max-age`. A missing logo is looked up once, stored, and served from R2 from then on. Google and DuckDuckGo get a 750 ms head start. If they miss, stall or return a small icon, the Worker checks the www variant and the merchant's site in parallel. If no image has arrived after another 750 ms, Wikidata can start while those requests finish. A merchant icon takes precedence over a Wikidata wordmark.

The site lookup checks declared icons, `/apple-touch-icon.png` and `/favicon.ico`. If those fail, it can use a logo marked on a link back to the homepage. That image must be on the merchant's own HTTPS origin and cannot redirect.

The first usable icon starts a shared deadline for optional upgrades. A sharp icon gives the other service 100 ms to return a larger one. A smaller icon allows up to 650 ms across the remaining sources. Upgrades stop by the fourth second of the lookup to leave time to store and serve the image. A lookup with no icon yet can continue in the background after a 503.

The backend and phone use the same byte checks in `packages/money/src/logo-acceptance.ts`. For grounded live tests, use the local source lookup because even a HEAD request to the deployed Worker can populate the production bucket.

Deploy the Worker before shipping an app version that reads from it:

```sh
vp run --filter @outlayr/logos deploy
node apps/logos/scripts/seed.mjs
```

The seed asks for every merchant in `packages/money/src/merchant-catalog.ts`.

## Filling the shared merchant list

Web lookups save each shop to `merchantKnowledge` for 90 days, so the next person gets its logo and category at once. `packages/backend/scripts/seed-merchants.ts` does those lookups ahead of time for known brands in Venezuela, Mexico, Argentina and Colombia. It skips shops that are still saved, so run it again after 90 days.

It spends up to 8 Firecrawl credits a shop, usually 4, from the plan production uses, and stops when fewer than `--reserve` credits are left (10,000 by default). Without `--write` it only prints the counts. Deploy the backend first.

```sh
cd packages/backend
CONVEX_SELF_HOSTED_URL=... CONVEX_SELF_HOSTED_ADMIN_KEY=... FIRECRAWL_API_KEY=... vpx scripts/seed-merchants.ts --write --limit 20
```

Look at every new logo afterwards. The first fill passed all automatic checks and still saved a government shop whose site served a gambling logo, and an airline under a clothing brand's site. Replace a bad logo as below. Correct a wrong site with `merchantKnowledge:record`, then add the shop to `CORRECTED` in the script.

## Replacing a logo

A lookup never overwrites an object, so a logo placed by hand stays. Overwrite it, then purge `https://logos.tryoutlayr.com/merchants/<domain>` from the Cloudflare cache so people get it before the 30 days run out:

```sh
vp dlx wrangler@4.152.0 r2 object put outlayr-files/merchants/<domain> --file logo.png --content-type image/png --remote
```

To remove a logo at a brand's request, delete the object the same way with `r2 object delete`, and purge the url. A removed domain can be looked up again, so store a replacement if it must not come back.

The marketing site keeps its own copy of the logos its app replicas show. To remove one there, delete `apps/site/public/media/logos/<domain>.webp` and the domain's line in `apps/site/src/components/app-ui/logos.json`, fix what the type check then flags, deploy the site, and purge the file's url.
