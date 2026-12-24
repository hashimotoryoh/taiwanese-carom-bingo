import { describe, expect, it } from 'vitest'
import type { BingoCard } from '../../../shared/types/bingo'
import getHandlerImport from '../../../server/api/cards/[id].get'
import deleteHandlerImport from '../../../server/api/cards/[id].delete'
import archiveHandlerImport from '../../../server/api/cards/[id]/archive.post'
import { CARD_ID, makeCard, makeStore } from '../../setup/cardStore'
import { makeEvent } from '../../setup/testEvent'
import type { HttpError } from '../../setup/nitroGlobals'

type Handler<T> = (event: ReturnType<typeof makeEvent>) => Promise<T>
const getHandler = getHandlerImport as Handler<BingoCard>
const deleteHandler = deleteHandlerImport as Handler<{ ok: boolean }>
const archiveHandler = archiveHandlerImport as Handler<BingoCard>

const event = (store = makeStore(), id = CARD_ID) => makeEvent({ id }, undefined, { store })

describe('GET /api/cards/:id', () => {
  it('カードが存在すれば返す', async () => {
    expect(await getHandler(event(makeStore([makeCard()])))).toEqual(makeCard())
  })

  it.each([CARD_ID, 'not-a-uuid'])('カードが存在しなければ404を投げる（%s）', async (id) => {
    const err: HttpError = await getHandler(event(makeStore(), id)).catch((e) => e)
    expect(err.statusCode).toBe(404)
  })
})

describe('DELETE /api/cards/:id', () => {
  it('カードを削除して { ok: true } を返す', async () => {
    const store = makeStore([makeCard()])
    expect(await deleteHandler(event(store))).toEqual({ ok: true })
    expect(store.getCard(CARD_ID)).toBeNull()
  })

  it('存在しないIDや不正なIDでも { ok: true } を返す', async () => {
    expect(await deleteHandler(event())).toEqual({ ok: true })
    expect(await deleteHandler(event(makeStore(), 'not-a-uuid'))).toEqual({ ok: true })
  })
})

describe('POST /api/cards/:id/archive', () => {
  it('カードが存在しなければ404を投げる', async () => {
    const err: HttpError = await archiveHandler(event()).catch((e) => e)
    expect(err.statusCode).toBe(404)
  })

  it('未アーカイブのカードをアーカイブして保存する', async () => {
    const store = makeStore([makeCard()])
    const result = await archiveHandler(event(store))
    expect(result.archived).toBe(true)
    expect(result.bingoAchieved).toBe(false)
    expect(store.getCard(CARD_ID)).toEqual(result)
  })

  it('既にアーカイブ済みなら更新せず冪等に返す', async () => {
    const card = makeCard({ archived: true, updatedAt: 5000 })
    expect(await archiveHandler(event(makeStore([card])))).toEqual(card)
  })
})
