import { execSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

// ビルド時のコミットハッシュを解決する。
// GitHub Actions では GITHUB_SHA が渡されるためそれを優先し、
// ローカルなど未設定の場合は git から短縮ハッシュを取得する。
function resolveCommitHash(): string {
  const fromEnv = process.env.GITHUB_SHA
  if (fromEnv) return fromEnv.slice(0, 7)
  try {
    return execSync('git rev-parse --short HEAD').toString().trim()
  } catch {
    return 'unknown'
  }
}

// 全レスポンスに付けるセキュリティヘッダ。
// アクセス制御ではなく、多層防御と URL 漏洩の抑制が目的。
const securityHeaders = {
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
      // フッター等で表示するビルド時のコミットハッシュ
      commitHash: resolveCommitHash(),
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
      meta: [{ name: 'robots', content: 'noindex, nofollow, noarchive, nosnippet' }],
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
