import { useEffect, useRef, useState } from 'react'
import { ArrowRight, ArrowUp, MessageCircle, RotateCcw, Sparkles, Square, X } from 'lucide-react'
import { askAssistant, assistantConfigured } from '../lib/assistant'
import { retrieve } from '../lib/retrieval'
import { navigate, parseHash } from '../lib/router'

const SUGGESTIONS = [
  'Show me details for a 2024 Ford Mustang Dark Horse',
  'How much horsepower does the 2026 Porsche 911 Turbo S have?',
  'Compare the Toyota Camry and Honda Accord',
]

const SHOW_INTENT = /\b(show|open|see|view|pull up|take me|bring up|go to|details? (for|on|of|about))\b/i
const CAR_LINK = /\[([^\]]+)\]\((#\/[^)\s]+)\)/

// ── Minimal markdown: paragraphs, bullet lists, **bold**, and car links ──────
function renderInline(text, keyPrefix) {
  const out = []
  const re = /\*\*([^*]+)\*\*|\[([^\]]+)\]\((#\/[^)\s]+)\)|\[([^\]]+)\]\([^)]*\)/g
  let last = 0
  let m
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index))
    const key = `${keyPrefix}-${m.index}`
    if (m[1]) out.push(<strong key={key} className="text-white font-semibold">{m[1]}</strong>)
    else if (m[3]) {
      out.push(
        <a key={key} href={m[3]} className="inline-flex items-center gap-1 rounded-md border border-accent/40 bg-accent/10 px-1.5 py-0.5 text-[13px] font-medium text-rose-200 hover:bg-accent/25 transition-colors">
          {m[2]} <ArrowRight size={11} />
        </a>,
      )
    } else out.push(m[4])   // external links are shown as plain text
    last = m.index + m[0].length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

function Markdown({ text }) {
  const blocks = []
  let list = null
  text.split('\n').forEach((raw, i) => {
    const line = raw.trim()
    const bullet = line.match(/^(?:[-*•]|\d+[.)])\s+(.*)$/)
    if (bullet) {
      if (!list) { list = []; blocks.push({ list }) }
      list.push(<li key={i}>{renderInline(bullet[1], i)}</li>)
    } else {
      list = null
      if (line) blocks.push({ p: <p key={i}>{renderInline(line.replace(/^#+\s*/, ''), i)}</p> })
    }
  })
  return (
    <div className="space-y-2">
      {blocks.map((b, i) => (b.list
        ? <ul key={i} className="list-disc pl-4 space-y-1 marker:text-slate-600">{b.list}</ul>
        : b.p))}
    </div>
  )
}

export default function Assistant({ index, route }) {
  const [open, setOpen] = useState(false)
  const [messages, setMessages] = useState([])   // { role, content, error? }
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const abortRef = useRef(null)
  const lastContextRef = useRef('')
  const scrollRef = useRef(null)
  const inputRef = useRef(null)

  useEffect(() => { if (open) inputRef.current?.focus() }, [open])
  useEffect(() => {
    const el = scrollRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [messages, open])
  useEffect(() => {
    if (!open) return undefined
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  if (!index) return null
  // Without a configured backend the assistant is hidden on the live site;
  // in local development it stays visible and explains what is missing.
  if (!assistantConfigured && !import.meta.env.DEV) return null

  const send = async (text) => {
    const question = text.trim()
    if (!question || busy) return
    setInput('')

    const history = messages.filter((m) => !m.error)
    const next = [...history, { role: 'user', content: question }]
    setMessages([...next, { role: 'assistant', content: '' }])
    setBusy(true)
    const controller = new AbortController()
    abortRef.current = controller

    let answer = ''
    const update = (patch) => setMessages((list) => {
      const copy = list.slice()
      copy[copy.length - 1] = { ...copy[copy.length - 1], ...patch }
      return copy
    })

    try {
      if (!assistantConfigured) {
        throw new Error('The assistant is not connected yet. Set VITE_ASSISTANT_URL to your deployed Worker URL (see README).')
      }
      // Retrieve: newest question first; earlier ones resolve follow-ups.
      const userTexts = next.filter((m) => m.role === 'user').map((m) => m.content).reverse()
      const current = route?.makeId && route.model ? route : null
      const { context, found } = await retrieve(index, userTexts, current)
      const useContext = found || !lastContextRef.current ? context : `${lastContextRef.current}\n\n${context}`
      if (found) lastContextRef.current = context

      await askAssistant({
        messages: next.map(({ role, content }) => ({ role, content })),
        context: useContext,
        signal: controller.signal,
        onText: (delta) => { answer += delta; update({ content: answer }) },
      })

      // "Show me the ..." -> open the first car the answer links to.
      const link = answer.match(CAR_LINK)
      if (link && SHOW_INTENT.test(question)) navigate(parseHash(link[2]))
    } catch (e) {
      if (e.name === 'AbortError') {
        if (!answer) setMessages(next)   // stopped before anything arrived
      } else {
        update({ content: answer, error: e.message || 'Something went wrong.' })
      }
    } finally {
      setBusy(false)
      abortRef.current = null
    }
  }

  const reset = () => {
    abortRef.current?.abort()
    setMessages([])
    lastContextRef.current = ''
  }

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="fixed bottom-5 right-5 z-50 flex items-center gap-2 rounded-full bg-accent pl-4 pr-5 py-3 text-sm font-semibold text-white shadow-glow hover:scale-105 active:scale-95 transition-transform"
        aria-label="Open the AutoVerse assistant"
      >
        <Sparkles size={16} /> Ask AI
      </button>
    )
  }

  return (
    <section
      role="dialog"
      aria-label="AutoVerse assistant"
      className="fixed z-50 inset-x-2 bottom-2 top-16 sm:inset-auto sm:bottom-5 sm:right-5 sm:w-[400px] sm:h-[min(620px,calc(100vh-6rem))]
        flex flex-col rounded-2xl border border-surface-border bg-surface-card shadow-2xl shadow-black/70 overflow-hidden"
    >
      <header className="flex items-center gap-2 border-b border-surface-border px-4 py-3">
        <div className="w-7 h-7 rounded-lg bg-accent/15 border border-accent/30 flex items-center justify-center">
          <Sparkles size={14} className="text-accent" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="text-sm font-semibold text-white leading-none">AutoVerse assistant</div>
          <div className="text-[10px] text-slate-500 mt-1">Answers from the AutoVerse car database</div>
        </div>
        {messages.length > 0 && (
          <button onClick={reset} className="p-1.5 rounded-md text-slate-500 hover:text-white hover:bg-surface-raised" aria-label="New conversation" title="New conversation">
            <RotateCcw size={14} />
          </button>
        )}
        <button onClick={() => setOpen(false)} className="p-1.5 rounded-md text-slate-500 hover:text-white hover:bg-surface-raised" aria-label="Close assistant">
          <X size={16} />
        </button>
      </header>

      <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 py-4 space-y-4 text-sm leading-relaxed" aria-live="polite">
        {messages.length === 0 && (
          <div className="h-full flex flex-col justify-end gap-3">
            <div className="flex items-start gap-2 text-slate-400">
              <MessageCircle size={16} className="text-accent mt-0.5 shrink-0" />
              <p>Ask about any car: specs, trims, model years, or how two cars compare. I can also open a car's page for you.</p>
            </div>
            <div className="flex flex-col gap-2">
              {SUGGESTIONS.map((s) => (
                <button key={s} onClick={() => send(s)} className="text-left rounded-xl border border-surface-border bg-surface-raised px-3 py-2 text-[13px] text-slate-300 hover:border-accent/60 hover:text-white transition-colors">
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((m, i) => (m.role === 'user' ? (
          <div key={i} className="flex justify-end">
            <div className="max-w-[85%] rounded-2xl rounded-br-md bg-accent/90 px-3.5 py-2 text-white whitespace-pre-wrap break-words">{m.content}</div>
          </div>
        ) : (
          <div key={i} className="max-w-[92%] text-slate-300 break-words">
            {m.content && <Markdown text={m.content} />}
            {!m.content && !m.error && (
              <div className="flex items-center gap-1.5 text-slate-500" aria-label="Thinking">
                {[0, 1, 2].map((d) => (
                  <span key={d} className="w-1.5 h-1.5 rounded-full bg-slate-500 animate-bounce" style={{ animationDelay: `${d * 0.15}s` }} />
                ))}
              </div>
            )}
            {m.error && (
              <p role="alert" className="mt-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-[13px] text-red-200">{m.error}</p>
            )}
          </div>
        )))}
      </div>

      <form
        onSubmit={(e) => { e.preventDefault(); send(input) }}
        className="border-t border-surface-border p-3 flex items-end gap-2"
      >
        <textarea
          ref={inputRef}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(input) } }}
          rows={1}
          maxLength={1500}
          placeholder="Ask about a car…"
          aria-label="Message the assistant"
          className="flex-1 resize-none max-h-28 bg-surface-raised border border-surface-border rounded-xl px-3 py-2.5 text-sm text-white placeholder:text-slate-600 focus:outline-none focus:border-accent"
        />
        {busy ? (
          <button type="button" onClick={() => abortRef.current?.abort()} className="shrink-0 w-10 h-10 rounded-xl bg-surface-raised border border-surface-border flex items-center justify-center text-slate-300 hover:text-white" aria-label="Stop">
            <Square size={14} fill="currentColor" />
          </button>
        ) : (
          <button type="submit" disabled={!input.trim()} className="shrink-0 w-10 h-10 rounded-xl bg-accent flex items-center justify-center text-white disabled:opacity-40 disabled:cursor-not-allowed hover:bg-accent/90" aria-label="Send">
            <ArrowUp size={18} />
          </button>
        )}
      </form>
    </section>
  )
}
