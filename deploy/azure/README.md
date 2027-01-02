# Deploy to one Azure VM

An Ubuntu VM runs the signed GHCR images with Docker Compose. Caddy serves the site over HTTPS on
`<label>.koreacentral.cloudapp.azure.com`. PostgreSQL runs on the same VM and is not reachable from
outside. Run the scripts in Git Bash, from this folder.

## First time

Needs the Azure CLI, the GitHub CLI (signed in), Node and a filled `backend/.env`.

```bash
az login
./provision.sh ngx-shop-demo     # creates the VM: billing starts here
./deploy.sh ngx-shop-demo.koreacentral.cloudapp.azure.com
```

`provision.sh` opens ports 80 and 443 to everyone and port 22 only to your current IP. It generates the
database password, the JWT secret and the account passwords on the VM (`shop/.env`), and copies the
third-party keys (Gemini, Cloudinary, SMTP, GHN, VNPay, Shufti) from `backend/.env` to `shop/app.env`.

The first deploy seeds the sample data. The accounts are the ones in the main README, but with these
passwords (the admin has its own):

```bash
ssh -i ~/.ssh/ngx_azure azureuser@<host> grep SEED shop/.env
```

## New release

Push to `main`. When every check has passed, the job "Deploy to Azure" of the DevSecOps workflow waits:
open the run on GitHub, press **Review deployments**, tick `production` and approve. The job opens SSH for
its own IP, runs `deploy.sh` and closes SSH again. It refuses a commit that is no longer the newest on `main`.

`deploy.sh` checks the build provenance of the images, backs up the database, migrates and restarts. It
also works from your computer: `./deploy.sh <host>` once the images are published. To go back to an older
version: `./deploy.sh <host> <7-character commit>`. Migrations are not undone.

Once per server, after `provision.sh`: `./setup-cd.sh <host>` (needs `az login` and `gh auth login`). It
creates an Azure identity that can only change the firewall rule `ssh-deploy`, the GitHub environment
`production` with you as the approver, and an SSH key for the pipeline. Run it again to replace that key.
To switch the pipeline off: `az identity delete -g ngx-shop -n ngx-deploy`, and remove the line
`ngx-deploy` from `~/.ssh/authorized_keys` on the VM.

## Operations

| Task | Command |
|---|---|
| Logs | `ssh ... 'cd shop && docker compose logs --tail 100 api'` |
| Change a key | edit `shop/app.env` on the VM, then `docker compose up -d` in `shop/` |
| Your IP changed, SSH times out | run `./provision.sh <label>` again |
| Copy the keys from `backend/.env` again | `REFRESH_KEYS=1 ./provision.sh <label>`. It replaces `shop/app.env`, changes made on the VM included |
| Restore a dump | see `docs/ops-infra.md` section 2; dumps are in `shop/backups/` |
| Stop paying for compute | `az vm deallocate -g ngx-shop -n shop` (disk and IP are still billed) |
| Start again | `az vm start -g ngx-shop -n shop` |
| Delete everything, data included | `az group delete -n ngx-shop` |

## Payments and KYC on the server

- MoMo stays off until `app.env` has `MOMO_PARTNER_CODE`, `MOMO_ACCESS_KEY` and `MOMO_SECRET_KEY`:
  production mode does not fall back to the shared sandbox keys.
- VNPay: register `https://<host>/api/payments/vnpay-ipn` as the IPN URL in the merchant portal.
- An admin can take MoMo or VNPay off the checkout page in Settings ("Offer MoMo at checkout"), for example
  while the gateway is down.
- Real identity checks: `KYC_PROVIDER=documents`. Applicants send photos, an admin compares them in
  Shops, tab "Needs review". It needs the `CLOUDINARY_*` keys.
- Refunds and payouts through payOS: set the `PAYOS_PAYOUT_*` keys and add the IP of the VM to the payout
  channel at my.payos.vn. payOS has no sandbox, so this moves real money. Without the keys admins pay by QR code.
- The mock KYC page is off in production. To show it in a demo, set `KYC_PROVIDER=mock` and
  `KYC_MOCK_ALLOWED=1`.

Backups stay on the VM disk (one a day and one per release, the last 7 are kept). Copy them elsewhere
if the data matters.
