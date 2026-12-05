#!/usr/bin/env bash
set -euo pipefail

PROJECT="${PROJECT:-$(gcloud config get-value project 2>/dev/null || true)}"
REGION="${REGION:-us-central1}"
SERVICE="${SERVICE:-esp32-programming-studio}"

if [[ -z "${PROJECT}" ]]; then
  echo "ERROR: Set PROJECT env var or run 'gcloud config set project <PROJECT_ID>'." >&2
  exit 1
fi

echo "==> Deleting Cloud Run service '${SERVICE}' in ${REGION}..."
gcloud run services delete "${SERVICE}" \
  --project "${PROJECT}" \
  --region "${REGION}" \
  --quiet

echo "✓ Cloud Run service deleted."
