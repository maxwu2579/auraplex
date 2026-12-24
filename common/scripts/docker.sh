#!/bin/bash
# Supports minified mode for resource-constrained dev machines:
#   rush docker --minified   or   rush docker:min

MINIFIED=false
for arg in "$@"; do
  if [ "$arg" = "--minified" ]; then
    MINIFIED=true
    break
  fi
done

# The base images of this version are not published: build them once when they are missing.
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
BASE_VERSION="$(grep -rhoE '^FROM hardcoreeng/base-slim:[^ ]+' "$ROOT/pods" --include=Dockerfile | head -1 | sed 's/.*://' | tr -d '\r')"
if [ -n "$BASE_VERSION" ] && ! docker image inspect "hardcoreeng/base-slim:$BASE_VERSION" > /dev/null 2>&1 &&
  ! docker manifest inspect "hardcoreeng/base-slim:$BASE_VERSION" > /dev/null 2>&1; then
  echo "Building base images $BASE_VERSION..."
  (cd "$ROOT/dev/base-image" && VERSION="$BASE_VERSION" bash build.sh) || exit 1
fi

if [ "$MINIFIED" = true ]; then
  echo "Building minified docker images (excluding optional services)..."
  rush docker:build -p 20 \
    --to @hcengineering/pod-server \
    --to @hcengineering/pod-front \
    --to @hcengineering/prod \
    --to @hcengineering/pod-account \
    --to @hcengineering/pod-workspace \
    --to @hcengineering/pod-collaborator \
    --to @hcengineering/tool \
    --to @hcengineering/pod-analytics-collector \
    --to @hcengineering/rekoni-service \
    --to @hcengineering/pod-datalake \
    --to @hcengineering/pod-export \
    --to @hcengineering/pod-media \
    --to @hcengineering/pod-external
else
  rush docker:build -p 20 \
    --to @hcengineering/pod-server \
    --to @hcengineering/pod-front \
    --to @hcengineering/prod \
    --to @hcengineering/pod-account \
    --to @hcengineering/pod-workspace \
    --to @hcengineering/pod-collaborator \
    --to @hcengineering/tool \
    --to @hcengineering/pod-print \
    --to @hcengineering/pod-sign \
    --to @hcengineering/pod-analytics-collector \
    --to @hcengineering/rekoni-service \
    --to @hcengineering/pod-ai-bot \
    --to @hcengineering/import-tool \
    --to @hcengineering/pod-stats \
    --to @hcengineering/pod-fulltext \
    --to @hcengineering/pod-love \
    --to @hcengineering/pod-mail \
    --to @hcengineering/pod-datalake \
    --to @hcengineering/pod-mail-worker \
    --to @hcengineering/pod-export \
    --to @hcengineering/pod-media \
    --to @hcengineering/pod-preview \
    --to @hcengineering/pod-link-preview \
    --to @hcengineering/pod-external \
    --to @hcengineering/pod-backup \
    --to @hcengineering/backup-api-pod \
    --to @hcengineering/pod-billing \
    --to @hcengineering/pod-process \
    --to @hcengineering/pod-rating \
    --to @hcengineering/pod-payment \
    --to @hcengineering/pod-worker \
    --to @hcengineering/pod-events-processor
fi
