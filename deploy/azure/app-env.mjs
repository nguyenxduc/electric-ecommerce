// Prints the third-party settings of a local .env for the server: node app-env.mjs <path to .env>
// An allowlist, so local URLs, proxies, the dev database and dev-only switches stay behind.
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'

const { parse } = createRequire(new URL('../../backend/package.json', import.meta.url))('dotenv')

const ALLOWED =
  /^(GEMINI_(?!BASE_URL)|GOOGLE_API_KEY$|IMAGE_SEARCH_|REVIEW_MODERATION_|CLOUDINARY_|SMTP_|MAIL_FROM$|GHN_|GHTK_|VNP_(?!RETURN_URL)|MOMO_(?!IPN_URL|REDIRECT_URL)|PAYOS_PAYOUT_|SHUFTI_(?!REDIRECT_URL|CALLBACK_URL)|KYC_PROVIDER$)/

for (const [key, value] of Object.entries(parse(readFileSync(process.argv[2])))) {
  if (!ALLOWED.test(key) || !value) continue
  // Single quotes keep "$" and "#" literal in a compose env_file.
  if (/['\n]/.test(value)) throw new Error(`${key}: a quote or line break is not supported`)
  console.log(`${key}='${value}'`)
}
