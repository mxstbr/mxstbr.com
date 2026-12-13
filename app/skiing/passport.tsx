import { useState, useEffect } from 'react'
import {
  ids,
  places,
  stamps,
  isStamp,
  isStop,
  postcardURL,
  type Entry,
  type Stamp,
  type Stop,
} from './discoveries'
import type { Encounter } from './excursion'
import { regions } from './mountain'

const key = 'fall-line:passport:1'
type Album = Partial<Record<Stamp, Entry>>
function saved() {
  const entries: Album = {}
  try {
    const data: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    if (Array.isArray(data))
      for (const item of data) {
        if (!item || !isStamp(item.id)) continue
        const { id, seed, area, distance, x, d } = item
        if (
          ![seed, area, distance, x, d].every(Number.isSafeInteger) ||
          seed <= 0 ||
          seed > 999999999 ||
          !regions[area] ||
          distance < 0 ||
          d < 0 ||
          d > 1e8 ||
          Math.abs(x) > 1e8
        )
          continue
        entries[item.id] = { id, seed, area, distance, x, d }
      }
  } catch {}
  return entries
}

export function usePassport() {
  const [entries, setEntries] = useState<Album>({})
  const [persistent, setPersistent] = useState(true)
  useEffect(() => {
    const refresh = () => setEntries(saved())
    refresh()
    function update(e: StorageEvent) {
      if (e.key === key || e.key === null) refresh()
    }
    window.addEventListener('storage', update)
    return () => window.removeEventListener('storage', update)
  }, [])
  function collect(entry: Entry) {
    // Always keep the first encounter. Replaying a postcard shouldn't
    // overwrite the run, place or distance at which you found it.
    const album = saved()
    if (!album[entry.id]) album[entry.id] = entry
    try {
      localStorage.setItem(key, JSON.stringify(Object.values(album)))
    } catch {
      setPersistent(false)
    }
    setEntries((current) => ({ ...album, ...current }))
  }
  return { entries, count: Object.keys(entries).length, collect, persistent }
}

