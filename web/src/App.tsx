import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { TooltipProvider } from '@/components/ui/tooltip'
import { LiveContext, api, Unauthorized, useApi, type InboxItem } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Moon, Search as SearchIcon, Sun } from 'lucide-react'
import { useEffect, useState } from 'react'
import { BrowserRouter, NavLink, Route, Routes } from 'react-router'
import Inbox from './pages/Inbox'
import RunPage from './pages/Run'
import Runs from './pages/Runs'
import Search from './pages/Search'
import Today from './pages/Today'

type Auth = 'checking' | 'in' | 'out'

export default function App() {
  const [auth, setAuth] = useState<Auth>('checking')
  const [live, setLive] = useState(0)
  const [connected, setConnected] = useState(true)

  useEffect(() => {
    api('/me').then(
      () => setAuth('in'),
      (e) => setAuth(e instanceof Unauthorized ? 'out' : 'in'),
    )
    const out = () => setAuth('out')
    window.addEventListener('caffeine:unauthorized', out)
    return () => window.removeEventListener('caffeine:unauthorized', out)
  }, [])

  useEffect(() => {
    if (auth !== 'in') return
    const es = new EventSource('/api/live')
    es.addEventListener('changed', () => setLive((n) => n + 1))
    es.onopen = () => setConnected(true)
    es.onerror = () => setConnected(false)
    return () => es.close()
  }, [auth])

  if (auth === 'checking') return null
  if (auth === 'out') return <Login onIn={() => setAuth('in')} />
  return (
    <LiveContext value={live}>
      <TooltipProvider delayDuration={150}>
        <BrowserRouter>
          <div className="min-h-svh">
            <Header connected={connected} />
            <main className="mx-auto w-full max-w-6xl px-4 pt-6 pb-16 sm:px-6">
              <Routes>
                <Route path="/" element={<Today />} />
                <Route path="/runs" element={<Runs />} />
                <Route path="/run/:a/:b/:c/:d" element={<RunPage />} />
                <Route path="/inbox" element={<Inbox />} />
                <Route path="/search" element={<Search />} />
                <Route path="*" element={<p className="text-muted-foreground">Nothing here.</p>} />
              </Routes>
            </main>
          </div>
        </BrowserRouter>
      </TooltipProvider>
    </LiveContext>
  )
}

function Header({ connected }: { connected: boolean }) {
  const inbox = useApi<InboxItem[]>('/inbox').data
  const waiting = inbox?.filter((i) => i.status === 'pending').length ?? 0
  const link = ({ isActive }: { isActive: boolean }) =>
    cn('flex items-center rounded-md px-2.5 py-1.5 text-sm transition-colors', isActive ? 'bg-muted font-medium text-foreground' : 'text-muted-foreground hover:text-foreground')
  return (
    <header className="sticky top-0 z-20 border-b bg-background/80 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-6xl items-center gap-1 px-4 sm:px-6">
        <NavLink to="/" className="mr-4 flex items-center gap-2 font-semibold tracking-tight">
          <Logo className="size-7" />
          <span className="hidden sm:inline">caffeine</span>
        </NavLink>
        <NavLink to="/" end className={link}>
          Today
        </NavLink>
        <NavLink to="/runs" className={link}>
          Runs
        </NavLink>
        <NavLink to="/inbox" className={link}>
          Inbox
          {waiting > 0 && <span className="ml-1.5 rounded-full bg-coffee px-1.5 py-px text-[11px] font-medium text-white tabular-nums">{waiting}</span>}
        </NavLink>
        <NavLink to="/search" className={link}>
          <SearchIcon className="size-4 sm:hidden" />
          <span className="hidden sm:inline">Search</span>
        </NavLink>
        <div className="ml-auto flex items-center gap-3">
          <span className="flex items-center gap-1.5 text-xs text-muted-foreground" title={connected ? 'Live: follows your runs as they move' : 'Reconnecting…'}>
            <span className={cn('size-1.5 rounded-full', connected ? 'bg-emerald-500 shadow-[0_0_0_3px] shadow-emerald-500/20' : 'bg-amber-500')} />
            {connected ? 'Live' : 'Offline'}
          </span>
          <ThemeToggle />
        </div>
      </div>
    </header>
  )
}

function ThemeToggle() {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'))
  const flip = () => {
    const d = !dark
    setDark(d)
    document.documentElement.classList.toggle('dark', d)
    localStorage.setItem('theme', d ? 'dark' : 'light')
  }
  return (
    <Button variant="ghost" size="icon-sm" onClick={flip} aria-label="Switch theme">
      {dark ? <Sun /> : <Moon />}
    </Button>
  )
}

function Login({ onIn }: { onIn: () => void }) {
  const [token, setToken] = useState('')
  const [wrong, setWrong] = useState(false)
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const r = await fetch('/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token }) })
    if (r.ok) onIn()
    else setWrong(true)
  }
  return (
    <div className="flex min-h-svh items-center justify-center p-6">
      <form onSubmit={submit} className="w-full max-w-sm space-y-5">
        <div className="space-y-3 text-center">
          <Logo className="mx-auto size-14" />
          <h1 className="text-lg font-semibold tracking-tight">caffeine manager</h1>
          <p className="text-sm text-muted-foreground">Paste the access token the manager printed when it started, or open the link it printed.</p>
        </div>
        <Input autoFocus type="password" placeholder="Access token" value={token} onChange={(e) => (setToken(e.target.value), setWrong(false))} aria-invalid={wrong} className="font-mono" />
        {wrong && <p className="text-sm text-destructive">That is not the token.</p>}
        <Button type="submit" className="w-full" disabled={!token.trim()}>
          Open
        </Button>
      </form>
    </div>
  )
}

/** The caffeine bean: the dark one on a light page, the light one on a dark page. */
function Logo({ className }: { className?: string }) {
  return (
    <>
      <img src="/logo.png" alt="caffeine" className={cn('dark:hidden', className)} />
      <img src="/logo-dark.png" alt="caffeine" className={cn('hidden dark:block', className)} />
    </>
  )
}
