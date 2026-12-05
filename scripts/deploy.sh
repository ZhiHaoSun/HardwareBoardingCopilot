#!/usr/bin/env bash
set -euo pipefail

# Reproducible single-container deploy to Google Cloud Run.
# Usage:
#   PROJECT=my-gcp-project SERVICE_ACCOUNT=sa@my-gcp-project.iam.gserviceaccount.com ./scripts/deploy.sh
# Optional:
#   REGION=us-central1 REPO=esp32-studio-images SERVICE=esp32-programming-studio
#   GEMINI_SECRET_NAME=gemini-api-key GEMINI_MODEL=gemini-2.5-flash

PROJECT="${PROJECT:-$(gcloud config get-value project 2>/dev/null || true)}"
REGION="${REGION:-us-central1}"
REPO="${REPO:-esp32-studio-images}"
SERVICE="${SERVICE:-esp32-programming-studio}"
GEMINI_MODEL="${GEMINI_MODEL:-gemini-2.5-flash}"
GEMINI_SECRET_NAME="${GEMINI_SECRET_NAME:-}"

if [[ -z "${PROJECT}" ]]; then
  echo "ERROR: Set PROJECT env var or run 'gcloud config set project <PROJECT_ID>'." >&2
  exit 1
fi

if [[ -z "${SERVICE_ACCOUNT:-}" && "${ALLOW_DEFAULT_SA:-0}" != "1" ]]; then
  echo "ERROR: Set SERVICE_ACCOUNT=<sa-name>@${PROJECT}.iam.gserviceaccount.com for least-privilege deploy" >&2
  echo "       (or explicitly set ALLOW_DEFAULT_SA=1 for a throwaway demo)." >&2
  exit 2
fi

GIT_SHA="$(git rev-parse --short HEAD 2>/dev/null || date +%Y%m%d%H%M%S)"
IMAGE="${REGION}-docker.pkg.dev/${PROJECT}/${REPO}/${SERVICE}:${GIT_SHA}"

echo "==> Ensuring Artifact Registry repo '${REPO}' exists in ${REGION}..."
gcloud artifacts repositories create "${REPO}" \
  --project "${PROJECT}" \
  --repository-format=docker \
  --location="${REGION}" \
  --description="ESP32 Programming Studio container images" 2>/dev/null || true

echo "==> Building and pushing image ${IMAGE} via Cloud Build..."
gcloud builds submit --project "${PROJECT}" --tag "${IMAGE}" .

DEPLOY_ARGS=(
  run deploy "${SERVICE}"
  --project "${PROJECT}"
  --image "${IMAGE}"
  --region "${REGION}"
  --allow-unauthenticated
  --port 8080
  --memory 512Mi
  --cpu 1
  --min-instances 0
  --max-instances 5
  --set-env-vars "NODE_ENV=production,GEMINI_MODEL=${GEMINI_MODEL}"
  --quiet
)

if [[ -n "${SERVICE_ACCOUNT:-}" ]]; then
  DEPLOY_ARGS+=(--service-account "${SERVICE_ACCOUNT}")
fi

if [[ -n "${GEMINI_SECRET_NAME}" ]]; then
  DEPLOY_ARGS+=(--set-secrets "GEMINI_API_KEY=${GEMINI_SECRET_NAME}:latest")
fi

echo "==> Deploying to Cloud Run..."
gcloud "${DEPLOY_ARGS[@]}"

URL="$(gcloud run services describe "${SERVICE}" --project "${PROJECT}" --region "${REGION}" --format='value(status.url)')"
echo ""
echo "✓ Deployed: ${URL}"
echo "==> Running /api/health smoke test..."
curl -fsS "${URL}/api/health" && echo ""
