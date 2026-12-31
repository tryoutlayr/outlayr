#!/usr/bin/env bash
# Deploys the web app image built from $GITHUB_SHA and waits for the site to serve it. Coolify can finish green on
# the build before this one, so its answer proves nothing. Deploys once more, then fails.
set -euo pipefail

CHECKS="${CHECKS:-36}"
PAUSE="${PAUSE:-5}"
served=""
compared=""
relation=""

# Coolify runs `latest`. It moves here, after the check for a newer build, so a rerun never points it back.
deploy() {
    docker buildx imagetools create --tag "$IMAGE:latest" "$IMAGE:sha-$GITHUB_SHA"
    curl --fail-with-body --silent --show-error --max-time 60 --request POST \
        --header "Authorization: Bearer $COOLIFY_TOKEN" \
        "https://hephaestus.sh/api/v1/deploy?uuid=$APP&force=false"
    echo
}

# /health is no-store and each URL is new, so Cloudflare has nothing kept. An answer it says it kept is not read.
read_served() {
    local answer
    served=""
    answer="$(curl --fail --silent --max-time 10 --write-out '\n%header{cf-cache-status}' \
        "https://app.tryoutlayr.com/health?at=$GITHUB_RUN_ID-$(date +%s%N)")" || return 0
    case "${answer##*$'\n'}" in
        HIT | STALE | UPDATING | REVALIDATED) return 0 ;;
    esac
    served="$(jq --raw-output '.revision // empty' <<< "${answer%$'\n'*}" 2> /dev/null)" || served=""
}

# A newer merge holds this commit too, and its own run proves it.
is_newer() {
    if [ -z "$served" ] || [ "$served" = "$GITHUB_SHA" ]; then return 1; fi
    if [ "$served" != "$compared" ]; then
        relation="$(gh api "repos/$GITHUB_REPOSITORY/compare/$GITHUB_SHA...$served" --jq .status)" || return 1
        compared="$served"
    fi
    [ "$relation" = "ahead" ]
}

stop_if_newer() {
    if is_newer; then
        echo "::notice::The site already serves $served, which is newer than $GITHUB_SHA"
        exit 0
    fi
}

# The old container still answers some requests while Coolify swaps it, so one good answer is not enough.
wait_until_live() {
    local streak=0
    for _ in $(seq "$CHECKS"); do
        read_served
        stop_if_newer
        if [ "$served" = "$GITHUB_SHA" ]; then streak=$((streak + 1)); else streak=0; fi
        if [ "$streak" -ge 3 ]; then
            echo "The site serves $served"
            exit 0
        fi
        sleep "$PAUSE"
    done
}

read_served
stop_if_newer
deploy
wait_until_live
echo "::warning::The site serves ${served:-no commit}, not $GITHUB_SHA. Deploying once more."
deploy
wait_until_live
echo "::error::The site does not steadily serve $GITHUB_SHA. Last answer: ${served:-no commit}."
exit 1
