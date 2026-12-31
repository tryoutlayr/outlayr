#!/usr/bin/env bash
# Deploys the web app's `latest` image and waits for the site to serve $GITHUB_SHA. Coolify can finish green
# on the build before this one, so its answer proves nothing. Deploys once more, then fails.
set -euo pipefail

CHECKS="${CHECKS:-36}"
PAUSE="${PAUSE:-5}"
served=""
compared=""
relation=""

deploy() {
    curl --fail-with-body --silent --show-error --max-time 60 --request POST \
        --header "Authorization: Bearer $COOLIFY_TOKEN" \
        "https://hephaestus.sh/api/v1/deploy?uuid=$APP&force=false"
    echo
}

# /health is no-store, and a URL never asked before misses any cache that kept it anyway.
read_served() {
    served="$(curl --fail --silent --max-time 10 "https://app.tryoutlayr.com/health?at=$GITHUB_RUN_ID-$(date +%s%N)" \
        | jq --raw-output '.revision // empty' 2> /dev/null)" || served=""
}

# A newer merge may already be live. It holds this commit too, and deploying again would only race it.
is_live() {
    read_served
    if [ "$served" = "$GITHUB_SHA" ]; then return 0; fi
    if [ -z "$served" ]; then return 1; fi
    if [ "$served" != "$compared" ]; then
        relation="$(gh api "repos/$GITHUB_REPOSITORY/compare/$GITHUB_SHA...$served" --jq .status)" || return 1
        compared="$served"
    fi
    [ "$relation" = "ahead" ]
}

# The old container still answers some requests while Coolify swaps it, so one good answer is not enough.
wait_until_live() {
    local streak=0
    for _ in $(seq "$CHECKS"); do
        if is_live; then streak=$((streak + 1)); else streak=0; fi
        if [ "$streak" -ge 3 ]; then
            echo "The site serves $served"
            return 0
        fi
        sleep "$PAUSE"
    done
    return 1
}

deploy
if wait_until_live; then exit 0; fi
echo "::warning::The site serves ${served:-no commit}, not $GITHUB_SHA. Deploying once more."
deploy
if wait_until_live; then exit 0; fi
echo "::error::The site still serves ${served:-no commit}, not $GITHUB_SHA."
exit 1
