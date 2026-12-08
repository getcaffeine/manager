import { StateIcon } from '@/components/run-state'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { api, clock, day, runPath, useApi, type Hit, type Run } from '@/lib/api'
import { LoaderCircle, Search as SearchIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router'

export default function Search() {
  const [params, setParams] = useSearchParams()
  const [q, setQ] = useState(params.get('q') ?? '')
  const [res, setRes] = useState<{ q: string; hits: Hit[]; cut: boolean } | null>(null)
  const runs = useApi<{ runs: Run[] }>('/runs?days=35').data?.runs ?? []
  const query = q.trim()
  const busy = query.length >= 2 && res?.q !== query

  useEffect(() => {
    setParams(query ? { q: query } : {}, { replace: true })
    if (query.length < 2) return setRes(null)
    let gone = false
    const t = setTimeout(() => {
      api<{ hits: Hit[]; cut: boolean }>(`/search?q=${encodeURIComponent(query)}`).then((r) => !gone && setRes({ q: query, ...r }))
    }, 200)
    return () => {
      gone = true
      clearTimeout(t)
    }
  }, [query, setParams])

  const groups: { run: string; hits: Hit[] }[] = []
  for (const h of res?.hits ?? []) {
    if (groups.at(-1)?.run !== h.run) groups.push({ run: h.run, hits: [] })
    groups.at(-1)!.hits.push(h)
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Search</h1>
        <p className="text-sm text-muted-foreground">Every log, event, diff and report of the last five weeks, newest runs first.</p>
      </div>
      <div className="relative">
        <SearchIcon className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Two letters or more…" className="h-11 pl-9 text-base" />
        {busy && <LoaderCircle className="absolute top-1/2 right-3 size-4 -translate-y-1/2 animate-spin text-muted-foreground" />}
      </div>
      {res && (
        <p className="text-sm text-muted-foreground">
          {res.hits.length === 0 ? 'Nothing found.' : `${res.cut ? 'The first ' : ''}${res.hits.length} hit${res.hits.length > 1 ? 's' : ''} in ${groups.length} run${groups.length > 1 ? 's' : ''}`}
        </p>
      )}
      {groups.map((g) => {
        const r = runs.find((x) => x.id === g.run)
        return (
          <Card key={g.run} className="gap-0 overflow-hidden py-0">
            <Link to={`/run/${runPath(g.run)}`} className="flex items-center gap-2 border-b bg-muted/30 px-4 py-2.5 text-sm hover:bg-muted/60">
              {r ? (
                <>
                  <StateIcon state={r.state} />
                  <span className="font-medium">{r.pipeline}</span>
                  <span className="text-muted-foreground">on</span>
                  <span className="font-medium">{r.target}</span>
                  <span className="ml-auto text-muted-foreground">
                    {day(r.started)} {clock(r.started)}
                  </span>
                </>
              ) : (
                <span className="font-mono text-muted-foreground">{g.run}</span>
              )}
            </Link>
            {g.hits.map((h, i) => (
              <Link
                key={i}
                to={`/run/${runPath(h.run)}?tab=logs&log=${encodeURIComponent(h.file)}&line=${h.line}`}
                className="grid grid-cols-[11rem_1fr] gap-3 px-4 py-1.5 font-mono text-[13px] hover:bg-muted/50"
              >
                <span className="truncate text-muted-foreground">
                  {h.file}:{h.line}
                </span>
                <span className="truncate">{mark(h.text, res!.q)}</span>
              </Link>
            ))}
          </Card>
        )
      })}
    </div>
  )
}

/** `text` around the first match of `q`, the match lit. */
function mark(text: string, q: string) {
  const at = text.toLowerCase().indexOf(q.toLowerCase())
  if (at < 0) return text
  const start = Math.max(0, at - 40)
  return (
    <>
      {start > 0 && '…'}
      {text.slice(start, at)}
      <mark className="rounded-sm bg-coffee/25 px-0.5 text-foreground">{text.slice(at, at + q.length)}</mark>
      {text.slice(at + q.length)}
    </>
  )
}
