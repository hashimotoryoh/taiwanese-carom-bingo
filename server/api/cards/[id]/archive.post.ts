export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')!
  return unwrapStoreResult(await useCardStore(event).archiveCard(id))
})
