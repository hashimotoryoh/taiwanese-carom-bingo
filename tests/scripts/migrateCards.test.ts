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
