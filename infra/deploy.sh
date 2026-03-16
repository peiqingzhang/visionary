#!/bin/bash
set -euo pipefail

# SeeMate deployment script
# Usage: ./deploy.sh

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_ROOT="$(dirname "$SCRIPT_DIR")"
PROJECT_ID="seemate"
REGION="us-central1"
IMAGE="${REGION}-docker.pkg.dev/${PROJECT_ID}/seemate/seemate:latest"

echo "==> Building web app..."
cd "$PROJECT_ROOT"
npm run build

echo "==> Building container image..."
gcloud builds submit \
  --tag "$IMAGE" \
  --project "$PROJECT_ID" \
  "$PROJECT_ROOT"

echo "==> Applying Terraform..."
cd "$SCRIPT_DIR"
terraform apply -auto-approve \
  -var="gemini_api_key=$(grep GEMINI_API_KEY "$PROJECT_ROOT/.env" | cut -d'"' -f2)"

echo ""
echo "==> Deployed! Service URL:"
terraform output -raw service_url
echo ""
