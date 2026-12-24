import { DurableObject } from 'cloudflare:workers'
import type {
  BingoCard,
  BingoCardSummary,
  ColumnKey,
  DraftCard,
  RollResult,
} from '#shared/types/bingo'
import {
  buildPunched,
  countCompletedLines,
  draftToNumbers,
  findCell,
  isBingoCard,
  toSummary,
  validateDraft,
} from '#shared/utils/bingo'

/**
 * 変更系メソッドの戻り値。
 * RPC越しでは例外の型や付加情報が失われるため、想定内の失敗は例外ではなく値で返す。
 */
export type StoreResult<T> =
  | { ok: true; value: T }
  | { ok: false; reason: 'card_not_found' | 'roll_not_found' | 'archived' | 'already_exists' }
  | { ok: false; reason: 'invalid'; errors: string[] }

const KEY_PREFIX = 'card:'
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * 全カードを保持する Durable Object。1カード＝1キーで BingoCard をそのまま保存する。
 *
 * ストレージの同期APIだけを使い、メソッド内で await しないこと。
 * 読み込みから保存までの間に他のリクエストが割り込まず、排他制御なしで lost update を防げる。
 */
export class CardStore extends DurableObject {
  private read(id: string): BingoCard | null {
    if (!UUID_RE.test(id)) return null
    return this.ctx.storage.kv.get<BingoCard>(KEY_PREFIX + id) ?? null
  }

  private write(card: BingoCard): void {
    this.ctx.storage.kv.put(KEY_PREFIX + card.id, card)
  }

  /** 全カードを出目履歴込みで、作成日時の新しい順に返す */
  listCards(): BingoCard[] {
    return [...this.ctx.storage.kv.list<BingoCard>({ prefix: KEY_PREFIX })]
      .map(([, card]) => card)
      .sort((a, b) => b.createdAt - a.createdAt)
  }

  listSummaries(): BingoCardSummary[] {
    return this.listCards().map(toSummary)
  }

  getCard(id: string): BingoCard | null {
    return this.read(id)
  }

  createCard(draft: DraftCard): StoreResult<BingoCard> {
    const activeNames = this.listCards()
      .filter((c) => !c.archived)
      .map((c) => c.name)
    const errors = validateDraft(draft, activeNames)
    if (errors.length > 0) return { ok: false, reason: 'invalid', errors }

    const now = Date.now()
    const card: BingoCard = {
      id: crypto.randomUUID(),
      name: draft.name,
      createdAt: now,
      updatedAt: now,
      numbers: draftToNumbers(draft),
      rolls: [],
      archived: false,
      bingoAchieved: false,
      bingoAchievedAt: null,
    }
    this.write(card)
    return { ok: true, value: card }
  }

  deleteCard(id: string): void {
    if (UUID_RE.test(id)) this.ctx.storage.kv.delete(KEY_PREFIX + id)
  }

  /** 手動アーカイブ。アーカイブ済みなら何もせずそのまま返す（冪等） */
  archiveCard(id: string): StoreResult<BingoCard> {
    const card = this.read(id)
    if (!card) return { ok: false, reason: 'card_not_found' }
    if (!card.archived) {
      card.archived = true
      card.updatedAt = Date.now()
      this.write(card)
    }
    return { ok: true, value: card }
  }

  /** 出目を記録する。1ラインでも成立したら自動でアーカイブする */
  addRoll(id: string, value: number): StoreResult<RollResult> {
    const card = this.read(id)
    if (!card) return { ok: false, reason: 'card_not_found' }
    if (card.archived) return { ok: false, reason: 'archived' }

    const now = Date.now()
    const wasCompleted = countCompletedLines(buildPunched(card))

    // 対応マスが今回初めて開くか（同じ出目がまだ記録されておらず、カード上に存在する）を先に判定する
    const cell = findCell(card.numbers, value)
    const alreadyRolled = card.rolls.some((r) => r.value === value)
    const punchedCell: { col: ColumnKey; row: number } | null = cell && !alreadyRolled ? cell : null

    // すべての出目を履歴に記録する
    card.rolls.push({ id: crypto.randomUUID(), value, rolledAt: now })
    card.updatedAt = now

    // 1ラインでも成立したらそのカードは終了。自動アーカイブする
    const achievedNow = wasCompleted === 0 && countCompletedLines(buildPunched(card)) >= 1
    if (achievedNow) {
      card.archived = true
      card.bingoAchieved = true
      card.bingoAchievedAt = now
    }

    this.write(card)
    return { ok: true, value: { card, achievedNow, punchedCell } }
  }

  /**
   * 出目の記録を1件取り消す。
   * パンチ状態は rolls から導出するため、記録を除去するだけでよい。
   * （同じ出目が他の記録に残っていれば、そのマスは引き続きパンチ済みとして導出される）
   */
  deleteRoll(id: string, rollId: string): StoreResult<BingoCard> {
    const card = this.read(id)
    if (!card) return { ok: false, reason: 'card_not_found' }
    // ビンゴ達成などでアーカイブ済みのカードは履歴を閲覧のみとする
    if (card.archived) return { ok: false, reason: 'archived' }
    if (!card.rolls.some((r) => r.id === rollId)) return { ok: false, reason: 'roll_not_found' }

    card.rolls = card.rolls.filter((r) => r.id !== rollId)
    card.updatedAt = Date.now()
    this.write(card)
    return { ok: true, value: card }
  }

  /**
   * カードをID・日時・履歴ごとそのまま書き込む（データ移行とテストデータ投入用）。
   * 既定では既存カードを上書きせず、1枚でも重複があれば何も書き込まない。
   */
  importCards(cards: BingoCard[], overwrite = false): StoreResult<number> {
    if (!cards.every((card) => isBingoCard(card) && UUID_RE.test(card.id))) {
      return { ok: false, reason: 'invalid', errors: ['カードの形式が不正です。'] }
    }
    if (new Set(cards.map((card) => card.id)).size !== cards.length) {
      return { ok: false, reason: 'invalid', errors: ['同じIDのカードが含まれています。'] }
    }
    if (!overwrite && cards.some((card) => this.read(card.id))) {
      return { ok: false, reason: 'already_exists' }
    }
    this.ctx.storage.transactionSync(() => cards.forEach((card) => this.write(card)))
    return { ok: true, value: cards.length }
  }
}
