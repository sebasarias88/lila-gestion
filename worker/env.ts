export interface Env {
  /** Database of the real system (D1). Absent in the public demo, which keeps data in the browser. */
  DB?: D1Database
  /** "live" sends documents to the electronic-invoicing provider; anything else simulates the DIAN. */
  DIAN_MODE?: string
  /** Static assets of the React app (bound automatically by Wrangler). */
  ASSETS: Fetcher
  /** Workers AI (help assistant). Free allowance: 10,000 neurons per day. */
  AI?: Ai
  /** Optional: another Workers AI model id for the assistant. */
  ASSISTANT_MODEL?: string
  /** Local tests only: "on" answers with a canned reply instead of calling the AI. */
  ASSISTANT_FAKE?: string
  /** Secret (wrangler secret put). Token of the Telegram bot from @BotFather. */
  TELEGRAM_BOT_TOKEN?: string
}
