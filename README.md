# ESP32 Hardware Programming Studio

AI-native 3D PCB Hardware Programming Studio for **ESP32 DevKit V1** powered by **Gemini 4**, designed to deploy as a single containerized service on **Google Cloud Run**.

See [`docs/TECHNICAL_PLAN.md`](./docs/TECHNICAL_PLAN.md) for the full architecture, hardware pinout rules, 10-component catalog, Chrome Dino 3D simulation design, and 5-minute hackathon demo run-of-show.

## Local Development

```bash
npm install

# Terminal 1: Start Express API server on http://localhost:8080
npm run dev:server

# Terminal 2: Start Vite frontend on http://localhost:5173 (proxies /api -> :8080)
npm run dev
```

Or build and run the single-container production server locally on port `8080`:

```bash
npm run build
npm start
```

## Deploy to Google Cloud Run

```bash
chmod +x scripts/deploy.sh scripts/teardown.sh

# Store your Gemini API key in Secret Manager (once):
# gcloud secrets create gemini-api-key --replication-policy="automatic"
# printf '%s' "$GEMINI_API_KEY" | gcloud secrets versions add gemini-api-key --data-file=-

PROJECT=<your-gcp-project> \
SERVICE_ACCOUNT=<sa-name>@<your-gcp-project>.iam.gserviceaccount.com \
GEMINI_SECRET_NAME=gemini-api-key \
./scripts/deploy.sh
```

> **Note:** Cloud Run provides an automatic `https://*.run.app` TLS endpoint, which satisfies Chrome's Secure Context requirement for flashing physical ESP32 boards over **WebSerial API**.

### Teardown

```bash
PROJECT=<your-gcp-project> ./scripts/teardown.sh
```
