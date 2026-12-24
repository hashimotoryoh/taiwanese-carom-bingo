import { beforeEach, describe, expect, it } from 'vitest'
import type { CardStore } from '../../../server/durable/CardStore'
import type { BingoCard, BingoCardSummary } from '../../../shared/types/bingo'
import { FREE_ROW, FREE_VALUE } from '../../../shared/utils/bingo'
import getHandlerImport from '../../../server/api/cards/index.get'
import postHandlerImport from '../../../server/api/cards/index.post'
import { makeCard, makeStore } from '../../setup/cardStore'
import { makeEvent } from '../../setup/testEvent'
import type { HttpError } from '../../setup/nitroGlobals'

const getHandler = getHandlerImport as (
  event: ReturnType<typeof makeEvent>,
) => Promise<BingoCardSummary[]>
const postHandler = postHandlerImport as (event: ReturnType<typeof makeEvent>) => Promise<BingoCard>

let store: CardStore
const post = (body: unknown) => postHandler(makeEvent({}, body, { store }))

beforeEach(() => {
  store = makeStore()
})

describe('GET /api/cards', () => {
  it('カードのサマリーを作成日時の新しい順に返す', async () => {
    const newerId = '22222222-2222-2222-2222-222222222222'
    store = makeStore([
      makeCard({ rolls: [{ id: 'r1', value: 1, rolledAt: 100 }] }),
      makeCard({ id: newerId, createdAt: 2000 }),
    ])
    const result = await getHandler(makeEvent({}, undefined, { store }))
    expect(result.map((c) => c.id)).toEqual([newerId, makeCard().id])
    expect(result[1]).toMatchObject({ rollCount: 1, punchedCount: 1 })
    expect(result[1]).not.toHaveProperty('rolls')
  })
})

describe('POST /api/cards', () => {
  it('名前だけでカードを作成し、ランダムな番号を割り当てて保存する', async () => {
    const card = await post({ name: ' 新規太郎 ' })
    expect(card.name).toBe('新規太郎')
    expect(card.numbers.N[FREE_ROW]).toBe(FREE_VALUE)
    expect(new Set(Object.values(card.numbers).flat()).size).toBe(25)
    expect(card.archived).toBe(false)
    expect(card.bingoAchieved).toBe(false)
    expect(card.rolls).toEqual([])
    expect(store.getCard(card.id)).toEqual(card)
  })

  it('番号を送っても無視し、利用者が選んだ配置にはしない', async () => {
    const columns = makeCard().numbers
    const card = await post({ name: '新規太郎', columns, numbers: columns })
    expect(card.numbers).not.toEqual(columns)
  })

  it('進行中カードと同名なら400を投げる', async () => {
    store = makeStore([makeCard({ name: '新規太郎', archived: false })])
    const err: HttpError = await post({ name: '新規太郎' }).catch((e) => e)
    expect(err.statusCode).toBe(400)
  })

  it('アーカイブ済みカードとの同名は許容する', async () => {
    store = makeStore([makeCard({ name: '新規太郎', archived: true })])
    const card = await post({ name: '新規太郎' })
    expect(card.name).toBe('新規太郎')
  })

  it.each([
    ['bodyがnull', null],
    ['nameが未指定', {}],
    ['nameが文字列でない', { name: 12345 }],
    ['nameが空白のみ', { name: '  ' }],
  ])('%sなら名前未入力の400を投げ、保存しない', async (_label, body) => {
    const err: HttpError = await post(body).catch((e) => e)
    expect(err.statusCode).toBe(400)
    expect((err.data as { errors: string[] }).errors).toEqual([
      'あなたのお名前を入力してください。',
    ])
    expect(store.listCards()).toEqual([])
  })
})
