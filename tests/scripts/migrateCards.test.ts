import { afterEach, describe, expect, it, vi } from 'vitest'
import type { BingoCard } from '../../shared/types/bingo'
// @ts-expect-error スクリプトは型定義のない .mjs のため
import { importCards, migrateCards, sameCards } from '../../scripts/lib/migrateCards.mjs'
import { makeCard } from '../setup/cardStore'

const SOURCE = 'https://old.example'
const TARGET = 'https://new.example'
const cards = [
  makeCard({ rolls: [{ id: 'r1', value: 1, rolledAt: 100 }] }),
  makeCard({ id: '22222222-2222-2222-2222-222222222222' }),
]

afterEach(() => vi.unstubAllGlobals())

/** 移行元・移行先のAPIを模す。transform で取り込み時のデータ破損を再現できる */
function stubServers(target: BingoCard[], transform = (c: BingoCard[]) => c) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === 'POST') {
      target.push(...transform(JSON.parse(init.body as string).cards))
      return Response.json({ imported: target.length })
    }
    return Response.json(url.startsWith(SOURCE) ? cards : [...target].reverse())
  })
  vi.stubGlobal('fetch', fetchMock)
  return vi.fn((task: (token: string) => Promise<void>) => task('token'))
}

describe('migrateCards', () => {
  it('移行先が空なら全カードを取り込み、照合する', async () => {
    const target: BingoCard[] = []
    const withToken = stubServers(target)
    expect(await migrateCards({ source: SOURCE, target: TARGET, withToken })).toBe(2)
    expect(target).toEqual(cards)
  })

  /** 移行元が取得のたびに sources の次の状態へ進む環境を模す（null は取得エラー） */
  function stubChangingSource(sources: (BingoCard[] | null)[]) {
    const target = new Map<string, BingoCard>()
    let reads = 0
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (init?.method === 'POST') {
          const body = JSON.parse(init.body as string)
          if (!body.overwrite && target.size > 0) return new Response('', { status: 409 })
          body.cards.forEach((card: BingoCard) => target.set(card.id, card))
          return Response.json({})
        }
        if (init?.method === 'DELETE') {
          target.delete(url.split('/').at(-1)!)
          return Response.json({ ok: true })
        }
        if (!url.startsWith(SOURCE)) return Response.json([...target.values()])
        const state = sources[Math.min(reads++, sources.length - 1)]
        return state ? Response.json(state) : new Response('', { status: 500 })
      }),
    )
    return target
  }
  const withToken = (task: (token: string) => Promise<void>) => task('token')
  const revision = (n: number) => [makeCard({ updatedAt: n })]

  it('取り込み中に移行元が更新されたら、最新のデータを取り込み直す', async () => {
    const target = stubChangingSource([cards.slice(0, 1), cards])
    expect(await migrateCards({ source: SOURCE, target: TARGET, withToken })).toBe(2)
    expect([...target.values()]).toEqual(cards)
  })

  it('取り込み中に移行元で削除されたカードは、移行先からも取り除く', async () => {
    const target = stubChangingSource([cards, cards.slice(0, 1)])
    expect(await migrateCards({ source: SOURCE, target: TARGET, withToken })).toBe(1)
    expect([...target.values()]).toEqual(cards.slice(0, 1))
  })

  it('移行元の更新が続く場合は中止する', async () => {
    const target = stubChangingSource(Array.from({ length: 20 }, (_, i) => revision(i)))
    await expect(migrateCards({ source: SOURCE, target: TARGET, withToken })).rejects.toThrow(
      '更新が続いている',
    )
    expect(target.size).toBe(0)
  })

  it('失敗したら取り込んだカードを取り除き、再実行で最初からやり直せる', async () => {
    // 1回目は取り込み後の再取得に失敗する
    const target = stubChangingSource([cards, null, cards])
    const migrate = () => migrateCards({ source: SOURCE, target: TARGET, withToken })
    await expect(migrate()).rejects.toThrow('HTTP 500')
    expect(target.size).toBe(0)
    expect(await migrate()).toBe(2)
    expect([...target.values()]).toEqual(cards)
  })

  it('移行先にカードがあれば何も書き込まない', async () => {
    const withToken = stubServers([makeCard({ name: '移行後の記録' })])
    expect(await migrateCards({ source: SOURCE, target: TARGET, withToken })).toBeNull()
    expect(withToken).not.toHaveBeenCalled()
  })

  it('取り込み後の内容が移行元と違えばエラーにする', async () => {
    const withToken = stubServers([], (c) => c.map((card) => ({ ...card, rolls: [] })))
    await expect(migrateCards({ source: SOURCE, target: TARGET, withToken })).rejects.toThrow(
      '一致しません',
    )
  })
})

describe('importCards', () => {
  it('トークンが反映されるまでの404は再試行する', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('', { status: 404 }))
      .mockResolvedValueOnce(Response.json({ imported: 0 }))
    vi.stubGlobal('fetch', fetchMock)
    await importCards(TARGET, 'token', [], { wait: 0 })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('404以外の失敗は再試行せずエラーにする', async () => {
    const fetchMock = vi.fn(async () => new Response('競合', { status: 409 }))
    vi.stubGlobal('fetch', fetchMock)
    await expect(importCards(TARGET, 'token', [], { wait: 0 })).rejects.toThrow('HTTP 409')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})

describe('sameCards', () => {
  it('並び順の違いは無視し、件数や内容の違いは検出する', () => {
    expect(sameCards(cards, [...cards].reverse())).toBe(true)
    expect(sameCards(cards, cards.slice(1))).toBe(false)
    expect(sameCards(cards, [cards[0], { ...cards[1], name: '別名' }])).toBe(false)
  })
})
