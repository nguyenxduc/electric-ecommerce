#!/usr/bin/env bash
# Create the VM once: ./provision.sh <dns label>   (needs `az login`; this starts billing)
# Safe to run again: it only refreshes the SSH rule. REFRESH_KEYS=1 also replaces app.env on the VM with
# the keys from backend/.env; settings made on the VM are lost.
set -euo pipefail
cd "$(dirname "$0")"

LABEL=${1:?usage: provision.sh <dns label, e.g. ngx-shop-demo>}
RG=${RG:-ngx-shop}
# Azure for Students allows few regions and sizes; this pair works. Avoid eastasia: no Gemini in Hong Kong.
LOCATION=${LOCATION:-koreacentral}
SIZE=${SIZE:-Standard_B2ls_v2}
KEY=${SSH_KEY:-$HOME/.ssh/ngx_azure}
HOST=$LABEL.$LOCATION.cloudapp.azure.com

[ -f "$KEY" ] || ssh-keygen -q -t ed25519 -N '' -C ngx-azure -f "$KEY"
MY_IP=$(curl -fsS4 https://api.ipify.org)

az group create -n "$RG" -l "$LOCATION" -o none
az network nsg create -g "$RG" -n shop-nsg -l "$LOCATION" -o none
az network nsg rule create -g "$RG" --nsg-name shop-nsg -n ssh --priority 100 \
  --protocol Tcp --destination-port-ranges 22 --source-address-prefixes "$MY_IP" -o none
az network nsg rule create -g "$RG" --nsg-name shop-nsg -n web --priority 110 \
  --protocol Tcp --destination-port-ranges 80 443 --source-address-prefixes Internet -o none

if ! az vm show -g "$RG" -n shop -o none 2>/dev/null; then
  az vm create -g "$RG" -n shop -l "$LOCATION" --size "$SIZE" --image Ubuntu2404 \
    --admin-username azureuser --ssh-key-values "$KEY.pub" --nsg shop-nsg \
    --public-ip-sku Standard --public-ip-address-dns-name "$LABEL" \
    --storage-sku StandardSSD_LRS --os-disk-size-gb 32 --custom-data cloud-init.yml -o none
fi

vm() { ssh -i "$KEY" -o StrictHostKeyChecking=accept-new "azureuser@$HOST" "$@"; }
for _ in $(seq 30); do vm true 2>/dev/null && break; sleep 5; done
vm 'cloud-init status --wait >/dev/null; docker compose version'

# Secrets are generated on the VM and never leave it.
vm "umask 077; mkdir -p shop/backups; [ -f shop/.env ] || cat > shop/.env <<ENV
SITE_HOST=$HOST
API_DIGEST=
WEB_DIGEST=
POSTGRES_PASSWORD=\$(openssl rand -hex 24)
ACCESS_TOKEN_SECRET=\$(openssl rand -hex 48)
SHIPPING_WEBHOOK_SECRET=\$(openssl rand -hex 24)
SEED_ADMIN_PASSWORD=\$(openssl rand -hex 10)
SEED_PASSWORD=\$(openssl rand -hex 6)
ENV"
# Asked on the VM, so a dropped connection stops the script instead of looking like a missing file
HAS_KEYS=$(vm '[ -s shop/app.env ] && echo yes || echo no')
if [ "${REFRESH_KEYS:-0}" = 1 ] || [ "$HAS_KEYS" = no ]; then
  node app-env.mjs ../../backend/.env | vm 'umask 077; cat > shop/app.env'
fi

echo "VM ready. Next: ./deploy.sh $HOST"
