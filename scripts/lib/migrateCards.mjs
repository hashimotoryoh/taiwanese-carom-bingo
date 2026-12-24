// 旧環境（Netlify）から新環境（Cloudflare）へカードを引き継ぐ手順。
// エントリポイント（scripts/migrate-from-netlify.mjs）から呼ぶ。

import { isDeepStrictEqual } from 'node:util'

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function fetchJson(url) {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`GET ${url} が失敗しました（HTTP ${res.status}）`)
  return res.json()
}

/** 出目履歴込みの全カードを取得する */
export const fetchCards = (baseUrl) => fetchJson(`${baseUrl}/api/records`)

/** 並び順の違いを無視して、カードの内容が完全に一致するか */
export function sameCards(a, b) {
  const byId = (cards) => new Map(cards.map((card) => [card.id, card]))
  return a.length === b.length && isDeepStrictEqual(byId(a), byId(b))
}

/**
 * カードを一括で取り込む。
 * シークレットの反映には時間差があり、その間は404が返るため再試行する。
 */
export async function importCards(
  baseUrl,
  token,
  cards,
  { overwrite = false, attempts = 20, wait = 3_000 } = {},
) {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(`${baseUrl}/api/admin/import`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ cards, overwrite }),
    })
    if (res.ok) return
    if (res.status !== 404 || attempt >= attempts) {
      throw new Error(`取り込みに失敗しました（HTTP ${res.status}）: ${await res.text()}`)
    }
    await sleep(wait)
  }
}

async function deleteCards(baseUrl, ids) {
  for (const id of ids) {
    const res = await fetch(`${baseUrl}/api/cards/${id}`, { method: 'DELETE' })
    if (!res.ok) {
      throw new Error(
        `カード ${id} を移行先から削除できませんでした（HTTP ${res.status}）。` +
          '再実行する前に、移行先のカードをすべて削除してください',
      )
    }
  }
}

/**
 * 移行先が空の場合に限り、移行元の全カードを取り込んで照合する。
 * 移行先にカードがあれば何もしない（移行後の記録を古いデータで上書きしないため）。
 * 途中で失敗した場合は、再実行で最初からやり直せるよう、取り込んだカードを移行先から取り除く。
 * @param withToken 一時的な認証トークンを有効にして処理を実行し、終わったら無効に戻す関数
 * @returns 取り込んだ枚数。移行済みなら null
 */
export async function migrateCards({ source, target, withToken, log = () => {} }) {
  if ((await fetchCards(target)).length > 0) {
    log('移行先に既にカードがあるため、データ移行をスキップします')
    return null
  }
  let cards = await fetchCards(source)
  const rolls = cards.reduce((sum, card) => sum + card.rolls.length, 0)
  log(`移行元: カード ${cards.length} 枚 / 出目 ${rolls} 件`)

  const sentIds = new Set()
  const send = (token, options) => {
    cards.forEach((card) => sentIds.add(card.id))
    return importCards(target, token, cards, options)
  }

  await withToken(async (token) => {
    try {
      await send(token)
      // 取り込み中に移行元で記録された分を取りこぼさないよう、移行元が変わらなくなるまで取り込み直す
      for (let retry = 1; ; retry++) {
        const latest = await fetchCards(source)
        if (sameCards(cards, latest)) break
        if (retry > 5) throw new Error('移行元の更新が続いているため、データ移行を中止しました')
        log('取り込み中に移行元が更新されたため、最新のデータを取り込み直します')
        const latestIds = new Set(latest.map((card) => card.id))
        const removedIds = cards.map((card) => card.id).filter((id) => !latestIds.has(id))
        cards = latest
        await send(token, { overwrite: true })
        await deleteCards(target, removedIds)
      }
      if (!sameCards(cards, await fetchCards(target))) {
        throw new Error('移行後のデータが移行元と一致しません')
      }
    } catch (error) {
      log(`データ移行に失敗したため、取り込んだカードを移行先から取り除きます: ${error.message}`)
      await deleteCards(target, sentIds)
      throw error
    }
  })
  log('移行元と移行先のデータが完全に一致することを確認しました')
  return cards.length
}
