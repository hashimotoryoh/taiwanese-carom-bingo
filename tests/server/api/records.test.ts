import { describe, expect, it } from 'vitest'
import type { BingoCard } from '../../../shared/types/bingo'
import handlerImport from '../../../server/api/records/index.get'
import { makeCard, makeStore } from '../../setup/cardStore'
import { makeEvent } from '../../setup/testEvent'

const handler = handlerImport as (event: ReturnType<typeof makeEvent>) => Promise<BingoCard[]>

describe('GET /api/records', () => {
  it('全カードを出目履歴込みで返す', async () => {
    const card = makeCard({ rolls: [{ id: 'r1', value: 1, rolledAt: 100 }] })
    const store = makeStore([card])
    expect(await handler(makeEvent({}, undefined, { store }))).toEqual([card])
  })
})
