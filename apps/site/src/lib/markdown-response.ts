export const markdownResponse = (body: string) =>
    new Response(body, {
        headers: {
            "access-control-allow-origin": "*",
            "cache-control": "public, max-age=3600",
            "content-type": "text/markdown; charset=utf-8",
        },
    });
