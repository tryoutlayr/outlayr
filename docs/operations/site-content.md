# Importing site content into EmDash

Run these commands in `apps/site`. The generator reads the YAML and MDX snapshot, validates each file and checks snippet references and SEO lengths. It writes the collections and published content to the ignored `seed/.content.json`. The bundled `seed/seed.json` remains schema only.

Each translation has a stable ID based on its collection, slug and locale. The English entry is the source when available. Otherwise the first available site locale is the source. Applying again updates matching entries, including their publication status. This can overwrite newer edits in EmDash. Removing a file does not delete a published entry.

## Local development

For a fresh checkout, start `vp run dev`, visit the local EmDash admin once to initialize the D1 tables and stop the dev server with `vp exec astro dev stop`. Then run

```sh
vpx scripts/cms-import.ts
vp exec emdash seed seed/.content.json --validate
vpx scripts/cms-apply.ts
vp run dev
```

The apply script uses EmDash's seed API with conflict updates through Wrangler's D1 binding. By default remote bindings are disabled and it uses the site's local `.cloudflare/state/v3` directory.

## Remote D1

Use a checkout with current legal text and an initialized EmDash database. Verify that the D1 ID in `scripts/cms-d1.json` matches the intended `DB` in `cloudflare.config.ts`. The import needs authenticated Wrangler access to that database. Cache invalidation needs an authenticated EmDash CLI session for the target site. The commands below target the staging site.

```sh
vpx scripts/cms-import.ts
vp exec emdash seed seed/.content.json --validate
vpx scripts/cms-apply.ts --remote
vp exec emdash cache invalidate --url https://next.tryoutlayr.com --all
```

The remote configuration binds only D1. Direct seed writes bypass the admin's normal publish hooks, so clear the site's caches after applying. Check the created and updated counts before opening a detail page and its translations.
