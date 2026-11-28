export interface Env {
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
