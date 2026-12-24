/**
 * 「カード作成 → 出目記録 → ビンゴ達成による自動アーカイブ → 一覧/詳細取得 → 削除」という
 * 実際のユーザーフローを、APIハンドラーと CardStore（ストレージのみインメモリ）を連結して検証する。
 */
import { beforeEach, describe, expect, it } from 'vitest'
import type { BingoCard, BingoCardSummary } from '../../shared/types/bingo'
import type { HttpError } from '../setup/nitroGlobals'
import type { CardStore } from '../../server/durable/CardStore'
import { makeStore } from '../setup/cardStore'
import { makeEvent } from '../setup/testEvent'
import postCard from '../../server/api/cards/index.post'
import getCards from '../../server/api/cards/index.get'
import getCard from '../../server/api/cards/[id].get'
import deleteCard from '../../server/api/cards/[id].delete'
import postRoll from '../../server/api/cards/[id]/rolls.post'
import deleteRoll from '../../server/api/cards/[id]/rolls/[rollId].delete'
import postArchive from '../../server/api/cards/[id]/archive.post'
import getRecords from '../../server/api/records/index.get'

let store: CardStore
const event = (params?: Record<string, string>, body?: unknown) =>
  makeEvent(params, body, { store })

function draftBody(name: string) {
  return {
    name,
    columns: {
      B: [1, 2, 3, 4, 5],
      I: [25, 26, 27, 28, 29],
      N: [49, 50, 101, 52, 53],
      G: [73, 74, 75, 76, 77],
      O: [97, 98, 99, 100, 103],
    },
  }
}

beforeEach(() => {
  store = makeStore()
})

describe('カード作成〜ビンゴ達成〜削除の結合フロー', () => {
  it('B列を1〜5まで出目記録すると1ラインでビンゴが成立し自動アーカイブされる', async () => {
    const card = (await postCard(event({}, draftBody('結合太郎')))) as BingoCard

    let summaries = (await getCards(event())) as BingoCardSummary[]
    expect(summaries.map((s) => s.id)).toContain(card.id)
    expect(summaries.find((s) => s.id === card.id)!.archived).toBe(false)

    for (const value of [1, 2, 3, 4]) {
      const res = await postRoll(event({ id: card.id }, { value }))
      expect(res.achievedNow).toBe(false)
    }
    const finalRoll = await postRoll(event({ id: card.id }, { value: 5 }))
    expect(finalRoll.achievedNow).toBe(true)
    expect(finalRoll.card.archived).toBe(true)
    expect(finalRoll.card.bingoAchieved).toBe(true)

    const fetched = (await getCard(event({ id: card.id }))) as BingoCard
    expect(fetched.archived).toBe(true)
    expect(fetched.rolls).toHaveLength(5)

    summaries = (await getCards(event())) as BingoCardSummary[]
    expect(summaries.find((s) => s.id === card.id)!.archived).toBe(true)
  })

  it('ビンゴ達成でアーカイブ済みになったカードへの追加出目・記録削除は409で拒否される', async () => {
    const card = (await postCard(event({}, draftBody('拒否花子')))) as BingoCard
    for (const value of [1, 2, 3, 4, 5]) {
      await postRoll(event({ id: card.id }, { value }))
    }

    const rollErr: HttpError = await postRoll(event({ id: card.id }, { value: 25 })).catch((e) => e)
    expect(rollErr.statusCode).toBe(409)

    const fetched = (await getCard(event({ id: card.id }))) as BingoCard
    const rollId = fetched.rolls[0]!.id
    const deleteErr: HttpError = await deleteRoll(event({ id: card.id, rollId })).catch((e) => e)
    expect(deleteErr.statusCode).toBe(409)
  })

  it('手動アーカイブしたカードは出目記録できないが、記録削除・完全削除は独立して機能する', async () => {
    const card = (await postCard(event({}, draftBody('手動次郎')))) as BingoCard
    const afterRoll = await postRoll(event({ id: card.id }, { value: 1 }))
    expect(afterRoll.achievedNow).toBe(false)

    const archived = (await postArchive(event({ id: card.id }))) as BingoCard
    expect(archived.archived).toBe(true)
    expect(archived.bingoAchieved).toBe(false)

    const rollErr: HttpError = await postRoll(event({ id: card.id }, { value: 2 })).catch((e) => e)
    expect(rollErr.statusCode).toBe(409)

    await deleteCard(event({ id: card.id }))
    const notFoundErr: HttpError = await getCard(event({ id: card.id })).catch((e) => e)
    expect(notFoundErr.statusCode).toBe(404)

    const records = (await getRecords(event())) as BingoCard[]
    expect(records.find((c) => c.id === card.id)).toBeUndefined()
  })

  it('存在しないカードIDへの出目記録・アーカイブは404を返す', async () => {
    const missingId = '99999999-9999-9999-9999-999999999999'
    const rollErr: HttpError = await postRoll(event({ id: missingId }, { value: 1 })).catch(
      (e) => e,
    )
    expect(rollErr.statusCode).toBe(404)

    const archiveErr: HttpError = await postArchive(event({ id: missingId })).catch((e) => e)
    expect(archiveErr.statusCode).toBe(404)
  })
})
