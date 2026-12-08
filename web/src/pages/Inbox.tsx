import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Toggle } from '@/components/ui/toggle'
import { ago, runPath, useApi, useNow, type InboxItem } from '@/lib/api'
import { cn } from '@/lib/utils'
import { ArrowRight, Check, Copy } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { Loading } from './Today'

export default function Inbox() {
  const { data } = useApi<InboxItem[]>('/inbox')
  const [all, setAll] = useState(false)
  const now = useNow(30_000)
  if (!data) return <Loading />
  const items = data.filter((i) => all || i.status === 'pending')
  return (
    <div className="space-y-6">
      <div className="flex items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Inbox</h1>
          <p className="text-sm text-muted-foreground">What waits for your decision. The manager only reads: decide with caffeine.</p>
        </div>
        <Toggle variant="outline" pressed={all} onPressedChange={setAll}>
          Show decided
        </Toggle>
      </div>
      {items.length === 0 && <Card className="p-10 text-center text-sm text-muted-foreground">Nothing waits for you.</Card>}
      {items.map((i) => (
        <Card key={i.id}>
          <CardHeader>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-sm text-muted-foreground">#{i.id}</span>
              <CardTitle>{i.title}</CardTitle>
              <Badge variant={i.status === 'pending' ? 'default' : 'secondary'} className={cn(i.status === 'pending' && 'bg-coffee text-white')}>
                {i.status}
              </Badge>
              <span className="ml-auto text-sm text-muted-foreground">
                {i.pipeline} on {i.target} · {ago(i.created.replace(' ', 'T'), now)}
              </span>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {i.actions_list && i.actions_list.length > 0 && (
              <ul className="divide-y rounded-lg border">
                {i.actions_list.map((a) => {
                  const done = i.applied?.includes(a.id)
                  return (
                    <li key={a.id} className="flex items-start gap-3 px-3 py-2.5">
                      <span className={cn('mt-0.5 flex size-4 items-center justify-center rounded-full border', done && 'border-emerald-500 bg-emerald-500 text-white')}>{done && <Check className="size-3" />}</span>
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-medium">
                          {a.title} <span className="font-mono text-xs font-normal text-muted-foreground">{a.id}</span>
                        </div>
                        {a.detail && <div className="text-sm text-muted-foreground">{a.detail}</div>}
                      </div>
                      {done && <span className="text-xs text-emerald-600 dark:text-emerald-400">applied</span>}
                    </li>
                  )
                })}
              </ul>
            )}
            {i.report && <pre className="max-h-72 overflow-auto rounded-lg bg-muted/50 p-3 font-mono text-[13px] whitespace-pre-wrap">{i.report}</pre>}
            {i.note && <p className="text-sm text-muted-foreground">Note: {i.note}</p>}
            <div className="flex flex-wrap items-center gap-2">
              {i.status === 'pending' && (
                <>
                  <Command text={`caffeine approve ${i.id}`} />
                  <Command text={`caffeine reject ${i.id}`} />
                </>
              )}
              {i.run && (
                <Link to={`/run/${runPath(i.run)}`} className="ml-auto inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
                  The run <ArrowRight className="size-4" />
                </Link>
              )}
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  )
}

function Command({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <button
      onClick={() => navigator.clipboard?.writeText(text).then(() => (setCopied(true), setTimeout(() => setCopied(false), 1200)))}
      className="inline-flex items-center gap-2 rounded-md border bg-muted/40 px-2.5 py-1 font-mono text-[13px] hover:bg-muted"
      title="Copy"
    >
      {text}
      {copied ? <Check className="size-3.5 text-emerald-500" /> : <Copy className="size-3.5 text-muted-foreground" />}
    </button>
  )
}
