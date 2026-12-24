import { describe, expect, it, vi } from 'vitest'
import type { ColumnKey } from '../../shared/types/bingo'
// @ts-expect-error スクリプトは型定義のない .mjs のため
import { removeAllCards, seedTestCards } from '../../scripts/lib/seedRunner.mjs'
// @ts-expect-error スクリプトは型定義のない .mjs のため
import { buildTestCards } from '../../scripts/lib/testData.mjs'

interface TestCardSpec {
  key: string
  name: string
  numbers: Record<ColumnKey, number[]>
  rolls: { value: number; rolledAt: number }[]
  createdAt: number
  archive: boolean
}

/** 生成の基準時刻（2026/07/25 12:00 ローカル） */
const NOW = new Date(2026, 6, 25, 12, 0, 0).getTime()
/** APIが出目を記録した時刻（＝シーダー実行時刻）の代用値 */
const RECORDED_AT = 9_999_999

const specs = buildTestCards(NOW) as TestCardSpec[]

/** APIを模したスタブ。作成したカードと記録した出目を保持する */
function makeFakeApi(
  existing: { id: string; name: string }[] = [],
  { bingoAchieved = false } = {},
) {
  const cards = new Map<string, { id: string; name: string; archived: boolean }>(
    existing.map((c) => [c.id, { ...c, archived: false }]),
  )
  const rolls = new Map<string, { id: string; value: number; rolledAt: number }[]>()
  const archived: string[] = []
  const deleted: string[] = []
  let seq = 0
  let rollSeq = 0

  return {
    cards,
    rolls,
    archived,
    deleted,
    listCards: vi.fn(async () => [...cards.values()]),
    createCard: vi.fn(async (name: string) => {
      const id = `seeded-${++seq}`
      cards.set(id, { id, name, archived: false })
      rolls.set(id, [])
      return { id, name }
    }),
    recordRoll: vi.fn(async (id: string, value: number) => {
      rolls.get(id)!.push({ id: `roll-${++rollSeq}`, value, rolledAt: RECORDED_AT })
    }),
    archiveCard: vi.fn(async (id: string) => {
      archived.push(id)
      cards.get(id)!.archived = true
    }),
    getCard: vi.fn(async (id: string) => ({
      ...cards.get(id)!,
      rolls: rolls.get(id)!.map((r) => ({ ...r })),
      bingoAchieved,
    })),
    overwriteCard: vi.fn(
      async (_card: {
        id: string
        numbers?: Record<ColumnKey, number[]>
        createdAt: number
        updatedAt: number
        bingoAchievedAt: number | null
        rolls: { id: string; value: number; rolledAt: number }[]
      }) => {},
    ),
    deleteCard: vi.fn(async (id: string) => {
      deleted.push(id)
      cards.delete(id)
    }),
  }
}

/** 日時の書き換えで上書きAPIに渡されたカード（番号の差し替えは numbers を持つので除く） */
const overwritten = (api: ReturnType<typeof makeFakeApi>) =>
  api.overwriteCard.mock.calls.map(([card]) => card).filter((card) => !card.numbers)

describe('removeAllCards', () => {
  it('テストデータ以外も含めてすべてのカードを削除する', async () => {
    const api = makeFakeApi([
      { id: 'a', name: '【テストデータ】進行中さん' },
      { id: 'b', name: '手動で作ったカード' },
    ])

    const removed = await removeAllCards(api)

    expect(removed).toBe(2)
    expect(api.deleted).toEqual(['a', 'b'])
    expect(api.cards.size).toBe(0)
  })

  it('カードが無ければ何も削除しない', async () => {
    const api = makeFakeApi()

    expect(await removeAllCards(api)).toBe(0)
    expect(api.deleteCard).not.toHaveBeenCalled()
  })

  it('削除したカードをログに出力する', async () => {
    const api = makeFakeApi([{ id: 'a', name: '【テストデータ】進行中さん' }])
    const log = vi.fn()

    await removeAllCards(api, log)

    expect(log).toHaveBeenCalledTimes(1)
    expect(log.mock.calls[0]![0]).toContain('【テストデータ】進行中さん')
  })
})

