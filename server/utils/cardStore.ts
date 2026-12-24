import type { DurableObjectNamespace } from '@cloudflare/workers-types'
import type { H3Event } from 'h3'
import type { CardStore, StoreResult } from '../durable/CardStore'

export interface WorkerEnv {
  CARD_STORE: DurableObjectNamespace<CardStore>
  /** 一括取り込みAPIの認証トークン。未設定ならそのAPIは無効 */
  ADMIN_TOKEN?: string
}

export function workerEnv(event: H3Event): WorkerEnv {
  return event.context.cloudflare.env as WorkerEnv
}

/**
 * カードを保持する Durable Object への窓口。カードの読み書きは必ずここを経由する。
 * 全カードを1つのオブジェクトに置く。locationHint は初回作成時の配置先（利用者のいるアジア）の指定。
 */
export function useCardStore(event: H3Event) {
  return workerEnv(event).CARD_STORE.getByName('cards', { locationHint: 'apac' })
}

/** ストアの結果から値を取り出す。想定内の失敗は対応するHTTPエラーに変換して投げる */
export function unwrapStoreResult<T>(result: StoreResult<T>): T {
  if (result.ok) return result.value
  switch (result.reason) {
    case 'invalid':
      throw createError({
        statusCode: 400,
        message: '入力内容に誤りがあります。',
        data: { errors: result.errors },
      })
    case 'card_not_found':
      throw createError({
        statusCode: 404,
        message: '指定されたビンゴカードが見つかりませんでした。',
      })
    case 'roll_not_found':
      throw createError({ statusCode: 404, message: '指定された記録が見つかりませんでした。' })
    case 'archived':
      throw createError({ statusCode: 409, message: 'アーカイブ済みのカードは変更できません。' })
    case 'already_exists':
      throw createError({ statusCode: 409, message: '同じIDのカードが既に存在します。' })
  }
}
