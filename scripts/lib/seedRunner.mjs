// テストデータの投入・削除の手順。エントリポイント（scripts/seed.mjs・scripts/clean.mjs）から呼ぶ。

import { buildTestCards } from './testData.mjs'

/**
 * 開発環境のカードをすべて削除する。
 * クリーンな状態からテストデータを投入できるようにするため、テストデータ以外も消す。
 * @returns 削除した件数
 */
export async function removeAllCards(api, log = () => {}) {
  const summaries = await api.listCards()
  for (const card of summaries) {
    await api.deleteCard(card.id)
    log(`  削除: ${card.name}（${card.id}）`)
  }
  return summaries.length
}

/**
 * 投入済みのカードの日時をテストデータの定義どおりに書き換える。
 * 出目の記録日時は API では指定できず記録時刻になってしまうため、
 * 一括取り込みAPIで日時だけを差し替えて上書きする。
 */
async function applyCardDates(api, spec, cardId) {
  const card = await api.getCard(cardId)
  if (card.rolls.length !== spec.rolls.length) {
    throw new Error(
      `出目の件数が定義と一致しません（カード: ${spec.name}、定義 ${spec.rolls.length} 件 / 実際 ${card.rolls.length} 件）`,
    )
  }
  const rolls = card.rolls.map((roll, i) => {
    const planned = spec.rolls[i]
    if (!planned || planned.value !== roll.value) {
      throw new Error(`出目の並びが定義と一致しません（カード: ${spec.name}、${i + 1}件目）`)
    }
    return { ...roll, rolledAt: planned.rolledAt }
  })
  const lastRolledAt = rolls.at(-1)?.rolledAt ?? spec.createdAt
  await api.overwriteCard({
    ...card,
    createdAt: spec.createdAt,
    updatedAt: lastRolledAt,
    // ビンゴ成立は最後の出目の時点なので、達成日時もそこに合わせる
    bingoAchievedAt: card.bingoAchieved ? lastRolledAt : null,
    rolls,
  })
}

/**
 * テストデータを投入する。
 * 投入前に開発環境のカードをすべて削除するため、常にクリーンな状態になる。
 * @returns 作成したカード件数
 */
export async function seedTestCards({ api, log = () => {}, now = Date.now() }) {
  log('既存のカードを削除しています...')
  const removed = await removeAllCards(api, log)
  log(`  ${removed} 件削除しました`)

  log('テストデータを投入しています...')
  const cards = buildTestCards(now)
  for (const spec of cards) {
    const created = await api.createCard(spec.name)
    // 番号はサーバーがランダムに決めるため、出目を記録する前に定義どおりの番号へ差し替える
    await api.overwriteCard({ ...created, numbers: spec.numbers })
    for (const roll of spec.rolls) {
      await api.recordRoll(created.id, roll.value)
    }
    if (spec.archive) await api.archiveCard(created.id)
    await applyCardDates(api, spec, created.id)
    log(`  作成: ${spec.name}（出目 ${spec.rolls.length} 件） — ${spec.description}`)
  }
  return cards.length
}
