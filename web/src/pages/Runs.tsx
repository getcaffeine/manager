import { StateIcon } from '@/components/run-state'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Toggle } from '@/components/ui/toggle'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { clock, date, day, duration, elapsed, money, runPath, useApi, useNow, type Run } from '@/lib/api'
import { cn } from '@/lib/utils'
import { GitPullRequest, Search } from 'lucide-react'
import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { Loading } from './Today'

const FAILED = new Set(['failed', 'dead', 'interrupted'])

export default function Runs() {
  const { data } = useApi<{ runs: Run[] }>('/runs?days=35')
  const [params, setParams] = useSearchParams()
  const [q, setQ] = useState(params.get('q') ?? '')
  const failed = params.get('failed') === '1'
  const now = useNow()
  const go = useNavigate()
  if (!data) return <Loading />

  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  const runs = data.runs.filter(
    (r) =>
      (!failed || FAILED.has(r.state)) &&
      words.every((w) => [r.pipeline, r.target, r.step, r.error, r.run_id, r.state].some((f) => f.toLowerCase().includes(w))),
  )
  const max = Math.max(0.01, ...runs.map((r) => r.cost))
  const set = (k: string, v: string) => {
    const p = new URLSearchParams(params)
    if (v) p.set(k, v)
    else p.delete(k)
    setParams(p, { replace: true })
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Runs</h1>
        <p className="text-sm text-muted-foreground">The last five weeks, newest first. Running runs move on their own.</p>
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Days runs={data.runs} now={now} />
        <Pipelines runs={data.runs} />
      </div>
      <Card className="gap-0 py-0">
        <div className="flex flex-wrap items-center gap-2 border-b p-3">
          <div className="relative min-w-56 flex-1">
            <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={q}
              onChange={(e) => (setQ(e.target.value), set('q', e.target.value))}
              placeholder="Filter: pipeline, target, step, error, run id…"
              className="pl-8"
            />
          </div>
          <Toggle variant="outline" pressed={failed} onPressedChange={(p) => set('failed', p ? '1' : '')}>
            Failed only
          </Toggle>
          <span className="ml-auto text-xs text-muted-foreground tabular-nums">{runs.length} runs</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground">
              <tr className="border-b">
                <th className="w-8 py-2 pl-4 font-normal" />
                <th className="py-2 font-normal">When</th>
                <th className="py-2 font-normal">Pipeline</th>
                <th className="py-2 font-normal">Target</th>
                <th className="py-2 text-right font-normal">Cost</th>
                <th className="py-2 pl-4 text-right font-normal">Time</th>
                <th className="py-2 pr-4 pl-6 font-normal">Outcome</th>
              </tr>
            </thead>
            <tbody>
              {runs.map((r) => (
                <tr key={r.id} onClick={() => go(`/run/${runPath(r.id)}`)} className="cursor-pointer border-b last:border-0 hover:bg-muted/50">
                  <td className="py-2.5 pl-4">
                    <StateIcon state={r.state} />
                  </td>
                  <td className="py-2.5 whitespace-nowrap text-muted-foreground tabular-nums">
                    {day(r.started)} <span className="text-foreground">{clock(r.started)}</span>
                  </td>
                  <td className="py-2.5 font-medium">{r.pipeline}</td>
                  <td className="py-2.5">{r.target}</td>
                  <td className="py-2.5 text-right tabular-nums">
                    <span className="inline-flex items-center gap-2">
                      <span className="hidden h-1 w-12 overflow-hidden rounded-full bg-muted md:block">
                        <span className="block h-full rounded-full bg-coffee/70" style={{ width: `${(r.cost / max) * 100}%` }} />
                      </span>
                      {money(r.cost)}
                    </span>
                  </td>
                  <td className="py-2.5 pl-4 text-right whitespace-nowrap text-muted-foreground tabular-nums">{duration(elapsed(r, now))}</td>
                  <td className="max-w-80 truncate py-2.5 pr-4 pl-6 text-muted-foreground">
                    <Outcome run={r} />
                  </td>
                </tr>
              ))}
              {runs.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-muted-foreground">
                    No run matches.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  )
}

function Outcome({ run: r }: { run: Run }) {
  if (r.pr)
    return (
      <a href={r.pr} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="inline-flex items-center gap-1 text-foreground hover:underline">
        <GitPullRequest className="size-3.5" />
        {r.pr.replace(/^https?:\/\/(www\.)?github\.com\//, '')}
      </a>
    )
  if (r.state === 'running') return <span className="text-sky-600 dark:text-sky-400">{r.step ? `on ${r.step}` : 'starting'}</span>
  if (r.error) return <span className="text-red-600 dark:text-red-400">{r.error}</span>
  if (r.state === 'skipped') return <>nothing to do</>
  return null
}

/** Two weeks as columns: ok below, failed on top, the cost under each day. */
function Days({ runs, now }: { runs: Run[]; now: number }) {
  const days = Array.from({ length: 14 }, (_, i) => {
    const d = new Date(now)
    d.setHours(0, 0, 0, 0)
    d.setDate(d.getDate() - 13 + i)
    const of = runs.filter((r) => date(r.started).toDateString() === d.toDateString())
    return {
      d,
      ok: of.filter((r) => r.state === 'ok' || r.state === 'skipped').length,
      bad: of.filter((r) => FAILED.has(r.state)).length,
      cost: of.reduce((a, r) => a + r.cost, 0),
    }
  })
  const top = Math.max(1, ...days.map((d) => d.ok + d.bad))
  return (
    <Card className="lg:col-span-2">
      <CardHeader>
        <CardTitle>Two weeks</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="flex h-36 items-end gap-1.5">
          {days.map((d) => (
            <Tooltip key={d.d.toISOString()}>
              <TooltipTrigger asChild>
                <div className="flex h-full flex-1 flex-col justify-end gap-0.5">
                  {d.bad > 0 && <div className="rounded-sm bg-red-500/80" style={{ height: `${(d.bad / top) * 100}%` }} />}
                  {d.ok > 0 && <div className="rounded-sm bg-emerald-500/70" style={{ height: `${(d.ok / top) * 100}%` }} />}
                  {d.ok + d.bad === 0 && <div className="h-0.5 rounded-sm bg-muted" />}
                </div>
              </TooltipTrigger>
              <TooltipContent>
                {d.d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })}: {d.ok} ok, {d.bad} failed · {money(d.cost)}
              </TooltipContent>
            </Tooltip>
          ))}
        </div>
        <div className="mt-2 flex gap-1.5 text-center text-[10px] text-muted-foreground tabular-nums">
          {days.map((d, i) => (
            <div key={i} className={cn('flex-1', i === 13 && 'font-medium text-foreground')}>
              {d.d.getDate()}
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  )
}

function Pipelines({ runs }: { runs: Run[] }) {
  const by = new Map<string, { cost: number; n: number; bad: number }>()
  for (const r of runs) {
    const p = by.get(r.pipeline) ?? { cost: 0, n: 0, bad: 0 }
    p.cost += r.cost
    p.n++
    if (FAILED.has(r.state)) p.bad++
    by.set(r.pipeline, p)
  }
  const list = [...by.entries()].sort((a, b) => b[1].cost - a[1].cost).slice(0, 6)
  const max = Math.max(0.01, ...list.map(([, p]) => p.cost))
  return (
    <Card>
      <CardHeader>
        <CardTitle>Pipelines by cost</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {list.map(([name, p]) => (
          <div key={name} className="space-y-1">
            <div className="flex justify-between text-sm">
              <span className="truncate font-medium">{name}</span>
              <span className="text-muted-foreground tabular-nums">{money(p.cost)}</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-muted">
              <div className="h-full rounded-full bg-coffee/70" style={{ width: `${(p.cost / max) * 100}%` }} />
            </div>
            <div className="text-xs text-muted-foreground">
              {p.n} runs{p.bad > 0 && <span className="text-red-600 dark:text-red-400"> · {p.bad} failed</span>}
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  )
}
