export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')!
  await useCardStore(event).deleteCard(id)
  return { ok: true }
})
