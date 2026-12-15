import { defineConfig } from "@coderabbitai/config";
import type { CodeRabbitContext } from "@coderabbitai/config";

const UNGATED_AUTHORS = new Set(["OWNER", "MEMBER", "COLLABORATOR"]);
const isGated = ({ pr }: CodeRabbitContext) => !UNGATED_AUTHORS.has(pr?.authorAssociation ?? "");

export default defineConfig((ctx) => ({
    reviews: {
        high_level_summary: false,
        review_status: false,
        request_changes_workflow: false,
        allow_author_approval: !isGated(ctx),
        auto_review: {
            enabled: true,
        },
        pre_merge_checks: {
            docstrings: { mode: "off" },
            override_requested_reviewers_only: isGated(ctx),
        },
        path_filters: ["!**/_generated/**", "!apps/native/src/screens/settings/licenses.json"],
        // Entries other than the three doc pointers come from repeated declines (docs/operations/review-themes.md).
        path_instructions: [
            {
                path: "**",
                instructions:
                    "Raise an inline finding only for a problem this diff introduces or makes reachable. Mention a problem that is unchanged from the base branch once in the summary instead.",
            },
            {
                path: "{apps,packages}/**/*.{ts,tsx}",
                instructions: "Hold changed Effect code to the rules in docs/internals/effect-services.md.",
            },
            {
                path: "apps/app/src/{server.ts,routes/**/*.ts}",
                instructions:
                    "Server handlers here are plain async functions. The `apps/site` edge rule in docs/internals/effect-services.md does not apply to apps/app.",
            },
            {
                path: "{apps/site/content/legal/**,packages/backend/confect/legal.ts}",
                instructions:
                    "Policy changes take effect when they deploy (AGENTS.md, Documentation). Do not ask to delay a feature until a notice email is sent, to notify people again, or to gate on acknowledgment.",
            },
            {
                path: "apps/native/src/**/*.tsx",
                instructions:
                    "NumberFlow and entry motion are for money that changes while the user watches: heroes, scrubbed charts, ring centres (outlayr-craft rule 4). Do not request them for captions, secondary lines or values that change on another screen.",
            },
            {
                path: "apps/native/src/**/*.{ts,tsx}",
                instructions:
                    "One local SQLite write fails only when the device database is broken. Do not request recovery UI, rollback or retry for one unless the failure loses data without telling the user.",
            },
            {
                path: "packages/backend/confect/**/*.ts",
                instructions: "Hold changed code to the layout in docs/internals/confect.md.",
            },
            {
                path: "**/*.test.{ts,tsx}",
                instructions:
                    "Hold changed tests to the Testing section of AGENTS.md. Request tests only as those rules allow.",
            },
        ],
    },
    knowledge_base: {
        code_guidelines: {
            filePatterns: [
                { files: "docs/internals/effect-services.md", applyTo: "{apps,packages}/**/*.{ts,tsx}" },
                { files: "docs/internals/confect.md", applyTo: "packages/backend/confect/**/*.ts" },
                { files: "docs/internals/library-traps.md", applyTo: "{apps,packages}/**/*.{ts,tsx}" },
            ],
        },
    },
}));
