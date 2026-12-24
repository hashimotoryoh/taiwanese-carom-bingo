import type { CardStore } from '../../server/durable/CardStore'
import type { TestEvent } from './nitroGlobals'

interface EventOptions {
  store?: CardStore
  adminToken?: string
  headers?: Record<string, string>
}

/** server/api ハンドラーのテスト用に最小限の H3Event 相当を組み立てる */
export function makeEvent(
  params: Record<string, string> = {},
  body?: unknown,
  { store, adminToken, headers = {} }: EventOptions = {},
): TestEvent {
  const env = { CARD_STORE: { getByName: () => store }, ADMIN_TOKEN: adminToken }
  return { context: { params, cloudflare: { env } }, _body: body, _headers: headers }
}
