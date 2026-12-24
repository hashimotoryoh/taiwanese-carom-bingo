import { describe, expect, it } from 'vitest'
import handlerImport from '../../../server/api/admin/import.post'
import { CARD_ID, makeCard, makeStore } from '../../setup/cardStore'
import { makeEvent } from '../../setup/testEvent'
import type { HttpError } from '../../setup/nitroGlobals'

const handler = handlerImport as (
  event: ReturnType<typeof makeEvent>,
) => Promise<{ imported: number }>

const authorized = { adminToken: 'secret', headers: { authorization: 'Bearer secret' } }

describe('POST /api/admin/import', () => {
  it.each([
    ['トークン未設定の環境', { headers: { authorization: 'Bearer undefined' } }],
    ['トークン不一致', { ...authorized, headers: { authorization: 'Bearer wrong' } }],
    ['ヘッダーなし', { adminToken: 'secret' }],
  ])('%sでは404を返し、取り込まない', async (_, options) => {
    const store = makeStore()
    const err: HttpError = await handler(
      makeEvent({}, { cards: [makeCard()] }, { store, ...options }),
    ).catch((e) => e)
    expect(err.statusCode).toBe(404)
    expect(store.listCards()).toEqual([])
  })

  it('カードをID・日時・履歴ごとそのまま取り込む', async () => {
    const store = makeStore()
    const card = makeCard({ rolls: [{ id: 'r1', value: 1, rolledAt: 100 }], updatedAt: 100 })
    const result = await handler(makeEvent({}, { cards: [card] }, { store, ...authorized }))
    expect(result).toEqual({ imported: 1 })
    expect(store.listCards()).toEqual([card])
  })

  it('既存カードと重複があれば409を返し、1枚も書き込まない', async () => {
    const store = makeStore([makeCard({ name: '既存' })])
    const cards = [makeCard({ id: '22222222-2222-2222-2222-222222222222' }), makeCard()]
    const err: HttpError = await handler(makeEvent({}, { cards }, { store, ...authorized })).catch(
      (e) => e,
    )
    expect(err.statusCode).toBe(409)
    expect(store.listCards().map((c) => c.name)).toEqual(['既存'])
  })

  it('overwrite指定時は既存カードを上書きする', async () => {
    const store = makeStore([makeCard()])
    const cards = [makeCard({ name: '上書き後' })]
    await handler(makeEvent({}, { cards, overwrite: true }, { store, ...authorized }))
    expect(store.getCard(CARD_ID)!.name).toBe('上書き後')
  })

  it.each([
    ['cardsなし', {}],
    ['不正なID', { cards: [makeCard({ id: 'not-a-uuid' })] }],
    ['IDだけのカード', { cards: [{ id: CARD_ID }] }],
    ['null', { cards: [null] }],
    ['列の欠けたカード', { cards: [{ ...makeCard(), numbers: { B: [1, 2, 3, 4, 5] } }] }],
    ['不正な出目', { cards: [makeCard({ rolls: [{ id: 'r1', value: 121, rolledAt: 1 }] })] }],
    ['バッチ内のID重複', { cards: [makeCard(), makeCard({ name: '別名' })] }],
  ])('不正な内容（%s）なら400を返し、1枚も書き込まない', async (_, body) => {
    const store = makeStore()
    const err: HttpError = await handler(makeEvent({}, body, { store, ...authorized })).catch(
      (e) => e,
    )
    expect(err.statusCode).toBe(400)
    expect(store.listCards()).toEqual([])
  })
})
