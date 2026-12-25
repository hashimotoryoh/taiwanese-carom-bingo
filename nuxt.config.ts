import { fileURLToPath } from 'node:url'

// ビルド対象のリリース番号（タグ名）を解決する。
// リリース公開で起動した GitHub Actions では GITHUB_REF_NAME にタグ名が入る。
// それ以外（ローカルや CI）はリリース前のビルドなので 'dev' とする。
function resolveReleaseVersion(): string {
  const { GITHUB_REF_TYPE, GITHUB_REF_NAME } = process.env
  return GITHUB_REF_TYPE === 'tag' && GITHUB_REF_NAME ? GITHUB_REF_NAME : 'dev'
}

// 検索結果に載せないための指定。HTML の meta タグと X-Robots-Tag ヘッダの両方で使う。
// クローラーに読ませる必要があるため、public/robots.txt でクロールを禁止しないこと。
const robotsDirectives = 'noindex, nofollow, noarchive, nosnippet'

// 全レスポンスに付けるセキュリティヘッダ。
// アクセス制御ではなく、多層防御と URL 漏洩の抑制が目的。
const securityHeaders = {
  // meta タグを書けない API や画像も含めて、検索エンジンに登録させない
  'X-Robots-Tag': robotsDirectives,
  // アクセス元 URL を Referer ヘッダに載せない（外部フォント取得や外部リンク遷移時の URL 漏洩を抑制）
  'Referrer-Policy': 'no-referrer',
  // Content-Type を無視した MIME スニッフィングを禁止する
  'X-Content-Type-Options': 'nosniff',
  // 他サイトの iframe への埋め込みを禁止する（クリックジャッキング対策）
  'X-Frame-Options': 'DENY',
  // Content Security Policy（多層防御）。
  // まずは Report-Only で運用し、正規リソースを誤ってブロックしないか検証する。
  // 違反は訪問者ブラウザのコンソールに報告されるのみで、実際のブロックは行わない。
  // 問題がないと確認できたら、ヘッダ名を Content-Security-Policy に変更して強制適用に切り替える。
  'Content-Security-Policy-Report-Only':
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'",
}

// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: { enabled: true },
  modules: ['@nuxt/eslint'],
  // フロントはSPA。データはサーバーAPI（Nitro）経由で永続化する
  ssr: false,
  typescript: {
    strict: true,
  },
  css: ['~/assets/css/main.css'],
  runtimeConfig: {
    public: {
      // フッター等で表示するリリース番号
      releaseVersion: resolveReleaseVersion(),
    },
  },
  $production: {
    nitro: {
      preset: 'cloudflare_module',
      // Durable Object のクラスを export するため、独自のエントリを使う
      entry: fileURLToPath(new URL('./server/worker.ts', import.meta.url)),
      // wrangler.jsonc に main と assets を補った設定を .output/server へ出力する
      cloudflare: { deployConfig: true, nodeCompat: true },
    },
    routeRules: { '/**': { headers: securityHeaders } },
  },
  $development: {
    nitro: {
      // `nuxt dev` では Durable Object を動かせないため、APIは `npm run dev:worker` へ中継する
      devProxy: { '/api': { target: 'http://localhost:8888/api', changeOrigin: true } },
    },
  },
  app: {
    head: {
      htmlAttrs: { lang: 'ja' },
      title: 'カイルンBINGO',
      meta: [{ name: 'robots', content: robotsDirectives }],
      link: [
        { rel: 'icon', type: 'image/x-icon', href: '/favicon.ico' },
        { rel: 'apple-touch-icon', sizes: '180x180', href: '/apple-touch-icon.png' },
        { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
        { rel: 'preconnect', href: 'https://fonts.gstatic.com', crossorigin: '' },
        {
          rel: 'stylesheet',
          href: 'https://fonts.googleapis.com/css2?family=Zen+Kaku+Gothic+New:wght@400;500;700;900&family=JetBrains+Mono:wght@400;600;700&display=swap',
        },
      ],
    },
  },
})
