import { StateBadge } from '@/components/run-state'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { api, date, day, clock, duration, elapsed, money, runPath, tokens, useApi, useEvents, useNow, type Ev, type Issue, type RunDetail, type Step } from '@/lib/api'
import { cn } from '@/lib/utils'
import { ArrowLeft, Check, FileCode, GitPullRequest, ShieldAlert, SquareTerminal, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { Loading } from './Today'

const ROLE: Record<string, string> = { cheap: 'bg-amber-400', mid: 'bg-sky-500', smart: 'bg-violet-500' }
const roleColor = (r?: string) => ROLE[r ?? ''] ?? 'bg-coffee'

const ts = (e: Ev) => (e.ts ? date(e.ts).getTime() : NaN)

export default function RunPage() {
  const { a, b, c, d } = useParams()
  const id = [a, b, c, d].join('/')
  const { data, error } = useApi<RunDetail>(`/run/${runPath(id)}`)
  const events = useEvents(id)
  const now = useNow()
  const [params, setParams] = useSearchParams()
  const tab = params.get('tab') ?? 'timeline'

  if (error) return <p className="text-sm text-muted-foreground">This run is not there (or not any more).</p>
  if (!data) return <Loading />
  const r = data.run
  const running = r.state === 'running'
  const steps = data.summary?.steps ?? []
  const attempts = events.filter((e) => e.event === 'attempt')
  const roles = [...new Set(attempts.map((e) => e.role).filter(Boolean))]
  const tok = steps.reduce((n, s) => n + (s.tokens_in ?? 0) + (s.tokens_out ?? 0), 0)
  const changed = data.summary?.changed ?? []
  const commands = events.filter((e) => (e.event === 'tool' && e.tool === 'Bash') || e.event === 'ran').length
  const checks = events.filter((e) => (e.event === 'attempt' && typeof e.verify === 'boolean') || e.event === 'verify')
  const passed = checks.filter((e) => (e.event === 'verify' ? e.ok : e.verify)).length
  const refused = events.filter((e) => e.event === 'guard_refused').length

  return (
    <div className="space-y-5">
      <Link to="/runs" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Runs
      </Link>

      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">
            {r.pipeline} <span className="font-normal text-muted-foreground">on</span> {r.target}
          </h1>
          <StateBadge state={r.state} />
          {r.dry_run && <Badge variant="outline">dry run</Badge>}
          {r.run_id && (
            <span className="ml-auto font-mono text-xs text-muted-foreground" title={r.run_id}>
              run {r.run_id.length > 12 ? `${r.run_id.slice(0, 4)}…${r.run_id.slice(-4)}` : r.run_id}
            </span>
          )}
        </div>
        <p className="text-sm text-muted-foreground">
          {[
            `${day(r.started)} ${clock(r.started)}`,
            duration(elapsed(r, now)),
            roles.length > 0 && `${roles.join(' then ')}`,
            tok > 0 && `${tokens(tok)} tokens`,
            money(r.cost),
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        {changed.length > 0 && (
          <Pill icon={<FileCode />}>
            {changed.length} file{changed.length > 1 ? 's' : ''} changed <span className="font-mono text-muted-foreground">{changed.slice(0, 3).join(', ')}{changed.length > 3 && '…'}</span>
          </Pill>
        )}
        {commands > 0 && <Pill icon={<SquareTerminal />}>{commands} commands</Pill>}
        {checks.length > 0 && (
          <Pill icon={passed === checks.length ? <Check className="text-emerald-500" /> : <X className="text-red-500" />}>
            verify {passed}/{checks.length}
          </Pill>
        )}
        {refused > 0 && <Pill icon={<ShieldAlert className="text-amber-500" />}>{refused} refused by the guard</Pill>}
        {r.pr && (
          <a href={r.pr} target="_blank" rel="noreferrer">
            <Pill icon={<GitPullRequest />}>{r.pr.replace(/^https?:\/\/(www\.)?github\.com\//, '')}</Pill>
          </a>
        )}
      </div>

      {r.error && <div className="rounded-lg border border-red-500/20 bg-red-500/5 px-4 py-3 font-mono text-sm text-red-700 dark:text-red-400">{r.error}</div>}

      <Lanes events={events} start={date(r.started).getTime()} end={running ? now : undefined} />
      {steps.length > 0 && <Steps steps={steps} attempts={attempts} />}

      <Tabs value={tab} onValueChange={(t) => setParams({ tab: t }, { replace: true })}>
        <TabsList variant="line">
          <TabsTrigger value="timeline">Timeline</TabsTrigger>
          <TabsTrigger value="diff">
            Diff and review
            {data.issues.length > 0 && <Badge variant="secondary">{data.issues.length}</Badge>}
          </TabsTrigger>
          <TabsTrigger value="logs">Logs</TabsTrigger>
        </TabsList>
        <TabsContent value="timeline">
          <Timeline events={events} running={running} />
        </TabsContent>
        <TabsContent value="diff">
          <DiffReview diff={data.diff} issues={data.issues} />
        </TabsContent>
        <TabsContent value="logs">
          <Logs id={id} logs={data.logs} />
        </TabsContent>
      </Tabs>
    </div>
  )
}

function Pill({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) {
  return <span className="inline-flex items-center gap-1.5 rounded-full border bg-card px-3 py-1 text-sm [&_svg]:size-3.5 [&_svg]:text-muted-foreground">{icon}{children}</span>
}

// Lanes: the run in time.

type Seg = { from: number; to: number; color: string; title: string }

function Lanes({ events, start, end }: { events: Ev[]; start: number; end?: number }) {
  const ev = events.filter((e) => !isNaN(ts(e)))
  if (ev.length === 0) return null
  const t0 = Math.min(start, ts(ev[0]))
  const t1 = Math.max(end ?? 0, ts(ev[ev.length - 1]), t0 + 1000)
  const model: Seg[] = []
  const tools: Seg[] = []
  const errors: { at: number; title: string }[] = []
  const ladder: Seg[] = []
  ev.forEach((e, i) => {
    const at = ts(e)
    const prev = i > 0 ? ts(ev[i - 1]) : at
    const next = i + 1 < ev.length ? ts(ev[i + 1]) : (end ?? at)
    if (e.event === 'text' || e.event === 'tool') model.push({ from: prev, to: at, color: 'bg-sky-500', title: e.event === 'text' ? e.text : `before ${e.tool}` })
    if (e.event === 'tool') tools.push({ from: at, to: next, color: 'bg-muted-foreground/50', title: `${e.tool} ${e.arg ?? ''}` })
    if (e.event === 'ran') tools.push({ from: at - (e.secs ?? 0) * 1000, to: at, color: 'bg-muted-foreground/50', title: `${e.step ?? 'command'}` })
    if (['tool_error', 'error', 'guard_refused'].includes(e.event) || (e.event === 'verify' && !e.ok)) errors.push({ at, title: label(e).text })
    if (e.event === 'attempt')
      ladder.push({ from: at - (e.secs ?? 0) * 1000, to: at, color: roleColor(e.role), title: `${e.role} ${e.ok ? 'passed' : e.verify === false ? 'failed verify' : 'failed'} · ${money(e.cost_usd)}` })
  })
  const total = (s: Seg[]) => s.reduce((a, x) => a + Math.max(0, x.to - x.from), 0) / 1000
  const pos = (t: number) => `${((t - t0) / (t1 - t0)) * 100}%`
  const width = (s: Seg) => `max(3px, ${((s.to - s.from) / (t1 - t0)) * 100}%)`
  const lanes = [
    { name: 'Model', total: duration(total(model)), segs: model },
    { name: 'Tools', total: duration(total(tools)), segs: tools, dots: errors },
    ladder.length > 0 && { name: 'Ladder', total: `${ladder.length} attempt${ladder.length > 1 ? 's' : ''}`, segs: ladder },
  ].filter(Boolean) as { name: string; total: string; segs: Seg[]; dots?: typeof errors }[]

  return (
    <Card className="gap-3 py-4">
      <CardContent className="space-y-2.5 px-4">
        {lanes.map((l) => (
          <div key={l.name} className="flex items-center gap-4">
            <div className="w-36 shrink-0 text-sm whitespace-nowrap">
              <span className="font-medium">{l.name}</span> <span className="text-muted-foreground tabular-nums">{l.total}</span>
            </div>
            <div className="relative h-5 flex-1 rounded-md bg-muted/60">
              {l.segs.map((s, i) => (
                <Tooltip key={i}>
                  <TooltipTrigger asChild>
                    <div className={cn('absolute top-1 bottom-1 rounded-[3px] opacity-90 hover:opacity-100', s.color)} style={{ left: pos(s.from), width: width(s) }} />
                  </TooltipTrigger>
                  <TooltipContent className="max-w-80">{s.title}</TooltipContent>
                </Tooltip>
              ))}
              {l.dots?.map((d, i) => (
                <Tooltip key={`d${i}`}>
                  <TooltipTrigger asChild>
                    <div className="absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-red-500 ring-2 ring-card" style={{ left: pos(d.at) }} />
                  </TooltipTrigger>
                  <TooltipContent className="max-w-80">{d.title}</TooltipContent>
                </Tooltip>
              ))}
            </div>
          </div>
        ))}
        <div className="flex justify-between pl-40 text-[11px] text-muted-foreground tabular-nums">
          <span>0:00</span>
          <span>{offset(t1 - t0)}</span>
        </div>
      </CardContent>
    </Card>
  )
}

// Steps and their model ladders.

function Steps({ steps, attempts }: { steps: Step[]; attempts: Ev[] }) {
  const longest = Math.max(1, ...steps.map((s) => s.secs ?? 0))
  return (
    <Card className="gap-0 py-0">
      <CardHeader className="border-b py-3">
        <CardTitle className="text-sm">Steps</CardTitle>
      </CardHeader>
      <CardContent className="divide-y px-0">
        {steps.map((s) => {
          const tries = attempts.filter((a) => a.step === s.name)
          return (
            <div key={s.name} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5 text-sm">
              {s.ok ? <Check className="size-4 text-emerald-500" /> : <X className="size-4 text-red-500" />}
              <span className="w-28 truncate font-medium">{s.name}</span>
              <span className="w-16 text-xs text-muted-foreground">{s.runner ?? 'shell'}</span>
              <span className="flex min-w-0 flex-1 items-center gap-1.5 font-mono text-xs">
                {tries.length > 0 ? (
                  tries.map((t, i) => (
                    <span key={i} className="inline-flex items-center gap-1.5">
                      {i > 0 && <span className="text-muted-foreground">→</span>}
                      <span className={cn('size-2 rounded-full', roleColor(t.role))} />
                      {t.role}
                      {t.ok ? <span className="text-emerald-600 dark:text-emerald-400">✓</span> : <span className="text-red-600 dark:text-red-400">✗{t.verify === false && ' verify'}</span>}
                    </span>
                  ))
                ) : s.model ? (
                  <span className="text-muted-foreground">
                    {s.model}
                    {s.fallback && ` → ${s.fallback}`}
                  </span>
                ) : null}
              </span>
              <span className="hidden h-1 w-24 overflow-hidden rounded-full bg-muted sm:block">
                <span className="block h-full rounded-full bg-foreground/30" style={{ width: `${((s.secs ?? 0) / longest) * 100}%` }} />
              </span>
              <span className="w-20 text-right text-muted-foreground tabular-nums">{duration(s.secs ?? 0)}</span>
              <span className="w-14 text-right tabular-nums">{s.cost_usd ? money(s.cost_usd) : ''}</span>
            </div>
          )
        })}
      </CardContent>
    </Card>
  )
}

// Timeline.

const FILTERS = {
  all: { label: 'All', f: () => true },
  messages: { label: 'Messages', f: (e: Ev) => e.event === 'text' },
  tools: { label: 'Tools', f: (e: Ev) => e.event === 'tool' },
  files: { label: 'Files', f: (e: Ev) => e.event === 'tool' && ['Read', 'Edit', 'Write', 'MultiEdit'].includes(e.tool) },
  commands: { label: 'Commands', f: (e: Ev) => (e.event === 'tool' && e.tool === 'Bash') || ['step', 'ran', 'verify'].includes(e.event) },
  errors: { label: 'Errors', f: isError },
} satisfies Record<string, { label: string; f: (e: Ev) => boolean }>

function isError(e: Ev) {
  return ['tool_error', 'error', 'guard_refused'].includes(e.event) || ((e.event === 'verify' || e.event === 'attempt') && !e.ok) || (e.event === 'review_issue' && e.severity === 'blocking')
}

function Timeline({ events, running }: { events: Ev[]; running: boolean }) {
  const [filter, setFilter] = useState<keyof typeof FILTERS>('all')
  const bottom = useRef<HTMLDivElement>(null)
  const t0 = events.length ? ts(events[0]) : 0
  const rows = useMemo(() => events.map((e, i) => ({ e, gap: i + 1 < events.length ? ts(events[i + 1]) - ts(e) : NaN })).filter((r) => FILTERS[filter].f(r.e)), [events, filter])
  useEffect(() => {
    if (running) bottom.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [rows.length, running])

  return (
    <Card className="gap-0 py-0">
      <div className="flex flex-wrap items-center gap-1 border-b p-2">
        {Object.entries(FILTERS).map(([k, v]) => (
          <button
            key={k}
            onClick={() => setFilter(k as keyof typeof FILTERS)}
            className={cn('rounded-md px-2.5 py-1 text-sm transition-colors', filter === k ? 'bg-muted font-medium' : 'text-muted-foreground hover:text-foreground')}
          >
            {v.label}
          </button>
        ))}
        <span className="ml-auto pr-2 text-xs text-muted-foreground tabular-nums">{events.length} events</span>
      </div>
      {events.length === 0 ? (
        <p className="p-6 text-center text-sm text-muted-foreground">No events: runs from before caffeine 1.2 do not write events.jsonl.</p>
      ) : (
        <div className="max-h-[36rem] overflow-y-auto py-1 font-mono text-[13px]">
          {rows.map(({ e, gap }, i) => {
            const l = label(e)
            return (
              <div key={i} className="grid grid-cols-[4.5rem_6rem_1fr_4.5rem] items-baseline gap-3 px-4 py-1 hover:bg-muted/50">
                <span className="text-muted-foreground tabular-nums">+{offset(ts(e) - t0)}</span>
                <span className={cn('truncate font-sans text-sm font-semibold', l.tone)}>{l.kind}</span>
                <span className={cn('min-w-0 break-words', l.muted && 'text-muted-foreground')}>{l.text}</span>
                <span className="text-right text-xs text-muted-foreground tabular-nums">{gap >= 1000 ? duration(gap / 1000) : ''}</span>
              </div>
            )
          })}
          <div ref={bottom} />
        </div>
      )}
    </Card>
  )
}

function offset(ms: number) {
  if (!isFinite(ms)) return '–'
  const s = Math.max(0, Math.round(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

function label(e: Ev): { kind: string; text: string; tone?: string; muted?: boolean } {
  const red = 'text-red-600 dark:text-red-400'
  switch (e.event) {
    case 'target_start':
      return { kind: 'run', text: `${e.pipeline ?? ''} started${e.version ? ` · caffeine ${e.version}` : ''}`, muted: true }
    case 'step':
      return { kind: 'step', text: e.step, tone: 'text-coffee' }
    case 'text':
      return { kind: '·', text: e.text, muted: true }
    case 'tool':
      return { kind: e.tool, text: e.arg ?? '' }
    case 'tool_error':
      return { kind: 'error', text: `${e.tool ?? ''} ${e.error ?? e.detail ?? ''}`.trim(), tone: red }
    case 'ran':
      return { kind: 'ran', text: e.last ?? e.step ?? '', tone: e.ok === false ? red : undefined }
    case 'attempt':
      return {
        kind: 'ladder',
        text: `${e.role} ${e.ok ? 'passed' : e.verify === false ? 'failed its verify' : 'failed'} · attempt ${e.attempt} · ${money(e.cost_usd)}`,
        tone: e.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400',
      }
    case 'fallback':
    case 'retry':
      return { kind: 'ladder', text: e.event === 'fallback' ? `falls back to ${e.role ?? e.model ?? 'the next model'}` : `retry ${e.attempt ?? ''}`.trim(), tone: 'text-amber-600 dark:text-amber-400' }
    case 'verify':
      return { kind: 'verify', text: e.ok ? 'passed' : `failed${e.detail ? `: ${e.detail}` : ''}`, tone: e.ok ? 'text-emerald-600 dark:text-emerald-400' : red }
    case 'review_issue':
      return { kind: 'review', text: `${e.severity} ${e.at ?? ''}: ${e.detail}`, tone: e.severity === 'blocking' ? red : 'text-amber-600 dark:text-amber-400' }
    case 'guard_refused':
      return { kind: 'refused', text: `${e.kind} ${e.what}: ${e.msg}`, tone: 'text-amber-600 dark:text-amber-400' }
    case 'skip':
      return { kind: 'skip', text: e.why ?? e.step ?? '', muted: true }
    case 'finish':
      return { kind: 'end', text: e.ok ? `done · ${money(e.cost_usd)}` : `failed${e.failed_step ? ` at ${e.failed_step}` : ''}: ${e.error ?? ''}`, tone: e.ok ? 'text-emerald-600 dark:text-emerald-400' : red }
    case 'warn':
    case 'error':
    case 'info':
      return { kind: e.event, text: e.msg ?? e.text ?? '', tone: e.event === 'error' ? red : e.event === 'warn' ? 'text-amber-600 dark:text-amber-400' : undefined }
    default: {
      const text = ['text', 'msg', 'detail', 'what', 'step'].map((k) => e[k]).find((v) => typeof v === 'string') ?? ''
      return { kind: e.event, text, muted: true }
    }
  }
}

// Diff beside the review.

type DLine = { kind: 'file' | 'hunk' | 'add' | 'del' | 'ctx'; text: string; file: string; n?: number }

function parseDiff(diff: string): DLine[] {
  const out: DLine[] = []
  let file = ''
  let n = 0
  for (const l of diff.split('\n')) {
    if (l.startsWith('diff --git')) continue
    if (l.startsWith('+++ ')) {
      file = l.slice(4).replace(/^b\//, '')
      out.push({ kind: 'file', text: file, file })
    } else if (l.startsWith('--- ')) continue
    else if (l.startsWith('@@')) {
      n = Number(/\+(\d+)/.exec(l)?.[1] ?? 1)
      out.push({ kind: 'hunk', text: l, file })
    } else if (l.startsWith('+')) out.push({ kind: 'add', text: l.slice(1), file, n: n++ })
    else if (l.startsWith('-')) out.push({ kind: 'del', text: l.slice(1), file })
    else if (l.startsWith(' ')) out.push({ kind: 'ctx', text: l.slice(1), file, n: n++ })
  }
  return out
}

const SEV: Record<string, number> = { blocking: 0, major: 1, minor: 2 }

function DiffReview({ diff, issues }: { diff: string; issues: Issue[] }) {
  const lines = useMemo(() => parseDiff(diff), [diff])
  const [lit, setLit] = useState<number | null>(null)
  const sorted = [...issues].sort((a, b) => (SEV[a.severity] ?? 3) - (SEV[b.severity] ?? 3))
  const at = (i: Issue) => {
    const [file, line] = i.where.split(':')
    return lines.findIndex((l) => l.file === file && l.n === Number(line))
  }
  const anchors = new Map<number, Issue[]>()
  sorted.forEach((i) => {
    const k = at(i)
    if (k >= 0) anchors.set(k, [...(anchors.get(k) ?? []), i])
  })
  const jump = (i: Issue) => {
    const k = at(i)
    if (k < 0) return
    setLit(k)
    document.getElementById(`dl-${k}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }
  if (!diff && issues.length === 0) return <Card className="p-6 text-center text-sm text-muted-foreground">No diff and no review in this run.</Card>

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <Card className="gap-0 overflow-hidden py-0">
        <div className="max-h-[40rem] overflow-auto font-mono text-[13px] leading-6">
          {lines.length === 0 && <p className="p-6 text-center font-sans text-sm text-muted-foreground">No changes.diff.</p>}
          {lines.map((l, k) => {
            if (l.kind === 'file') return <div key={k} className="sticky top-0 z-10 border-b bg-card px-4 py-2 font-sans text-sm font-medium">{l.text}</div>
            if (l.kind === 'hunk') return <div key={k} className="bg-sky-500/5 px-4 text-muted-foreground">{l.text}</div>
            const marks = anchors.get(k)
            const blocking = marks?.some((i) => i.severity === 'blocking')
            return (
              <div
                key={k}
                id={`dl-${k}`}
                className={cn(
                  'grid grid-cols-[3rem_1rem_1fr] pr-4',
                  l.kind === 'add' && 'bg-emerald-500/10',
                  l.kind === 'del' && 'bg-red-500/10',
                  marks && (blocking ? 'ring-1 ring-red-500/60 ring-inset' : 'ring-1 ring-amber-500/60 ring-inset'),
                  lit === k && 'bg-amber-500/20',
                )}
              >
                <span className="pr-2 text-right text-muted-foreground/70 select-none">{l.n ?? ''}</span>
                <span className={cn('select-none', l.kind === 'add' ? 'text-emerald-600' : l.kind === 'del' ? 'text-red-600' : 'text-muted-foreground')}>
                  {marks ? <span className={blocking ? 'text-red-500' : 'text-amber-500'}>◆</span> : l.kind === 'add' ? '+' : l.kind === 'del' ? '−' : ''}
                </span>
                <span className="whitespace-pre">{l.text}</span>
              </div>
            )
          })}
        </div>
      </Card>
      <div className="space-y-2">
        <div className="text-sm font-medium">Review {issues.length > 0 && <span className="font-normal text-muted-foreground">· {issues.length} issue{issues.length > 1 ? 's' : ''}</span>}</div>
        {sorted.length === 0 && <p className="text-sm text-muted-foreground">No review issue.</p>}
        {sorted.map((i, k) => {
          const inDiff = at(i) >= 0
          return (
            <button key={k} onClick={() => jump(i)} disabled={!inDiff} className="block w-full rounded-lg border bg-card p-3 text-left transition-colors enabled:hover:bg-muted/50">
              <div className="mb-1 flex items-center gap-2">
                <Badge className={cn(i.severity === 'blocking' ? 'bg-red-500/10 text-red-600 dark:text-red-400' : 'bg-amber-500/10 text-amber-700 dark:text-amber-400')}>{i.severity}</Badge>
                <span className="truncate font-mono text-xs text-muted-foreground">{i.where}</span>
              </div>
              <p className="text-sm">{i.detail}</p>
              {!inDiff && <p className="mt-1 text-xs text-muted-foreground">not in the diff</p>}
            </button>
          )
        })}
      </div>
    </div>
  )
}

// Logs.

function Logs({ id, logs }: { id: string; logs: { name: string; size: number }[] }) {
  const [params] = useSearchParams()
  const [open, setOpen] = useState<string | null>(params.get('log') ?? logs.find((l) => /^\d+-.*\.log$/.test(l.name))?.name ?? logs[0]?.name ?? null)
  const [log, setLog] = useState<{ lines: string[]; cut: boolean } | null>(null)
  const line = Number(params.get('line') ?? 0)
  useEffect(() => {
    if (!open) return
    setLog(null)
    api<{ lines: string[]; cut: boolean }>(`/run/${runPath(id)}/log/${encodeURIComponent(open)}`).then(setLog, () => setLog({ lines: ['(cannot read it)'], cut: false }))
  }, [id, open])
  useEffect(() => {
    if (log && line) document.getElementById(`ll-${line}`)?.scrollIntoView({ block: 'center' })
  }, [log, line])
  if (logs.length === 0) return <Card className="p-6 text-center text-sm text-muted-foreground">No file in this run's folder.</Card>
  return (
    <div className="grid gap-4 lg:grid-cols-[14rem_minmax(0,1fr)]">
      <div className="flex flex-row flex-wrap gap-1 lg:flex-col">
        {logs.map((l) => (
          <button key={l.name} onClick={() => setOpen(l.name)} className={cn('flex justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-sm', open === l.name ? 'bg-muted font-medium' : 'text-muted-foreground hover:text-foreground')}>
            <span className="truncate font-mono">{l.name}</span>
            <span className="text-xs tabular-nums">{size(l.size)}</span>
          </button>
        ))}
      </div>
      <Card className="gap-0 py-0">
        <div className="max-h-[40rem] overflow-auto py-2 font-mono text-[13px] leading-6">
          {log?.cut && <p className="px-4 text-xs text-muted-foreground">Only the end of the file.</p>}
          {log?.lines.map((t, i) => (
            <div key={i} id={`ll-${i + 1}`} className={cn('grid grid-cols-[3rem_1fr] pr-4', line === i + 1 && 'bg-amber-500/20')}>
              <span className="pr-3 text-right text-muted-foreground/60 select-none">{i + 1}</span>
              <span className={cn('break-words whitespace-pre-wrap', t.startsWith('→') && 'text-sky-600 dark:text-sky-400', t.startsWith('←') && 'text-muted-foreground')}>{t}</span>
            </div>
          ))}
        </div>
      </Card>
    </div>
  )
}

function size(n: number) {
  return n < 1024 ? `${n} B` : n < 1 << 20 ? `${Math.round(n / 1024)} kB` : `${(n / (1 << 20)).toFixed(1)} MB`
}