describe('seedTestCards', () => {
  it('投入前に既存のカードをすべて削除する', async () => {
    const api = makeFakeApi([
      { id: 'old', name: '【テストデータ】進行中さん' },
      { id: 'manual', name: '手動で作ったカード' },
    ])

    await seedTestCards({ api, now: NOW })

    expect(api.deleted).toEqual(['old', 'manual'])
  })

  it('定義どおりのカードと出目を作成する', async () => {
    const api = makeFakeApi()

    const created = await seedTestCards({ api, now: NOW })

    expect(created).toBe(specs.length)
    expect(api.createCard.mock.calls.map((call) => call[0])).toEqual(specs.map((s) => s.name))
    expect([...api.rolls.values()].map((rolls) => rolls.map((r) => r.value))).toEqual(
      specs.map((s) => s.rolls.map((r) => r.value)),
    )
  })

  it('出目を記録する前に、番号を定義どおりへ差し替える', async () => {
    const api = makeFakeApi()
    const rolledWhenReplaced: number[] = []
    api.overwriteCard.mockImplementation(async (card) => {
      if (card.numbers) rolledWhenReplaced.push(api.rolls.get(card.id)!.length)
    })

    await seedTestCards({ api, now: NOW })

    const replaced = api.overwriteCard.mock.calls.map(([card]) => card).filter((c) => c.numbers)
    expect(replaced.map((c) => c.numbers)).toEqual(specs.map((s) => s.numbers))
    expect(rolledWhenReplaced).toEqual(specs.map(() => 0))
  })

  it('アーカイブ指定のカードだけをアーカイブする', async () => {
    const api = makeFakeApi()

    await seedTestCards({ api, now: NOW })

    const expected = specs
      .map((spec, i) => ({ spec, id: `seeded-${i + 1}` }))
      .filter(({ spec }) => spec.archive)
      .map(({ id }) => id)
    expect(api.archived).toEqual(expected)
  })

  it('出目の記録日時を定義どおりの日付へ書き換える', async () => {
    const api = makeFakeApi()

    await seedTestCards({ api, now: NOW })

    const updates = overwritten(api)
    expect(updates).toHaveLength(specs.length)
    updates.forEach((update, i) => {
      const spec = specs[i]!
      expect(update.id).toBe(`seeded-${i + 1}`)
      expect(update.createdAt).toBe(spec.createdAt)
      // APIが付けた記録時刻ではなく、定義した日時に置き換わっている
      expect(update.rolls.map((r: { rolledAt: number }) => r.rolledAt)).toEqual(
        spec.rolls.map((r) => r.rolledAt),
      )
      expect(update.rolls.every((r: { rolledAt: number }) => r.rolledAt !== RECORDED_AT)).toBe(true)
      // 出目のidと値はAPIが作ったものを保持する
      expect(update.rolls.map((r: { value: number }) => r.value)).toEqual(
        spec.rolls.map((r) => r.value),
      )
      expect(update.rolls.every((r: { id: string }) => r.id.startsWith('roll-'))).toBe(true)
      // 最終更新日時は最後の出目の日時（出目が無ければ作成日時）
      expect(update.updatedAt).toBe(spec.rolls.at(-1)?.rolledAt ?? spec.createdAt)
    })
  })

  it('ビンゴ未達成のカードは達成日時をnullにする', async () => {
    const api = makeFakeApi()

    await seedTestCards({ api, now: NOW })

    expect(overwritten(api).every((update) => update.bingoAchievedAt === null)).toBe(true)
  })

  it('ビンゴ達成済みのカードは最後の出目の日時を達成日時にする', async () => {
    const api = makeFakeApi([], { bingoAchieved: true })

    await seedTestCards({ api, now: NOW })

    overwritten(api).forEach((update, i) => {
      const spec = specs[i]!
      expect(update.bingoAchievedAt).toBe(spec.rolls.at(-1)?.rolledAt ?? spec.createdAt)
    })
  })

  it('APIから返る出目の件数が定義と違えばエラーにする', async () => {
    const api = makeFakeApi()
    api.getCard = vi.fn(async (id: string) => ({
      id,
      rolls: [{ id: 'roll-x', value: 7, rolledAt: RECORDED_AT }],
      bingoAchieved: false,
    })) as typeof api.getCard

    await expect(seedTestCards({ api, now: NOW })).rejects.toThrow('出目の件数が定義と一致しません')
  })

  it('APIから返る出目の並びが定義と違えばエラーにする', async () => {
    const api = makeFakeApi()
    const original = api.getCard
    // 件数はそのままに、値だけ定義と食い違わせる
    api.getCard = vi.fn(async (id: string) => {
      const card = await original(id)
      return { ...card, rolls: card.rolls.map((r) => ({ ...r, value: r.value + 1 })) }
    }) as typeof api.getCard

    await expect(seedTestCards({ api, now: NOW })).rejects.toThrow('出目の並びが定義と一致しません')
  })

  it('作成したカードをログに出力する', async () => {
    const api = makeFakeApi()
    const log = vi.fn()

    await seedTestCards({ api, log, now: NOW })

    const output = log.mock.calls.map((call) => call[0]).join('\n')
    for (const spec of specs) {
      expect(output).toContain(spec.name)
    }
  })
})
