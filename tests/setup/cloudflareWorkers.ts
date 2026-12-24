/** Workers ランタイムの `cloudflare:workers` モジュールの代用（vitest.config.ts でエイリアスする） */
export class DurableObject {
  constructor(
    protected ctx: unknown,
    protected env: unknown,
  ) {}
}
