import type { BingoCard } from '#shared/types/bingo'

/** 受け取るのは名前だけ。番号は CardStore がランダムに決めるため、送られてきても使わない */
export default defineEventHandler(async (event): Promise<BingoCard> => {
  const body = await readBody<{ name?: unknown } | null>(event)
  const name = typeof body?.name === 'string' ? body.name.trim() : ''
  return unwrapStoreResult(await useCardStore(event).createCard(name))
})
