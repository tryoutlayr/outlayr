# Site content

Guides, comparisons, countries, help, legal pages, posts and snippets live in EmDash on the production D1 database. Edit them in the admin at `https://tryoutlayr.com/_emdash/admin`. Publishing purges the cached pages, so there is no deploy.

A fresh local database has the schema from `apps/site/seed/seed.json` and no content. To copy production content into it, run these in `apps/site`, with `vp run dev` running and the local admin set up once:

```sh
vp exec emdash login --url https://tryoutlayr.com
vp exec emdash site export --url https://tryoutlayr.com --output /tmp/outlayr.emdash
vp exec emdash login --url http://localhost:4321
vp exec emdash site import /tmp/outlayr.emdash --url http://localhost:4321 --analyze
```

`--analyze` prints a plan digest. Apply it with `vp exec emdash site import /tmp/outlayr.emdash --url http://localhost:4321 --plan <digest> --confirm`. The import only writes into an empty site.
