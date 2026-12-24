import type { RollResult } from '#shared/types/bingo'

export default defineEventHandler(async (event): Promise<RollResult> => {
  const id = getRouterParam(event, 'id')!
  const body = await readBody<{ value?: unknown }>(event)
  const value = body?.value
  if (!isValidRoll(value)) {
    throw createError({
      statusCode: 400,
      message: `出目は ${MIN_ROLL} ~ ${MAX_ROLL} の整数で入力してください。`,
    })
  }
  return unwrapStoreResult(await useCardStore(event).addRoll(id, value))
})
