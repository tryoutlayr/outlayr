import { glob } from "astro/loaders";
import { defineCollection } from "astro:content";

import { schemas } from "../scripts/cms-schemas";

export const collections = {
    compare: defineCollection({
        loader: glob({ base: "./content/compare", pattern: "**/*.yaml" }),
        schema: schemas.compare,
    }),
    countries: defineCollection({
        loader: glob({ base: "./content/countries", pattern: "**/*.yaml" }),
        schema: schemas.countries,
    }),
    guideDocs: defineCollection({
        loader: glob({ base: "./content/guides", pattern: "**/*.mdx" }),
        schema: schemas.guideDocs,
    }),
    guides: defineCollection({
        loader: glob({ base: "./content/guides", pattern: "**/*.yaml" }),
        schema: schemas.guides,
    }),
    help: defineCollection({
        loader: glob({ base: "./content/help", pattern: "**/*.yaml" }),
        schema: schemas.help,
    }),
    legal: defineCollection({
        loader: glob({ base: "./content/legal", pattern: "**/*.mdx" }),
        schema: schemas.legal,
    }),
    posts: defineCollection({
        loader: glob({ base: "./content/posts", pattern: "**/*.mdx" }),
        schema: schemas.posts,
    }),
    snippets: defineCollection({
        loader: glob({ base: "./content/snippets", pattern: "*.yaml" }),
        schema: schemas.snippets,
    }),
};
