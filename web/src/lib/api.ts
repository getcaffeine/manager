import { createContext, useContext, useEffect, useState } from 'react'

export type State = 'running' | 'dead' | 'ok' | 'failed' | 'skipped' | 'interrupted'

export type Run = {
  id: string
  pipeline: string
  target: string
  started: string
  state: State
  cost: number
  secs: number
  step: string
  error: string
  pr: string
  run_id: string
  dry_run: boolean
}

export type Budget = { daily_usd: number | null; monthly_usd: number | null }

export type Step = {
  name: string
  runner?: string
  model?: string
  fallback?: string
  attempts?: number
  ok?: boolean
  verify?: boolean | null
  cost_usd?: number
  tokens_in?: number
  tokens_out?: number
  turns?: number
  secs?: number
}

export type Summary = { steps?: Step[]; changed?: string[]; [k: string]: unknown }

export type Ev = { event: string; ts?: string; [k: string]: any }

export type Issue = { severity: string; where: string; detail: string; from?: string }

export type RunDetail = {
  run: Run
  summary: Summary | null
  status: Record<string, unknown> | null
  diff: string
  issues: Issue[]
  logs: { name: string; size: number }[]
}

export type InboxItem = {
  id: string
  created: string
  pipeline: string
  target: string
  kind: string
  title: string
  pr?: string
  applied?: string[]
  status: string
  note?: string
  actions_list: { id: string; kind?: string; title: string; detail?: string }[] | null
  report: string | null
  run: string | null
}

export type Hit = { run: string; file: string; line: number; text: string }

export class Unauthorized extends Error {}

export async function api<T>(path: string): Promise<T> {
  const r = await fetch(`/api${path}`, { credentials: 'same-origin' })
  if (r.status === 401) throw new Unauthorized()
  if (!r.ok) throw new Error(`${r.status} ${r.statusText}`)
  return r.json()
}

/** A run id as a URL path, each part encoded. */
export const runPath = (id: string) => id.split('/').map(encodeURIComponent).join('/')

/** Moves on each time the home changes (a run starts, beats or ends, the inbox moves). */
export const LiveContext = createContext(0)

/** `path` fetched, and again each time the home changes. */
export function useApi<T>(path: string | null): { data: T | undefined; error: Error | undefined } {
  const live = useContext(LiveContext)
  const [data, setData] = useState<T>()
  const [error, setError] = useState<Error>()
  const [last, setLast] = useState(path)
  if (last !== path) {
    setLast(path)
    setData(undefined)
  }
  useEffect(() => {
    if (!path) return
    let gone = false
    api<T>(path).then(
      (d) => !gone && (setData(d), setError(undefined)),
      (e) => {
        if (e instanceof Unauthorized) window.dispatchEvent(new Event('caffeine:unauthorized'))
        else if (!gone) setError(e)
      },
    )
    return () => {
      gone = true
    }
  }, [path, live])
  return { data, error }
}

/** The time now, moving every `ms`. */
export function useNow(ms = 1000) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms)
    return () => clearInterval(t)
  }, [ms])
  return now
}

/** The events of a run: those written so far, then each new one as it is written. */
export function useEvents(id: string | undefined) {
  const [events, setEvents] = useState<Ev[]>([])
  useEffect(() => {
    setEvents([])
    if (!id) return
    const es = new EventSource(`/api/run/${runPath(id)}/events`)
    es.addEventListener('events', (m) => setEvents((e) => [...e, ...JSON.parse((m as MessageEvent).data)]))
    return () => es.close()
  }, [id])
  return events
}

// Formatting.

export const date = (s: string) => new Date(s)

export function money(v: number | null | undefined) {
  if (v == null) return '–'
  return v < 0.01 && v > 0 ? '<$0.01' : `$${v.toFixed(2)}`
}

export function duration(secs: number) {
  if (!isFinite(secs) || secs < 0) return '–'
  if (secs < 1) return `${Math.round(secs * 1000)} ms`
  if (secs < 60) return `${secs < 10 ? secs.toFixed(1) : Math.round(secs)} s`
  const m = Math.floor(secs / 60)
  if (m < 60) return `${m} min ${Math.round(secs % 60)} s`
  return `${Math.floor(m / 60)} h ${m % 60} min`
}

export function clock(s: string) {
  return date(s).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

export function day(s: string) {
  return date(s).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })
}

export function ago(s: string, now = Date.now()) {
  const secs = (now - date(s).getTime()) / 1000
  if (secs < 60) return 'just now'
  if (secs < 3600) return `${Math.floor(secs / 60)} min ago`
  if (secs < 86400) return `${Math.floor(secs / 3600)} h ago`
  return day(s)
}

export function tokens(n: number) {
  return n >= 1000 ? `${Math.round(n / 1000)} k` : `${n}`
}

/** Seconds a run has taken, counting on while it runs. */
export function elapsed(r: Run, now: number) {
  return r.state === 'running' ? Math.max(r.secs, (now - date(r.started).getTime()) / 1000) : r.secs
}

/** Since 18:00 the evening before (18:00 today once it is past 18:00). */
export function nightStart(now = new Date()) {
  const d = new Date(now)
  d.setHours(18, 0, 0, 0)
  if (now.getHours() < 18) d.setDate(d.getDate() - 1)
  return d
}

export const needsYou = (r: Run) => r.state === 'failed' || r.state === 'dead'
