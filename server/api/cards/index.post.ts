import type { BingoCard, DraftCard } from '#shared/types/bingo'

/** リクエストボディを安全にドラフト形式へ正規化する */
function parseDraft(body: unknown): DraftCard {
  const raw = (body ?? {}) as { name?: unknown; columns?: unknown }
  const draft = blankDraft()
  draft.name = typeof raw.name === 'string' ? raw.name.trim() : ''
  const rawColumns = (raw.columns ?? {}) as Record<string, unknown>
  COLUMNS.forEach((col) => {
    const arr = rawColumns[col.key]
    if (!Array.isArray(arr)) return
    for (let r = 0; r < GRID_SIZE; r++) {
      if (col.key === 'N' && r === FREE_ROW) continue
      const v = arr[r]
      draft.columns[col.key][r] = typeof v === 'number' && Number.isFinite(v) ? v : null
    }
  })
  return draft
}

export default defineEventHandler(async (event): Promise<BingoCard> => {
  const draft = parseDraft(await readBody(event))
  return unwrapStoreResult(await useCardStore(event).createCard(draft))
})
