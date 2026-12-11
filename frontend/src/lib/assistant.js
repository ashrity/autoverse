// Client for the AutoVerse assistant Worker (see /worker).
//
// VITE_ASSISTANT_URL is the Worker's base URL, e.g.
//   https://autoverse-assistant.<your-subdomain>.workers.dev
// It is set at build time (GitHub repository variable ASSISTANT_URL, or
// frontend/.env.local for local development). The Claude API key itself lives
// only in the Worker, never in this site.
export const ASSISTANT_URL = (import.meta.env.VITE_ASSISTANT_URL || '').replace(/\/+$/, '')
export const assistantConfigured = Boolean(ASSISTANT_URL)

/**
 * Ask the assistant. Streams the answer through onText(delta).
 * @param messages [{ role: 'user' | 'assistant', content: string }]
 * @param context  retrieved car records (see lib/retrieval.js)
 */
export async function askAssistant({ messages, context, onText, signal }) {
  let res
  try {
    res = await fetch(`${ASSISTANT_URL}/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ messages, context }),
      signal,
    })
  } catch (e) {
    if (e.name === 'AbortError') throw e
    throw new Error('Could not reach the assistant. Check your connection and try again.')
  }
  if (!res.ok || !res.body) {
    const body = await res.json().catch(() => null)
    throw new Error(body?.error || `The assistant is unavailable (${res.status}).`)
  }

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let finished = false
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    let cut
    while ((cut = buffer.indexOf('\n\n')) !== -1) {
      const line = buffer.slice(0, cut).trim()
      buffer = buffer.slice(cut + 2)
      if (!line.startsWith('data:')) continue
      let event
      try { event = JSON.parse(line.slice(5)) } catch { continue }
      if (event.error) throw new Error(event.error)
      if (event.text) onText(event.text)
      if (event.done) finished = true
    }
  }
  if (!finished) throw new Error('The answer was interrupted. Please try again.')
}
