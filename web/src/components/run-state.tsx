import { Badge } from '@/components/ui/badge'
import type { State } from '@/lib/api'
import { cn } from '@/lib/utils'
import { CircleCheck, CircleDashed, CircleMinus, CircleSlash, CircleX, LoaderCircle } from 'lucide-react'

export const STATES: Record<State, { label: string; dot: string; badge: string; Icon: typeof CircleCheck }> = {
  running: { label: 'Running', dot: 'bg-sky-500', badge: 'bg-sky-500/10 text-sky-600 dark:text-sky-400', Icon: LoaderCircle },
  ok: { label: 'Done', dot: 'bg-emerald-500', badge: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400', Icon: CircleCheck },
  failed: { label: 'Failed', dot: 'bg-red-500', badge: 'bg-red-500/10 text-red-600 dark:text-red-400', Icon: CircleX },
  dead: { label: 'Dead', dot: 'bg-red-500/60', badge: 'bg-red-500/10 text-red-600 dark:text-red-400', Icon: CircleSlash },
  skipped: { label: 'Nothing to do', dot: 'bg-muted-foreground/40', badge: 'bg-muted text-muted-foreground', Icon: CircleMinus },
  interrupted: { label: 'Interrupted', dot: 'bg-amber-500', badge: 'bg-amber-500/10 text-amber-700 dark:text-amber-400', Icon: CircleDashed },
}

export function StateBadge({ state, className }: { state: State; className?: string }) {
  const s = STATES[state]
  return (
    <Badge className={cn('gap-1 font-medium', s.badge, className)}>
      <s.Icon className={cn(state === 'running' && 'animate-spin')} />
      {s.label}
    </Badge>
  )
}

export function StateIcon({ state, className }: { state: State; className?: string }) {
  const s = STATES[state]
  return <s.Icon aria-label={s.label} className={cn('size-4 shrink-0', s.badge.split(' ').filter((c) => c.includes('text-')).join(' '), state === 'running' && 'animate-spin', className)} />
}
