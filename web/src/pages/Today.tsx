import { StateIcon, STATES } from '@/components/run-state'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { clock, date, duration, elapsed, money, needsYou, nightStart, runPath, useApi, useNow, type Budget, type InboxItem, type Run } from '@/lib/api'
import { cn } from '@/lib/utils'
import { ArrowRight, Inbox as InboxIcon } from 'lucide-react'
import { Link } from 'react-router'

export default function Today() {
  const { data } = useApi<{ runs: Run[]; budget: Budget }>('/runs?days=35')
  const inbox = useApi<InboxItem[]>('/inbox').data ?? []
  const now = useNow()
  if (!data) return <Loading />

  const since = nightStart(new Date(now))
  const night = data.runs.filter((r) => date(r.started) >= since).reverse()
  const running = data.runs.filter((r) => r.state === 'running')
  const pending = inbox.filter((i) => i.status === 'pending')
  const count = (s: Run['state']) => night.filter((r) => r.state === s).length
  const stats = [
    { label: 'Runs', value: night.length },
    { label: 'OK', value: count('ok'), tone: 'text-emerald-600 dark:text-emerald-400' },
    { label: 'Failed', value: count('failed') + count('dead'), tone: 'text-red-600 dark:text-red-400' },
    { label: 'Nothing to do', value: count('skipped') },
    { label: 'Running', value: running.length, tone: 'text-sky-600 dark:text-sky-400' },
    { label: 'Waiting for you', value: pending.length, tone: 'text-coffee' },
  ]
  const attention = night.filter(needsYou).reverse()

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Good {greeting(new Date(now))}</h1>
        <p className="text-sm text-muted-foreground">
          Since {since.toLocaleDateString([], { weekday: 'long' })} {clock(since.toISOString())}: what ran, what failed, what waits for you.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {stats.map((s) => (
          <Card key={s.label} size="sm" className="gap-1 py-3">
            <CardContent className="px-4">
              <div className="text-xs text-muted-foreground">{s.label}</div>
              <div className={cn('text-2xl font-semibold tabular-nums', s.value > 0 && s.tone)}>{s.value}</div>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>The night</CardTitle>
          </CardHeader>
          <CardContent>
            {night.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nothing ran since {clock(since.toISOString())}.</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {night.map((r) => (
                  <Tooltip key={r.id}>
                    <TooltipTrigger asChild>
                      <Link to={`/run/${runPath(r.id)}`} className={cn('size-6 rounded-[5px] transition-transform hover:scale-110', STATES[r.state].dot, r.state === 'running' && 'animate-pulse')} />
                    </TooltipTrigger>
                    <TooltipContent>
                      {clock(r.started)} · {r.pipeline} on {r.target} · {STATES[r.state].label}
                    </TooltipContent>
                  </Tooltip>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
        <BudgetCard runs={data.runs} budget={data.budget} now={now} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Needs you</CardTitle>
          </CardHeader>
          <CardContent className="px-2">
            {attention.length + pending.length === 0 ? (
              <p className="px-2 text-sm text-muted-foreground">Nothing. Have a coffee.</p>
            ) : (
              <ul>
                {attention.map((r) => (
                  <RunRow key={r.id} run={r} detail={r.error || (r.step && `failed at ${r.step}`)} now={now} />
                ))}
                {pending.map((i) => (
                  <li key={i.id}>
                    <Link to="/inbox" className="flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-muted/60">
                      <InboxIcon className="size-4 shrink-0 text-coffee" />
                      <span className="min-w-0 flex-1 truncate text-sm">
                        <span className="font-medium">{i.title}</span>
                        <span className="text-muted-foreground">
                          {' '}
                          · {i.pipeline} on {i.target}
                        </span>
                      </span>
                      <span className="font-mono text-xs text-muted-foreground">#{i.id}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Running now</CardTitle>
          </CardHeader>
          <CardContent className="px-2">
            {running.length === 0 ? (
              <p className="px-2 text-sm text-muted-foreground">Nothing is running.</p>
            ) : (
              <ul>
                {running.map((r) => (
                  <RunRow key={r.id} run={r} detail={r.step && `on ${r.step}`} now={now} />
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}

function RunRow({ run: r, detail, now }: { run: Run; detail: string; now: number }) {
  return (
    <li>
      <Link to={`/run/${runPath(r.id)}`} className="group flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-muted/60">
        <StateIcon state={r.state} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm">
            <span className="font-medium">{r.pipeline}</span>
            <span className="text-muted-foreground"> on </span>
            <span className="font-medium">{r.target}</span>
          </span>
          {detail && <span className="block truncate text-xs text-muted-foreground">{detail}</span>}
        </span>
        <span className="text-right text-xs text-muted-foreground tabular-nums">
          {clock(r.started)}
          <span className="block">{duration(elapsed(r, now))}</span>
        </span>
        <ArrowRight className="size-4 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
      </Link>
    </li>
  )
}

function BudgetCard({ runs, budget, now }: { runs: Run[]; budget: Budget; now: number }) {
  const today = new Date(now)
  const sum = (f: (d: Date) => boolean) => runs.filter((r) => f(date(r.started))).reduce((a, r) => a + r.cost, 0)
  const day = sum((d) => d.toDateString() === today.toDateString())
  const month = sum((d) => d.getMonth() === today.getMonth() && d.getFullYear() === today.getFullYear())
  const last30 = sum((d) => now - d.getTime() < 30 * 86400_000)
  return (
    <Card>
      <CardHeader>
        <CardTitle>Budget</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <Meter label="Today" spent={day} cap={budget.daily_usd} />
        <Meter label="This month" spent={month} cap={budget.monthly_usd} />
        <p className="text-xs text-muted-foreground">
          {money(last30)} over the last 30 days{budget.daily_usd == null && budget.monthly_usd == null && ' · no cap set in config.yaml'}
        </p>
      </CardContent>
    </Card>
  )
}

function Meter({ label, spent, cap }: { label: string; spent: number; cap: number | null }) {
  const share = cap ? spent / cap : 0
  const tone = share >= 1 ? 'bg-red-500' : share >= 0.8 ? 'bg-amber-500' : 'bg-emerald-500'
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between text-sm">
        <span className="text-muted-foreground">{label}</span>
        <span className="tabular-nums">
          <span className="font-medium">{money(spent)}</span>
          {cap != null && <span className="text-muted-foreground"> / {money(cap)}</span>}
        </span>
      </div>
      {cap != null && (
        <div className="h-1.5 overflow-hidden rounded-full bg-muted">
          <div className={cn('h-full rounded-full transition-all', tone)} style={{ width: `${Math.min(100, share * 100)}%` }} />
        </div>
      )}
    </div>
  )
}

function greeting(d: Date) {
  const h = d.getHours()
  return h < 5 ? 'night' : h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening'
}

export function Loading() {
  return (
    <div className="space-y-4">
      <Skeleton className="h-8 w-48" />
      <Skeleton className="h-24 w-full" />
      <Skeleton className="h-64 w-full" />
    </div>
  )
}
