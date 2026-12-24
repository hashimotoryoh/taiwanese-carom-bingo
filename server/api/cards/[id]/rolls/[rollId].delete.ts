import type { BingoCard } from '#shared/types/bingo'

export default defineEventHandler(async (event): Promise<BingoCard> => {
  const id = getRouterParam(event, 'id')!
  const rollId = getRouterParam(event, 'rollId')!
  return unwrapStoreResult(await useCardStore(event).deleteRoll(id, rollId))
})
