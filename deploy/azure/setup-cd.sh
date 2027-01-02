#!/usr/bin/env bash
# Let GitHub Actions deploy: ./setup-cd.sh <host>   (needs `az login` and `gh auth login`)
# Safe to run again: it replaces the SSH key of the pipeline.
#
# The pipeline signs in to Azure with OIDC, so no Azure password is stored. Its identity may only change
# the firewall rule "ssh-deploy", which is closed except while a deploy runs. The SSH key is a secret of
# the environment "production": only main can use it, after the person who ran this script approves.
set -euo pipefail
export MSYS_NO_PATHCONV=1 # Git Bash would rewrite the Azure resource ids, they start with a slash

HOST=${1:?usage: setup-cd.sh <host>}
RG=${RG:-ngx-shop}
KEY=${SSH_KEY:-$HOME/.ssh/ngx_azure}
REPO=nguyenxduc/electric-ecommerce
NAME=ngx-deploy
azq() { az "$@" -o tsv | tr -d '\r'; }

az provider register -n Microsoft.ManagedIdentity --wait
az identity create -g "$RG" -n "$NAME" -o none
az identity federated-credential create -g "$RG" --identity-name "$NAME" -n github-production \
  --issuer https://token.actions.githubusercontent.com --audiences api://AzureADTokenExchange \
  --subject "repo:$REPO:environment:production" -o none

# Lower priority than the rule "ssh" for your own IP, so closing it does not lock you out
az network nsg rule create -g "$RG" --nsg-name shop-nsg -n ssh-deploy --priority 105 --access Deny \
  --protocol Tcp --destination-port-ranges 22 --source-address-prefixes '*' -o none
RULE=$(azq network nsg rule show -g "$RG" --nsg-name shop-nsg -n ssh-deploy --query id)
PRINCIPAL=$(azq identity show -g "$RG" -n "$NAME" --query principalId)
az role assignment create --assignee-object-id "$PRINCIPAL" --assignee-principal-type ServicePrincipal \
  --role "Network Contributor" --scope "$RULE" -o none

gh api -X PUT "repos/$REPO/environments/production" --input - >/dev/null <<JSON
{"reviewers": [{"type": "User", "id": $(gh api user --jq .id)}],
 "deployment_branch_policy": {"protected_branches": false, "custom_branch_policies": true}}
JSON
POLICIES=repos/$REPO/environments/production/deployment-branch-policies
[ "$(gh api "$POLICIES" --jq '[.branch_policies[] | select(.name == "main")] | length')" = 1 ] ||
  gh api -X POST "$POLICIES" -f name=main >/dev/null

secret() { gh secret set "$1" --repo "$REPO" --env production; }
azq identity show -g "$RG" -n "$NAME" --query clientId | secret AZURE_CLIENT_ID
azq account show --query tenantId | secret AZURE_TENANT_ID
azq account show --query id | secret AZURE_SUBSCRIPTION_ID
gh variable set DEPLOY_HOST --repo "$REPO" --env production --body "$HOST"
# The host key this computer already trusts, so the pipeline notices a server that is not ours
ssh-keygen -F "$HOST" | grep -v '^#' | secret DEPLOY_KNOWN_HOSTS

TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
ssh-keygen -q -t ed25519 -N '' -C ngx-deploy -f "$TMP/key"
# restrict: no port forwarding and no terminal, commands only
echo "restrict $(cat "$TMP/key.pub")" | ssh -i "$KEY" "azureuser@$HOST" \
  'cd .ssh && { grep -v " ngx-deploy$" authorized_keys; cat; } > new && chmod 600 new && mv new authorized_keys'
secret DEPLOY_SSH_KEY < "$TMP/key"

echo "Ready. A push to main now ends with a deploy that waits for your approval on GitHub."
