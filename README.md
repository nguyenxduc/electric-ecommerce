# NGX E-Commerce: multi-shop marketplace with a signed, scanned delivery pipeline

[![DevSecOps](https://github.com/nguyenxduc/electric-ecommerce/actions/workflows/devsecops.yml/badge.svg?branch=main)](https://github.com/nguyenxduc/electric-ecommerce/actions/workflows/devsecops.yml)
[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/nguyenxduc/electric-ecommerce/badge)](https://scorecard.dev/viewer/?uri=github.com/nguyenxduc/electric-ecommerce)

A Shopee-style marketplace (many independent sellers, one checkout across shops, platform admin) with AI
features, shipped through a DevSecOps pipeline: an image is only signed after it has passed secret,
SAST, dependency, config, test, DAST and image scans; promotion verifies the signature and SLSA
provenance, and the cluster refuses any image without that signature.

This repo is the **application and its CI/CD pipeline**. The Kubernetes platform that deploys it
(GitOps with ArgoCD, Kyverno admission policies, observability, and a guarded multi-agent operations
harness) lives in **[ngx-platform](https://github.com/nguyenxduc/ngx-platform)**, together with
[case studies](https://github.com/nguyenxduc/ngx-platform/tree/main/docs/case-studies) of real incidents
from running it.

**Stack:** React 19, Vite, TypeScript, TanStack Query · Node.js/Express · Prisma, PostgreSQL + pgvector ·
Socket.IO · LangChain/Gemini · Docker · GitHub Actions · Trivy, Semgrep, gitleaks, OWASP ZAP, cosign.

## Supply chain at a glance

```mermaid
flowchart LR
  push([push to main]) --> secrets[gitleaks<br/>full git history]
  push --> sast[Semgrep SAST]
  push --> sca[Trivy fs<br/>dependencies]
  push --> config[hadolint · Trivy config<br/>zizmor workflow audit]
  push --> test[API tests ·<br/>lint · type-check · build]
  push --> dast[OWASP ZAP<br/>on prod images]
  secrets & sast & sca & config & test & dast --> build[build image]
  build --> iscan[Trivy image scan] --> sbom[CycloneDX SBOM] --> ghcr[(GHCR<br/>by digest)]
  ghcr --> sign[cosign keyless sign<br/>+ SBOM attestation] --> prov[SLSA provenance]
  prov -.-> promote{{"ngx-platform promote.yml<br/>verify signer + provenance"}}
  promote --> pr[PR pins image digest] --> argocd[ArgoCD sync] --> kyverno{{"Kyverno verifyImages<br/>signature at admission"}}
```

| Stage | Tool | Blocks the release on | Evidence |
|---|---|---|---|
| Secrets | gitleaks over the **full git history** | any finding | redacted job log |
| SAST | Semgrep `p/default` | `ERROR` findings | SARIF in the Security tab |
| Dependencies | Trivy `fs` | CRITICAL with a fix available (HIGH reported) | SARIF in the Security tab |
| Config | hadolint, Trivy `config`, zizmor | Dockerfile lint rules, IaC HIGH+, workflow issues medium+ | job log |
| Tests | 61 `node:test` API suites, ESLint, `tsc`, Vite build | any failure | job log |
| DAST | OWASP ZAP baseline + AJAX spider against the **production images** behind an ingress-like proxy ([dast/](dast/)) | any High-risk alert | HTML/JSON report artifact, job summary table |
| Image | Trivy `image` | CRITICAL with a fix available | SARIF in the Security tab |
| SBOM | Trivy, CycloneDX | (not a gate) | artifact + cosign attestation on the image |
| Signature | cosign keyless (GitHub OIDC, Sigstore) | (not a gate) | signature in GHCR |
| Provenance | `actions/attest-build-provenance` (SLSA v1) | (not a gate) | GitHub attestation |
| Promotion | [`promote.yml`](https://github.com/nguyenxduc/ngx-platform/blob/main/.github/workflows/promote.yml) in ngx-platform: `cosign verify` + `gh attestation verify` | signer must be exactly `devsecops.yml@refs/heads/main`; run must be green | auto-opened PR pinning the digest |
| Admission | Kyverno [`verify-shop-images`](https://github.com/nguyenxduc/ngx-platform/blob/main/policies/verify-shop-images.yaml) (signature), `restrict-registries`, `pod-hygiene` | unsigned image, wrong signer, registry outside the allow-list, missing tag or resources | Kyverno policy reports |

Supporting controls: GitHub Actions and tool images pinned by SHA / `tag@digest`, `persist-credentials: false`
on every checkout, least-privilege `permissions:` per job, Dependabot for npm, Docker and Actions,
weekly [OpenSSF Scorecard](.github/workflows/scorecard.yml). Images run as non-root (`node`, nginx as UID 101).

**Why a signature means every gate passed:** the image job `needs` all gates, DAST included, and only it
holds the OIDC token used for signing. The cluster's admission policy only checks the signature, but
because nothing is signed before the gates pass, a High-risk DAST finding keeps that build out of the
cluster even if someone promotes it by hand. Each run crawls about 150 URLs (the AJAX spider varies);
current result: 0 High, 61 rules passing, 7 Medium/Low warnings (mostly missing hardening headers),
listed in the job summary.

![A DevSecOps run on main: seven gates in parallel, the image build and signing matrix starts only after all of them pass](docs/images/devsecops-run.png)

## The application

- **Multi-shop marketplace:** `Shop` lifecycle (pending → active → suspended/rejected); one checkout
  (`OrderGroup`) splits into one `Order` per shop with its own status machine; per-shop shipping fees and
  vouchers; returns; buyer↔seller and buyer↔support chat over Socket.IO.
- **Payments:** COD, VNPay, MoMo. One `Payment` per checkout; HMAC-verified IPN callbacks update all child
  orders; child order totals always sum exactly to the checkout total.
- **AI:** RAG chatbot on pgvector, image search with Gemini Vision, AI product comparison, collaborative
  filtering recommendations. Measured, not claimed: [ai-evaluation.md](backend/docs/ai-evaluation.md).
- **Fraud and compliance:** phone OTP, checkout risk scoring, voucher-abuse and fake-review detection,
  shipper fraud detection (z-test on delivery areas), VAT invoices and withholding tax.
- **Application security:** `helmet`, three-tier rate limiting (general / auth / Gemini endpoints), JWT secret
  required at startup (fail fast), parameterized raw SQL, three-layer authorization
  (`protectRoute` → role → `requireShopOwnership`), central error handler that never leaks internals,
  prompt-injection guard on AI endpoints. On the cluster the API connects to PostgreSQL as a DML-only role.

Design docs: [architecture.md](backend/docs/architecture.md) (sequence diagrams, state machines),
[erd.md](backend/docs/erd.md) (47 tables, generated from `schema.prisma`), [load-test.md](backend/docs/load-test.md),
[rag-evaluation.md](backend/docs/rag-evaluation.md), [page-load.md](docs/page-load.md).

## Tests

61 end-to-end API suites with the built-in `node:test` runner (`backend/tests/`), including authorization
matrices, concurrent voucher/stock races, payment callback tampering (`09-payment-security`),
API contract checks (bad IDs return 400, errors leak nothing), and prompt-injection guards.
Playwright covers the UI (`frontend/e2e/`).

```bash
cd backend && npm test        # needs the API running (npm run dev); reseeds the database
cd frontend && npm run e2e    # needs backend + database
```

## Limitations

- DAST is a passive, unauthenticated ZAP baseline: it does not log in or fuzz inputs. Authorization and
  injection cases are covered by the API test suites instead.
- Only High-risk DAST alerts block; Medium/Low findings (mostly missing hardening headers) are reported.
- `main` has no branch protection (solo project, direct pushes). Every push to `main` is still fully
  gated before it is signed, and the cluster only admits images signed by this repo's `main` workflow,
  but a malicious push to `main` would be built and signed.

## Run locally

```bash
docker compose up -d db                     # PostgreSQL + pgvector on host port 55432
cd backend && npx prisma migrate deploy && npm run seed:full && cd ..
npm run dev                                 # frontend http://localhost:5173, API http://localhost:3000/api
```

Or the whole stack in containers: `docker compose up`. To run the DAST stage locally:

```bash
export DAST_JWT_SECRET="$(openssl rand -hex 32)"   # production mode refuses secrets under 32 chars
docker compose -f dast/compose.yml build
docker compose -f dast/compose.yml up -d --wait db
docker compose -f dast/compose.yml run --rm migrate
docker compose -f dast/compose.yml up -d --wait api web edge
docker run --rm --network dast_default -v "$PWD/zap:/zap/wrk:rw" ghcr.io/zaproxy/zaproxy:2.17.1 \
  zap-baseline.py -t http://edge:8080 -j -I -r zap.html
```

### Demo accounts

All passwords are `password123`. Set `SEED_PASSWORD` and `SEED_ADMIN_PASSWORD` before seeding a database that
other people can reach.

| Role | Email | Notes |
|---|---|---|
| Platform admin | `admin@example.com` | `/admin` |
| Seller | `seller1@example.com` | shop **Tech World** (phones, laptops, tablets) |
| Seller | `seller2@example.com` | shop **Gadget Hub**, own shipping fee $4.99, free over $150 |
| Buyer | `john@example.com`, `jane@example.com` | jane has a delivered order (review / return) |
| Buyer | `alice@example.com` | 620 loyalty points, Silver tier (redeem demo) |
| Buyer | `charlie@example.com` | verified email, no shop yet (seller application demo) |
| Pending seller | `seller3@example.com` | shop application under review |
| Sellers | `seller4@example.com` … `seller11@example.com` | Apple Corner, Android Zone, Smart Budget, Laptop Pro, Gaming Den, Sound Lab, Wearable Zone, Photo Pro |

The seed has 11 shops and about 300 products with real specs, colours, storage variants and image galleries. The catalog comes from `backend/seed/data/catalog.json` (images are hotlinked from the CellphoneS CDN). To rebuild it, run `node scripts/build-seed-catalog.mjs` in `backend/`.

Vouchers: `TECHWORLD10`, `GADGET5`, `APPLECORNER5`, `ANDROID8`, `BUDGET10`, `LAPTOP7`, `GAMER10`, `SOUND12`, `WEAR10`, `PHOTO6` (shop), `WELCOME10`, `FLAT50` (platform).

## More docs

- [deploy/azure/README.md](deploy/azure/README.md): run the signed images on one Azure VM with HTTPS.
- [docs/ops-infra.md](docs/ops-infra.md): background worker, database backups, production checklist.
- [docs/demo-recording.md](docs/demo-recording.md): demo script and pre-demo checks (Vietnamese).
- [ngx-platform](https://github.com/nguyenxduc/ngx-platform): how this app is deployed, enforced and operated.
