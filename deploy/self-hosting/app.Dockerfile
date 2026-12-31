FROM node:24-bookworm-slim AS build

RUN apt-get update \
    && apt-get install --yes --no-install-recommends g++ git make python3 \
    && rm -rf /var/lib/apt/lists/* \
    && npm install --global pnpm@11.20.0

WORKDIR /outlayr
COPY . .
# The root prepare script runs `vp config`, which needs a git repository.
RUN git init --quiet
# Only the hosted image mounts the Hugeicons secret; token-less source builds keep the free icons.
RUN --mount=type=secret,id=hugeicons_token,required=false \
    if [ -s /run/secrets/hugeicons_token ]; then \
        npmrc="$(mktemp)" \
        && trap 'rm -f "$npmrc"' EXIT \
        && printf '//npm.hugeicons.com/:_authToken=' > "$npmrc" \
        && cat /run/secrets/hugeicons_token >> "$npmrc" \
        && printf '\n' >> "$npmrc" \
        && CI=1 NPM_CONFIG_USERCONFIG="$npmrc" pnpm install --frozen-lockfile --trust-lockfile --filter @outlayr/app... --filter @outlayr/web-icons-pro; \
    else \
        CI=1 pnpm install --frozen-lockfile --trust-lockfile --filter @outlayr/app...; \
    fi

ARG VITE_PUBLIC_POSTHOG_PROJECT_TOKEN=
ARG VITE_PUBLIC_POSTHOG_REGION=us
ARG VITE_STRIPE_PUBLISHABLE_KEY=

WORKDIR /outlayr/apps/app
RUN ./node_modules/.bin/varlock codegen && ./node_modules/.bin/vp build

FROM node:24-bookworm-slim

# The commit /health reports. The hosted deploy waits to see its own there.
ARG APP_REVISION=
ENV NODE_ENV=production PORT=3000 APP_REVISION=$APP_REVISION
WORKDIR /app
COPY --from=build /outlayr/apps/app/.output ./.output
USER node
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=5s --start-period=10s --retries=6 \
    CMD ["node", "-e", "fetch('http://127.0.0.1:3000/robots.txt').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", ".output/server/index.mjs"]
