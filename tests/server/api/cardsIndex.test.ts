import { beforeEach, describe, expect, it } from 'vitest'
import type { CardStore } from '../../../server/durable/CardStore'
import type { BingoCard, BingoCardSummary } from '../../../shared/types/bingo'
import { FREE_VALUE } from '../../../shared/utils/bingo'
import getHandlerImport from '../../../server/api/cards/index.get'
import postHandlerImport from '../../../server/api/cards/index.post'
import { makeCard, makeStore } from '../../setup/cardStore'
import { makeEvent } from '../../setup/testEvent'
import type { HttpError } from '../../setup/nitroGlobals'

const getHandler = getHandlerImport as (
  event: ReturnType<typeof makeEvent>,
) => Promise<BingoCardSummary[]>
const postHandler = postHandlerImport as (event: ReturnType<typeof makeEvent>) => Promise<BingoCard>

function validBody(name = '新規太郎') {
  return {
    name,
    columns: {
      B: [1, 2, 3, 4, 5],
      I: [25, 26, 27, 28, 29],
      N: [49, 50, FREE_VALUE, 52, 53],
      G: [73, 74, 75, 76, 77],
      O: [97, 98, 99, 100, 103],
    },
  }
}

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
  it('正しいドラフトからカードを作成して保存する', async () => {
    const card = await post(validBody())
    expect(card.name).toBe('新規太郎')
    expect(card.numbers.N[2]).toBe(FREE_VALUE)
    expect(card.numbers.B).toEqual([1, 2, 3, 4, 5])
    expect(card.archived).toBe(false)
    expect(card.bingoAchieved).toBe(false)
    expect(card.rolls).toEqual([])
    expect(store.getCard(card.id)).toEqual(card)
  })

  it('名前未入力ならバリデーションエラー(400)を投げ、保存しない', async () => {
    const err: HttpError = await post(validBody('')).catch((e) => e)
    expect(err.statusCode).toBe(400)
    expect((err.data as { errors: string[] }).errors.length).toBeGreaterThan(0)
    expect(store.listCards()).toEqual([])
  })

  it('進行中カードと同名なら400を投げる', async () => {
    store = makeStore([makeCard({ name: '新規太郎', archived: false })])
    const err: HttpError = await post(validBody()).catch((e) => e)
    expect(err.statusCode).toBe(400)
  })

  it('アーカイブ済みカードとの同名は許容する', async () => {
    store = makeStore([makeCard({ name: '新規太郎', archived: true })])
    const card = await post(validBody())
    expect(card.name).toBe('新規太郎')
  })

  describe('parseDraftの防御的な正規化（不正なリクエストボディ）', () => {
    it('bodyがnullでも例外にならず、未入力エラーの400を返す', async () => {
      const err: HttpError = await post(null).catch((e) => e)
      expect(err.statusCode).toBe(400)
      expect(store.listCards()).toEqual([])
    })

    it('nameが文字列でない場合は空文字として扱われ、未入力エラーになる', async () => {
      const err: HttpError = await post({ name: 12345, columns: validBody().columns }).catch(
        (e) => e,
      )
      expect(err.statusCode).toBe(400)
      expect((err.data as { errors: string[] }).errors.some((e) => e.includes('お名前'))).toBe(true)
    })

    it('columnsが未指定・オブジェクトでない場合も例外にならず、全マス未入力エラーになる', async () => {
      const err: HttpError = await post({ name: '花子', columns: 'not-an-object' }).catch((e) => e)
      expect(err.statusCode).toBe(400)
      const errors = (err.data as { errors: string[] }).errors
      expect(errors.some((e) => e.includes('未入力'))).toBe(true)
    })

    it('列の値が配列でない場合はそのマス全体を未入力として扱う', async () => {
      const body = validBody()
      // @ts-expect-error 不正なリクエストボディを意図的に渡す
      body.columns.B = 'not-an-array'
      const err: HttpError = await post(body).catch((e) => e)
      expect(err.statusCode).toBe(400)
      expect((err.data as { errors: string[] }).errors.some((e) => e.includes('B列'))).toBe(true)
    })

    it('マスの値が数値でない・有限でない場合はnullとして扱う（文字列・NaN・Infinity）', async () => {
      const body = validBody()
      // @ts-expect-error 不正なリクエストボディを意図的に渡す
      body.columns.I = [25, 'x', Number.NaN, Number.POSITIVE_INFINITY, 29]
      const err: HttpError = await post(body).catch((e) => e)
      expect(err.statusCode).toBe(400)
      expect((err.data as { errors: string[] }).errors.some((e) => e.includes('I列'))).toBe(true)
    })
  })
})
