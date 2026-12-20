/** Voluntary user feedback / bug report types shared between main, preload, renderer and RemoteServer. */

export type FeedbackCategory = 'bug' | 'sync' | 'feature' | 'other'

export type FeedbackSource = 'app-pc' | 'iphone-remote' | 'tizen-tv'

export interface SendFeedbackRequest {
  category: FeedbackCategory
  title?: string
  message: string
  includeLogs?: boolean
  source?: FeedbackSource
}

export interface SendFeedbackResponse {
  mode: 'relay' | 'fallback'
  /** Set when `mode === 'relay'` (created directly as a GitHub Issue via the free Cloudflare relay). */
  issueNumber?: number
  issueUrl?: string
  /** Pre-filled GitHub Issue creation URL (always provided as fallback / transparency). */
  fallbackUrl: string
  /** Formatted sanitized Markdown report (for optional copy-to-clipboard). */
  markdown: string
  /** Non-fatal reason why the relay wasn't used (e.g. not configured yet or offline). */
  relayError?: string
}