// A different ink mark for every encounter. Keep the names of uncollected
// stamps a surprise, with just the little outline for a clue.
const artwork: Record<Stamp, string> = {
  lodge:
    'M5 9h12v4a6 6 0 0 1-12 0ZM17 10h1a3 3 0 0 1 0 6h-1M4 20h15M9 6c-2-2 1-2 0-4m4 4c-2-2 1-2 0-4',
  onsen:
    'M3 12a9 7 0 0 0 18 0m-18 0q9 4 18 0M8 10c-4-3 2-4 0-6m5 6c-4-3 2-4 0-7m5 7c-4-3 2-4 0-6',
  pup: 'M6 17q5-13 12 0q1 5-6 2q-7 3-6-2ZM3 9a2 2 0 1 0 2.9 2.6A2 2 0 0 0 3 9M8 4a2 2 0 1 0 2 3A2 2 0 0 0 8 4m6 0a2 2 0 1 0 2 3A2 2 0 0 0 14 4m6 5a2 2 0 1 0-2 3A2 2 0 0 0 20 9',
  orbit:
    'M6 14a7 7 0 0 1 12-7M7 17a7 7 0 0 0 12-6M5 13c-12 9 8 3 15-3q6-5-2-3M4 5h4M6 3v4',
  ice: 'M12 2v20M3 7l18 10M3 17 21 7M9 4l3 3 3-3m0 16-3-3-3 3M3 11l4-1-1-4m12 12-1-4 4-1m-18 0 4 1-1 4m12-12-1 4 4 1',
  mail: 'M2 10 22 3l-5 18-7-7-2 5v-6L2 10Zm7 3 13-10',
  sofa: 'M5 17v3m14-3v3M3 12q-2-2 0-3q3-1 3 3v2h12v-2q0-4 3-3q2 1 0 3v5H3ZM5 9V5h14v4M12 5v9',
  fox: 'M4 5l6 3h4l6-3-1 10-7 6-7-6ZM7 14l3 2m7-2-3 2m-3 2h2',
  penguins:
    'M5 18q0-15 7-15t7 15q-6 5-14 0Zm3 0q0-7 4-7t4 7M10 7v1m4-1v1m-4 2 2 2 2-2M6 11l-3 4m15-4 3 4',
  goat: 'M6 12C1 6 4 2 7 3q-2 5 4 8m7 1c5-6 2-10-1-9q2 5-4 8M3 12h18l-5 3-2 5h-4l-2-5-5-3Z',
  ducks: 'M5 9q0-6 6-5t3 9l7-2q0 9-10 9q-9 0-5-8l-4-2 3-1ZM9 8v1m1 7q3 2 6-1',
  crowd:
    'M7 12h10M8 11a4.6 4.6 0 1 1 8 0M6 17a6 5 0 1 0 12 0 6 5 0 1 0-12 0ZM2 9l5 6M22 9l-5 6M11 7h.1m3 0h.1M12 16v.3',
  whale:
    'M3 10q6-4 10 1t7 0q1-4 3-4v8Q4 26 3 10Zm3 2v.1m0 3q3 0 4-1m0-6q0-5-4-5m5 4q0-4 3-4',
  balloons:
    'M9 16C-1 5 9 2 12 2s13 3 3 14H9Zm2 0Q7 6 12 2q5 4 1 14m-3 3h4v3h-4Z',
  train:
    'M3 18V8h7v6h9V9h-2v5M2 6h9M3 18h18l-1-3M6 18a2 2 0 1 0 4 0m4 0a2 2 0 1 0 4 0m2-13q-1-3-3-1',
  kites: 'M2 12q7-10 16-2l4-3v10l-4-3q-9 8-16-2Zm4-1v.5m3-4q4 5 0 9',
  aurora: 'M2 16Q7 4 12 8t10-5M3 20q4-9 9-6t10-6M8 4v1m9 12v2m-1-1h2',
  mill: 'M2 10 12 2l10 8M5 9v12h14V9M7.5 14a4.5 4.5 0 1 0 9 0 4.5 4.5 0 1 0-9 0ZM12 11v3l2 1',
  pins: 'M5 20C1 15 8 11 6 6S12 1 10 6s5 9 1 14H5Zm2-12h2m5 7a4 4 0 1 0 8 0 4 4 0 1 0-8 0Zm3-1v.1m2-1v.1',
  bells: 'M4 17h16q-2-2-2-7a6 6 0 0 0-12 0q0 5-2 7ZM10 20q2 3 4 0M12 2v2',
  caps: 'M2 13a10 10 0 0 1 20 0Z M10 13l-1 7h6l-1-7M8 9v1m5-4v1m4 2v1',
  bubbles:
    'M3 15a6 6 0 1 0 12 0 6 6 0 1 0-12 0Zm3-1 2-2m5-5a4 4 0 1 0 8 0 4 4 0 1 0-8 0Zm6 10v3m-1.5-1.5h3',
  moon: 'M19 16A9 9 0 1 1 9 3q-1 13 10 13ZM17 4v6m-3-3h6',
  prism: 'M2 18a10 10 0 0 1 20 0m-17 0a7 7 0 0 1 14 0M8 18a4 4 0 0 1 8 0',
}

function print(id: Stamp) {
  return 'ink-' + Math.floor(ids.indexOf(id) / 6)
}
function Mark({ id }: { id: Stamp }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="-4 -4 32 32"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.58"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx={12} cy={12} r={15} strokeWidth="1.1" />
      <path d={artwork[id]} />
    </svg>
  )
}

