import type { BingoCard } from '#shared/types/bingo'

/**
 * カードをID・日時・履歴ごと一括で取り込む（データ移行とテストデータ投入用）。
 * シークレット ADMIN_TOKEN が設定されている間だけ有効で、本番では通常未設定（＝404）にしておく。
 */
export default defineEventHandler(async (event) => {
  const token = workerEnv(event).ADMIN_TOKEN
  if (!token || getHeader(event, 'authorization') !== `Bearer ${token}`) {
    throw createError({ statusCode: 404, message: 'Not Found' })
  }
  const body = await readBody<{ cards?: BingoCard[]; overwrite?: boolean }>(event)
  if (!Array.isArray(body?.cards)) {
    throw createError({ statusCode: 400, message: 'cards を配列で指定してください。' })
  }
  const imported = unwrapStoreResult(
    await useCardStore(event).importCards(body.cards, body.overwrite === true),
  )
  return { imported }
})
