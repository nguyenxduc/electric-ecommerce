#!/usr/bin/env bash
# Deploy a release to the VM: ./deploy.sh <host> [image tag, default: current commit]
# The DevSecOps workflow must have finished on main for that commit, it publishes the images.
set -euo pipefail
cd "$(dirname "$0")/../.."

HOST=${1:?usage: deploy.sh <host> [image tag]}
TAG=${2:-$(git rev-parse --short=7 HEAD)}
KEY=${SSH_KEY:-$HOME/.ssh/ngx_azure}
REPO=nguyenxduc/electric-ecommerce

[[ $TAG =~ ^[0-9a-f]{7}$ ]] || { echo "Image tag must be a 7-character commit hash" >&2; exit 1; }

# Only images the pipeline built on main from exactly this commit may run. The VM pulls them by the
# verified digest, so moving the tag afterwards changes nothing.
verified_digest() {
  gh attestation verify "oci://ghcr.io/$REPO-$1:$TAG" --repo "$REPO" \
    --signer-workflow "$REPO/.github/workflows/devsecops.yml" --source-ref refs/heads/main \
    --source-digest "$(git rev-parse "$TAG^{commit}")" \
    --format json --jq '.[0].verificationResult.statement.subject[0].digest.sha256'
}
API_DIGEST=$(verified_digest api)
WEB_DIGEST=$(verified_digest web)
[[ $API_DIGEST$WEB_DIGEST =~ ^[0-9a-f]{128}$ ]] || { echo "No verified digest for $TAG" >&2; exit 1; }
echo "verified $TAG: api $API_DIGEST, web $WEB_DIGEST"

# From the commit, not the working tree, so the server matches the repo.
# autocrlf off: archiving a subfolder ignores the root .gitattributes and would send CRLF from Windows.
git -c core.autocrlf=false archive HEAD:deploy/azure compose.yml Caddyfile release.sh |
  ssh -i "$KEY" "azureuser@$HOST" 'tar -x -C shop'
git -c core.autocrlf=false archive HEAD:backend/scripts backup-db.sh |
  ssh -i "$KEY" "azureuser@$HOST" 'tar -x -C shop'
ssh -i "$KEY" "azureuser@$HOST" \
  "sed -i 's/^API_DIGEST=.*/API_DIGEST=$API_DIGEST/; s/^WEB_DIGEST=.*/WEB_DIGEST=$WEB_DIGEST/' shop/.env && sh shop/release.sh"

curl -fsS --retry 12 --retry-delay 5 --retry-all-errors -o /dev/null "https://$HOST/api/products?limit=1"
echo "Live: https://$HOST"
