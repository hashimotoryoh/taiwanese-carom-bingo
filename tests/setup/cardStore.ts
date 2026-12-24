import { CardStore } from '../../server/durable/CardStore'
import type { BingoCard } from '../../shared/types/bingo'

export const CARD_ID = '11111111-1111-1111-1111-111111111111'

export function makeCard(overrides: Partial<BingoCard> = {}): BingoCard {
  return {
    id: CARD_ID,
    name: 'テスト太郎',
    createdAt: 1000,
    updatedAt: 1000,
    numbers: {
      B: [1, 2, 3, 4, 5],
      I: [25, 26, 27, 28, 29],
      N: [49, 50, 101, 52, 53],
      G: [73, 74, 75, 76, 77],
      O: [97, 98, 99, 100, 103],
    },
    rolls: [],
    archived: false,
    bingoAchieved: false,
    bingoAchievedAt: null,
    ...overrides,
  }
}

/** Durable Object の同期KVをインメモリで再現する。実物同様、値は複製して出し入れする */
function makeFakeStorage() {
  const data = new Map<string, unknown>()
  return {
    kv: {
      get: (key: string) => structuredClone(data.get(key)),
      put: (key: string, value: unknown) => void data.set(key, structuredClone(value)),
      delete: (key: string) => data.delete(key),
      list: ({ prefix }: { prefix: string }) =>
        [...data]
          .filter(([key]) => key.startsWith(prefix))
          .map(([k, v]) => [k, structuredClone(v)]),
    },
    transactionSync: (task: () => unknown) => task(),
  }
}

/** インメモリのストレージで動く、本物の CardStore を作る */
export function makeStore(cards: BingoCard[] = []): CardStore {
  const store = new CardStore({ storage: makeFakeStorage() } as never, {} as never)
  store.importCards(cards)
  return store
}
