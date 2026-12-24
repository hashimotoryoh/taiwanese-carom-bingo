import { afterEach, describe, expect, it, vi } from 'vitest'
import type { BingoCard, RollResult } from '../../../shared/types/bingo'
import postRollHandlerImport from '../../../server/api/cards/[id]/rolls.post'
import deleteRollHandlerImport from '../../../server/api/cards/[id]/rolls/[rollId].delete'
import { CARD_ID, makeCard, makeStore } from '../../setup/cardStore'
import { makeEvent } from '../../setup/testEvent'
import type { HttpError } from '../../setup/nitroGlobals'

const postRollHandler = postRollHandlerImport as (
  event: ReturnType<typeof makeEvent>,
) => Promise<RollResult>
const deleteRollHandler = deleteRollHandlerImport as (
  event: ReturnType<typeof makeEvent>,
) => Promise<BingoCard>

const MISSING_ID = '99999999-9999-9999-9999-999999999999'

afterEach(() => {
  vi.useRealTimers()
})

describe('POST /api/cards/:id/rolls', () => {
  it('出目が範囲外なら400を投げ、記録しない', async () => {
    const store = makeStore([makeCard()])
    const err: HttpError = await postRollHandler(
      makeEvent({ id: CARD_ID }, { value: 999 }, { store }),
    ).catch((e) => e)
    expect(err.statusCode).toBe(400)
    expect(store.getCard(CARD_ID)!.rolls).toEqual([])
  })

  it('カードが存在しなければ404を投げる', async () => {
    const store = makeStore()
    const err: HttpError = await postRollHandler(
      makeEvent({ id: MISSING_ID }, { value: 1 }, { store }),
    ).catch((e) => e)
    expect(err.statusCode).toBe(404)
  })

  it('アーカイブ済みカードには409を投げる', async () => {
    const store = makeStore([makeCard({ archived: true })])
    const err: HttpError = await postRollHandler(
      makeEvent({ id: CARD_ID }, { value: 1 }, { store }),
    ).catch((e) => e)
    expect(err.statusCode).toBe(409)
  })

  it('カード上の値なら該当マスをパンチし、履歴に記録する', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(9999)
    const card = makeCard()
    const store = makeStore([card])

    const result = await postRollHandler(makeEvent({ id: CARD_ID }, { value: 1 }, { store }))

    expect(result.punchedCell).toEqual({ col: 'B', row: 0 })
    expect(result.achievedNow).toBe(false)
    expect(result.card.rolls).toHaveLength(1)
    expect(result.card.rolls[0]).toMatchObject({ value: 1, rolledAt: 9999 })
    expect(result.card.updatedAt).toBe(9999)
    expect(store.getCard(CARD_ID)).toEqual(result.card)
  })

  it('カード上にない値でも履歴には記録し、punchedCellはnull', async () => {
    const card = makeCard()
    const store = makeStore([card])

    const result = await postRollHandler(makeEvent({ id: CARD_ID }, { value: 120 }, { store }))

    expect(result.punchedCell).toBeNull()
    expect(result.card.rolls).toHaveLength(1)
  })

  it('同じ値を2回記録すると2回目はpunchedCellがnullになる', async () => {
    const card = makeCard({ rolls: [{ id: 'r0', value: 1, rolledAt: 500 }] })
    const store = makeStore([card])

    const result = await postRollHandler(makeEvent({ id: CARD_ID }, { value: 1 }, { store }))

    expect(result.punchedCell).toBeNull()
    expect(result.card.rolls).toHaveLength(2)
  })

  it('ラインが完成すると自動的にビンゴ達成・アーカイブされる', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(12345)
    // 行1(B1,I1,N1,G1,O1)のうちO1(値98)以外は既に記録済み
    const card = makeCard({
      rolls: [
        { id: 'r1', value: 2, rolledAt: 1 },
        { id: 'r2', value: 26, rolledAt: 2 },
        { id: 'r3', value: 50, rolledAt: 3 },
        { id: 'r4', value: 74, rolledAt: 4 },
      ],
    })
    const store = makeStore([card])

    const result = await postRollHandler(makeEvent({ id: CARD_ID }, { value: 98 }, { store }))

    expect(result.achievedNow).toBe(true)
    expect(result.punchedCell).toEqual({ col: 'O', row: 1 })
    expect(result.card.archived).toBe(true)
    expect(result.card.bingoAchieved).toBe(true)
    expect(result.card.bingoAchievedAt).toBe(12345)
    expect(store.getCard(CARD_ID)).toEqual(result.card)
  })
})

describe('DELETE /api/cards/:id/rolls/:rollId', () => {
  it('カードが存在しなければ404を投げる', async () => {
    const store = makeStore()
    const err: HttpError = await deleteRollHandler(
      makeEvent({ id: MISSING_ID, rollId: 'r1' }, undefined, { store }),
    ).catch((e) => e)
    expect(err.statusCode).toBe(404)
  })

  it('アーカイブ済みカードには409を投げる', async () => {
    const store = makeStore([makeCard({ archived: true })])
    const err: HttpError = await deleteRollHandler(
      makeEvent({ id: CARD_ID, rollId: 'r1' }, undefined, { store }),
    ).catch((e) => e)
    expect(err.statusCode).toBe(409)
  })

  it('存在しない記録IDには404を投げる', async () => {
    const store = makeStore([makeCard({ rolls: [] })])
    const err: HttpError = await deleteRollHandler(
      makeEvent({ id: CARD_ID, rollId: 'missing' }, undefined, { store }),
    ).catch((e) => e)
    expect(err.statusCode).toBe(404)
  })

  it('該当する記録のみを削除する', async () => {
    const card = makeCard({
      rolls: [
        { id: 'r1', value: 1, rolledAt: 100 },
        { id: 'r2', value: 2, rolledAt: 200 },
      ],
    })
    const store = makeStore([card])

    const result = await deleteRollHandler(
      makeEvent({ id: CARD_ID, rollId: 'r1' }, undefined, { store }),
    )

    expect(result.rolls).toEqual([{ id: 'r2', value: 2, rolledAt: 200 }])
    expect(store.getCard(CARD_ID)).toEqual(result)
  })
})
