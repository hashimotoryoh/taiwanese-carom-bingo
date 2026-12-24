export default defineEventHandler(async (event) => {
  return await useCardStore(event).listSummaries()
})
