// 開発環境（`npm run dev:worker`）へテストデータを投入する。
// 実行: npm run db:seed
// 投入前に開発環境のカードをすべて削除するため、常にクリーンな状態になる。
// 接続先は環境変数 BINGO_BASE_URL で変更できる（既定: http://localhost:8888）。

import { assertLocalBaseUrl, createLoggingBingoApi, resolveBaseUrl } from './lib/bingoApi.mjs'
import { seedTestCards } from './lib/seedRunner.mjs'

const log = (message) => process.stdout.write(`${message}\n`)

async function main() {
  const baseUrl = resolveBaseUrl()
  assertLocalBaseUrl(baseUrl)

  log(`テストデータを投入します（接続先: ${baseUrl}）`)
  const created = await seedTestCards({ api: createLoggingBingoApi(baseUrl, log), log })
  log(`完了: ${created} 件のテストデータを投入しました`)
}

main().catch((error) => {
  process.exitCode = 1
  process.stderr.write(`テストデータの投入に失敗しました: ${error.message}\n`)
})
