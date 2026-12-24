export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')!
  const card = await useCardStore(event).getCard(id)
  return unwrapStoreResult(
    card ? { ok: true, value: card } : { ok: false, reason: 'card_not_found' },
  )
})
