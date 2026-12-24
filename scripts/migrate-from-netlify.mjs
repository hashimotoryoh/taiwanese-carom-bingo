// Netlify の本番データを Cloudflare の本番環境へ引き継ぐ（移行完了後に削除する）。
// デプロイ直後に GitHub Actions から実行する。移行先にカードが1枚でもあれば何もしない。
// 必要な環境変数: CLOUDFLARE_API_TOKEN / CLOUDFLARE_ACCOUNT_ID /
//                 WRANGLER_OUTPUT_FILE_PATH（`wrangler deploy` が結果を書き出したファイル）

import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { migrateCards } from './lib/migrateCards.mjs'

const SOURCE_URL = 'https://taiwanese-carom-bingo.netlify.app'
const log = (message) => process.stdout.write(`${message}\n`)

const wranglerSecret = (args, input) =>
  execFileSync('npx', ['wrangler', 'secret', ...args], {
    input,
    stdio: ['pipe', 'inherit', 'inherit'],
  })

/** 取り込みAPIを、この処理の間だけ使い捨てのトークンで有効にする */
async function withToken(task) {
  const token = randomBytes(32).toString('hex')
  wranglerSecret(['put', 'ADMIN_TOKEN'], token)
  try {
    await task(token)
  } finally {
    wranglerSecret(['delete', 'ADMIN_TOKEN'], 'y\n')
  }
}

/** デプロイ結果から公開URLを取り出す */
function deployedUrl() {
  const target = readFileSync(process.env.WRANGLER_OUTPUT_FILE_PATH, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line))
    .find((entry) => entry.type === 'deploy')
    ?.targets?.find((url) => url.startsWith('https://'))
  if (!target) throw new Error('デプロイ結果から公開URLを取得できませんでした')
  return target
}

const target = deployedUrl()
log(`移行先: ${target}`)
await migrateCards({ source: SOURCE_URL, target, withToken, log })
