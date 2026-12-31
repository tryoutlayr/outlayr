import { createFileRoute } from "@tanstack/react-router";

const HEADERS = { "cache-control": "no-store", "x-robots-tag": "noindex" };

// The deploy waits for its own commit here (.github/scripts/deploy-web.sh).
const healthy = () =>
    Response.json({ app: "app", revision: process.env.APP_REVISION || null, status: "ok" }, { headers: HEADERS });

export const Route = createFileRoute("/health")({
    server: {
        handlers: {
            GET: healthy,
            HEAD: () => new Response(null, { headers: HEADERS }),
        },
    },
});
