import { useEffect, useRef, useState } from 'react'
import { isStamp, type Stamp } from './discoveries'
import { readDrop, type DropIn } from './physics'
import { CLASSIC, openingRegion, regions } from './mountain'

type Visit = { seed: number; visited: number; favorite: boolean }
const key = 'fall-line:worlds:1'
const classic = { seed: CLASSIC, visited: 0, favorite: false }
function valid(seed: number) {
  return Number.isInteger(seed) && seed > 0 && seed <= 999999999
}
function read() {
  try {
    const items = JSON.parse(localStorage.getItem(key) ?? '[]') as Visit[]
    return items.filter(
      (item) =>
        item &&
        valid(item.seed) &&
        Number.isFinite(item.visited) &&
        typeof item.favorite === 'boolean',
    )
  } catch {
    return []
  }
}
function fresh(history: Visit[]) {
  const used = new Set(history.map((item) => item.seed))
  const recent = new Set(
    history.slice(0, 2).map((item) => openingRegion(item.seed)),
  )
  // Prefer a short number that is easy to share and type on mobile.
  const size = used.size < 450000 ? 900000 : 999900000
  let seed = 100000 + (crypto.getRandomValues(new Uint32Array(1))[0] % size)
  while (used.has(seed) || recent.has(openingRegion(seed)))
    seed = 100000 + ((seed - 99999) % size)
  return seed
}

export function useWorlds() {
  const [history, setHistory] = useState<Visit[]>([])
  const [start, setStart] = useState<DropIn>()
  const [postcard, setPostcard] = useState<Stamp>()
  const [saved, setSaved] = useState(true)
  const loaded = useRef(false)

  function save(items: Visit[]) {
    setHistory(items)
    try {
      localStorage.setItem(key, JSON.stringify(items))
      setSaved(true)
    } catch {
      setSaved(false)
    }
  }
  function mergedHistory() {
    // Preserve visits from other tabs and keep an in-memory fallback
    // when the browser has denied storage or reached its quota.
    const visits = new Map(history.map((item) => [item.seed, item]))
    if (saved) for (const item of read()) visits.set(item.seed, item)
    return Array.from(visits.values()).sort((a, b) => b.visited - a.visited)
  }
  function visit(seed?: number, spot?: DropIn, first?: Stamp) {
    setStart(spot)
    setPostcard(first)
    const items = mergedHistory()
    const next = seed && valid(seed) ? seed : fresh(items)
    const favorite = items.find((v) => v.seed === next)?.favorite ?? false
    save([
      { seed: next, visited: Date.now(), favorite },
      ...items.filter((v) => v.seed !== next),
    ])
  }
  function star(seed: number) {
    const list = mergedHistory()
    if (!list.some((v) => v.seed === seed)) list.push(classic)
    const current = history[0].seed
    const updated = list.map((v) =>
      v.seed === seed ? { ...v, favorite: !v.favorite } : v,
    )
    save([
      updated.find((v) => v.seed === current)!,
      ...updated.filter((v) => v.seed !== current),
    ])
  }
  useEffect(() => {
    if (loaded.current) return
    loaded.current = true
    const url = new URL(location.href)
    const target = Number(url.searchParams.get('seed'))
    const first = url.searchParams.get('postcard')
    visit(
      target,
      valid(target) ? readDrop(url.searchParams.get('at')) : undefined,
      isStamp(first) ? first : undefined,
    )
    // A shared link selects a world once. Reloading still starts a fresh mountain.
    if (url.searchParams.has('seed') || first) {
      url.searchParams.delete('seed')
      url.searchParams.delete('at')
      url.searchParams.delete('postcard')
      window.history.replaceState(window.history.state, '', url)
    }
  }, [])
  return {
    history,
    seed: history[0]?.seed,
    star,
    visit,
    saved,
    start,
    postcard,
  }
}

export function Worlds({
  worlds,
  onLoad,
  spot,
}: {
  spot?: DropIn
  worlds: ReturnType<typeof useWorlds>
  onLoad: (seed?: number) => void
}) {
  const { seed, star, history, saved } = worlds
  const [copied, setCopied] = useState('')
  const [manual, setManual] = useState('')
  const rows = history.some((v) => v.seed === CLASSIC)
    ? history
    : [...history, classic]
  const previous = rows.filter((v) => v.seed !== seed)
  async function share(at?: DropIn) {
    const url = new URL('/skiing', location.origin)
    url.searchParams.set('seed', String(seed))
    if (at) url.searchParams.set('at', at.x.toFixed(2) + ',' + at.d.toFixed(2))
    try {
      await navigator.clipboard.writeText(url.href)
      setCopied(at ? 'Spot copied' : 'Link copied')
    } catch {
      setCopied(url.href)
    }
  }
  function row(item: Visit) {
    const current = item.seed === seed
    const date = item.visited
      ? new Date(item.visited).toLocaleString(undefined, {
          month: 'short',
          day: 'numeric',
          hour: 'numeric',
          minute: '2-digit',
        })
      : 'Original seed'
    return (
      <div
        className={'world-row' + (current ? ' current' : '')}
        key={item.seed}
      >
        <button
          aria-label={(item.favorite ? 'Unfavorite ' : 'Favorite ') + item.seed}
          aria-pressed={item.favorite}
          className="star"
          onClick={() => star(item.seed)}
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill={item.favorite ? 'currentColor' : 'none'}
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinejoin="round"
          >
            <path d="m12 2 3.05 6.36L22 9.4l-5 4.89L18.15 21 12 17.8 5.85 21 7 14.29 2 9.4l6.95-1.04Z" />
          </svg>
        </button>
        <button
          className="select-world"
          onClick={() => (current ? share() : onLoad(item.seed))}
        >
          <span>
            #{item.seed}
            <small>{regions[openingRegion(item.seed)]}</small>
            <small>{current ? 'Current world' : date}</small>
          </span>
          <span>
            {current
              ? copied === 'Link copied'
                ? copied
                : 'Copy link'
              : 'Load ↗'}
          </span>
        </button>
      </div>
    )
  }
  return (
    <div className="world-list">
      {history[0] && row(history[0])}
      {spot && (
        <button className="secondary" onClick={() => share(spot)}>
          {copied === 'Spot copied' ? copied : 'Copy link to this spot'}
        </button>
      )}
      {copied.startsWith('http') && (
        <input
          aria-label="Share link"
          value={copied}
          readOnly
          onFocus={(e) => e.target.select()}
        />
      )}
      <button className="primary" onClick={() => onLoad()}>
        New world
      </button>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (valid(Number(manual))) onLoad(Number(manual))
        }}
      >
        <input
          value={manual}
          onChange={(e) => setManual(e.target.value.replace(/\D/g, ''))}
          placeholder="Enter a seed"
          aria-label="Enter a seed"
          maxLength={9}
          inputMode="numeric"
        />
        <button type="submit" disabled={!valid(Number(manual))}>
          Load
        </button>
      </form>
      <small>
        {saved
          ? 'History and favorites are saved in this browser.'
          : 'Storage unavailable. Copy a link to keep a world.'}
      </small>
      {previous.some((v) => v.favorite) && (
        <>
          <h3>Favorites</h3>
          {previous.filter((v) => v.favorite).map(row)}
        </>
      )}
      {previous.some((v) => v.visited && !v.favorite) && (
        <>
          <h3>Recently played</h3>
          {previous.filter((v) => v.visited && !v.favorite).map(row)}
        </>
      )}
      {previous.some((v) => !v.visited && !v.favorite) && (
        <>
          <h3>Classic</h3>
          {row(classic)}
        </>
      )}
    </div>
  )
}