export function Passport({
  album,
  revisit,
}: {
  album: ReturnType<typeof usePassport>
  revisit: (entry: Entry) => void
}) {
  const { count, entries, persistent } = album
  const [selected, pick] = useState<Stamp | undefined>(
    () => Object.values(entries).pop()?.id,
  )
  const entry = selected && entries[selected]
  return (
    <div className="album">
      <p>
        <strong>
          {count} / {ids.length}
        </strong>{' '}
        {count === ids.length ? 'Complete collection' : 'Discoveries'}
      </p>
      <div className="stamps">
        {ids.map((id, i) => {
          const done = entries[id]
          return (
            <button
              key={id}
              className={print(id)}
              aria-label={
                done ? stamps[id].name : 'Undiscovered stamp ' + (i + 1)
              }
              title={done ? stamps[id].name : undefined}
              disabled={!done}
              aria-pressed={selected === id}
              onClick={() => pick(id)}
            >
              <Mark id={id} />
            </button>
          )
        })}
      </div>
      {!persistent && (
        <p>
          Browser storage is full or disabled. New stamps will last for this
          session.
        </p>
      )}
      {entry ? (
        <div className="pass-info">
          <div>
            <b>{stamps[entry.id].name}</b>
            <small>
              {regions[entry.area]} · #{entry.seed}
            </small>
          </div>
          <a
            className="primary"
            href={postcardURL(entry)}
            onClick={(event) => {
              if (
                event.metaKey ||
                event.ctrlKey ||
                event.altKey ||
                event.shiftKey ||
                event.button !== 0
              )
                return
              event.preventDefault()
              revisit(entry)
            }}
          >
            Revisit
          </a>
        </div>
      ) : (
        <p>
          Keep skiing to collect stamps. You’ll find something every minute or
          two. Pick a stamp to revisit it.
        </p>
      )}
    </div>
  )
}

export function notice(e?: Encounter) {
  if (!e || e.visited || (!e.playing && !e.stop && e.age > 5.3)) return
  return {
    id: e.id,
    hits: e.hits,
    total: e.playing ? e.sites.length : 0,
    seconds: e.seconds,
    hit: e.lastHit >= 0 && e.age - e.lastHit < 0.49,
  }
}

export function Invitation({
  item,
  enter,
}: {
  item: NonNullable<ReturnType<typeof notice>>
  enter: () => void
}) {
  const { id, hits, total, seconds, hit } = item
  const { name, hint } = stamps[id]
  const all = total > 0 && id !== 'moon' && hits === total
  const content = (
    <>
      <Mark id={id} />
      <div>
        <strong>{name}</strong>
        <small>{all ? 'Perfect run!' : hint}</small>
      </div>
    </>
  )
  const style = 'invitation ' + print(id)
  if (isStop(id))
    return (
      <button type="button" className={style} onClick={enter}>
        {content}
        <b>
          <kbd>E</kbd> Stop
        </b>
      </button>
    )
  return (
    <div className={style} role="status">
      {content}
      {id === 'moon' || id === 'prism' || total > 0 ? (
        <b className={hit || all ? 'hit' : ''}>
          {hits}
          {id === 'moon' || id === 'prism'
            ? ' · ' + seconds + 's'
            : ' / ' + total}
        </b>
      ) : null}
    </div>
  )
}

export function StopMenu({
  id,
  pick,
  leave,
}: {
  id: Stop
  pick: (index: number) => void
  leave: () => void
}) {
  const [ordered, select] = useState(-1)
  const { name, hint, menu, served } = places[id]
  return (
    <section className={'stop-menu ' + print(id)} aria-label={name}>
      <h2>{name}</h2>
      <p aria-live="polite">{ordered < 0 ? hint : served[ordered]}</p>
      <div>
        {menu.map((label, index) => (
          <button
            key={label}
            aria-pressed={ordered === index}
            onClick={() => {
              select(index)
              pick(index)
            }}
          >
            {label}
          </button>
        ))}
        <button className="ski-away" onClick={leave}>
          Back to snow
        </button>
      </div>
    </section>
  )
}
