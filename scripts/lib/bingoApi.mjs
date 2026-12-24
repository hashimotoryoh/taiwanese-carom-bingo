// シーダーから開発サーバーの `server/api` を叩くための最小クライアント。
// ストレージへ直接書き込まず通常のAPI経由にすることで、バリデーションやビンゴ自動判定を
// アプリ本体と同じ経路で通す（＝手動操作で作ったデータと同じ状態になる）。

/** `npm run dev:worker` が待ち受けるURL */
export const DEFAULT_BASE_URL = 'http://localhost:8888'

/** `npm run dev:worker` が設定する、一括取り込みAPI用のローカル専用トークン */
const LOCAL_ADMIN_TOKEN = 'local-dev'

/** 接続先URLを解決する（環境変数 BINGO_BASE_URL で上書き可能） */
export function resolveBaseUrl(env = process.env) {
  const raw = env.BINGO_BASE_URL || DEFAULT_BASE_URL
  return raw.replace(/\/+$/, '')
}

/**
 * 接続先がローカルの開発環境であることを確認する。
 * シーダーは開発環境のカードをすべて削除するため、誤って他の環境へ向けないようにする。
 */
export function assertLocalBaseUrl(baseUrl) {
  // URL.hostname はIPv6をブラケット付き（[::1]）で返す
  const { hostname } = new URL(baseUrl)
  if (!['localhost', '127.0.0.1', '[::1]'].includes(hostname)) {
    throw new Error(
      `ローカルの開発環境以外へは実行できません（接続先: ${baseUrl}）。` +
        'このコマンドは接続先のカードをすべて削除します。',
    )
  }
}

/**
 * サーバーエラー時の試行回数（初回を含む）。
 * 待ち時間の合計は 1+2+4+8=15秒。
 */
export const MAX_ATTEMPTS = 5

/** 再試行までの待ち時間（ミリ秒）。指数バックオフ */
function retryDelay(attempt) {
  return 1_000 * 2 ** (attempt - 1)
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** 再試行の状況をログへ流すクライアントを作る（エントリポイント共通） */
export function createLoggingBingoApi(baseUrl, log) {
  return createBingoApi(baseUrl, {
    onRetry: ({ method, path, status, attempt, wait }) =>
      log(
        `  再試行 ${attempt}/${MAX_ATTEMPTS - 1}: ${method} ${path} が HTTP ${status}。` +
          `${wait / 1_000}秒待って再実行します`,
      ),
  })
}

export function createBingoApi(baseUrl = resolveBaseUrl(), { onRetry = () => {} } = {}) {
  async function send(path, method, body, headers) {
    let res
    try {
      res = await fetch(`${baseUrl}${path}`, {
        method,
        headers: { 'content-type': 'application/json', ...headers },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
    } catch (cause) {
      throw new Error(
        `開発サーバー（${baseUrl}）へ接続できませんでした。` +
          '`npm run dev:worker` で起動しているか確認してください。',
        { cause },
      )
    }
    return { status: res.status, ok: res.ok, text: await res.text() }
  }

  /**
   * APIを呼び出す。
   * シーダーは短時間に大量のリクエストを投げるため、一時的に5xxが返ることがある。サーバーエラーに限り指数バックオフで再試行する。
   */
  async function request(path, { method = 'GET', body, headers } = {}) {
    for (let attempt = 1; ; attempt++) {
      const res = await send(path, method, body, headers)
      if (res.ok) return res.text === '' ? null : JSON.parse(res.text)
      if (res.status >= 500 && attempt < MAX_ATTEMPTS) {
        const wait = retryDelay(attempt)
        onRetry({ path, method, status: res.status, attempt, wait })
        await sleep(wait)
        continue
      }
      throw new Error(`${method} ${path} が失敗しました（HTTP ${res.status}）: ${res.text}`)
    }
  }

  return {
    baseUrl,
    /** カード一覧（サマリー）を取得する */
    listCards: () => request('/api/cards'),
    /** カード1枚を出目履歴込みで取得する */
    getCard: (id) => request(`/api/cards/${id}`),
    /** カードを作成する（番号はサーバーがランダムに決める） */
    createCard: (name) => request('/api/cards', { method: 'POST', body: { name } }),
    /** 出目を1件記録する */
    recordRoll: (id, value) =>
      request(`/api/cards/${id}/rolls`, { method: 'POST', body: { value } }),
    /** カードをアーカイブする */
    archiveCard: (id) => request(`/api/cards/${id}/archive`, { method: 'POST' }),
    /** カードを削除する */
    deleteCard: (id) => request(`/api/cards/${id}`, { method: 'DELETE' }),
    /** 既存のカードを、日時や出目履歴ごと指定した内容で上書きする */
    overwriteCard: (card) =>
      request('/api/admin/import', {
        method: 'POST',
        headers: { authorization: `Bearer ${LOCAL_ADMIN_TOKEN}` },
        body: { cards: [card], overwrite: true },
      }),
  }
}
