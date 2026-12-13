'use client'

import { useEffect, useRef, useState } from 'react'
import { loadGame, type Mode } from './game'
import { regions, WILD } from './mountain'
import { useWorlds, Worlds } from './worlds'
import { MAX_SPEED, type Controls } from './physics'

const icons = {
  sound: (
    <>
      <path d="M11 4 5.5 9H2v6h3.5l5.5 5z" />
      <path d="M15 8q4 4 0 8m3-11q7 7 0 14" />
    </>
  ),
  muted: <path d="M11 4 5.5 9H2v6h3.5l5.5 5zM16 9l6 6m0-6-6 6" />,
  screen: <path d="M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6" />,
  exit: <path d="M9 3v6H3m18 0h-6V3M3 15h6v6m6 0v-6h6" />,
  pause: <path d="M6 4h3v16H6zM15 4h3v16h-3z" fill="currentColor" />,
  close: <path d="m5 5 14 14M5 19 19 5" />,
  go: <path d="m4 4 7 8-7 8m9-16 7 8-7 8" strokeWidth="3.5" />,
  gamepad: (
    <>
      <path d="M7 5h10q3 0 4 5l1.5 7q-.5 4-4 1l-3-3h-7l-3 3q-3.5 3-4-1L3 10q1-5 4-5Z" />
      <path d="M5 10h4m-2-2v4m9-1h.2m2-2h.2" />
    </>
  ),
  left: <path d="m14 5-7 7 7 7" />,
  right: <path d="m10 5 7 7-7 7" />,
  jump: <path d="m4 12 8-8 8 8m-8-8v16" />,
  pin: (
    <>
      <path d="M20 10q0 5-8 12-8-7-8-12a8 8 0 0 1 16 0Z" />
      <circle cx="12" cy="10" r="2.6" />
    </>
  ),
}
function Icon({ name }: { name: keyof typeof icons }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {icons[name]}
    </svg>
  )
}
function Logo() {
  return (
    <h1 aria-label="Fall Line">
      <svg
        className="wordmark"
        viewBox="0 0 360 188"
        fill="currentColor"
        aria-hidden="true"
      >
        <g transform="translate(34 0) skewX(-10)">
          <path
            fillRule="evenodd"
            d="M0 0H76V22H30V36H65V58H30V89H0Z M62 89 94 0H133L164 89H133L129 75H96L92 89Z M103 55H123L113 21Z M170 0H200V65H241V89H170Z M249 0H279V65H320V89H249Z"
          />
          <path d="M0 98H30V163H68V187H0Z M76 98H106V187H76Z M116 98H144L175 143V98H203V187H175L144 142V187H116Z M213 98H286V120H242V131H282V152H242V165H287V187H213Z" />
          <path fill="#ff511d" d="M297 98H309V187H297Z M316 98H328V187H316Z" />
        </g>
      </svg>
    </h1>
  )
}
function Location({ area }: { area: number }) {
  return (
    <div className="location">
      <Icon name="pin" />
      {regions[area]}
    </div>
  )
}

const commands = [
  ['Carve', '← →', 'A D'],
  ['Tuck for speed', '↑', 'W'],
  ['Brake', '↓', 'S'],
  ['Jump', 'Space'],
  ['Spin 360°', 'Z'],
  ['Backflip', 'X'],
  ['Pause', 'Esc', 'P'],
]
const stats = {
  speed: 0,
  distance: 0,
  points: 0,
  area: WILD,
  race: '',
  message: '',
  air: false,
}
type Game = NonNullable<Awaited<ReturnType<typeof loadGame>>>

export default function Skiing() {
  const canvas = useRef<HTMLCanvasElement>(null)
  const game = useRef<Game | null>(null)
  const drag = useRef<{ id: number; x: number } | null>(null)
  const worlds = useWorlds()
  const { seed } = worlds
  const [library, setLibrary] = useState(false)
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>(
    'loading',
  )
  const [mode, setMode] = useState<Mode>('ready')
  const [help, setHelp] = useState(false)
  const [muted, setMuted] = useState(false)
  const [fullscreen, setFullscreen] = useState(false)
  const [canExpand, setCanExpand] = useState(false)
  const [hud, setHud] = useState(stats)
  const [best, setBest] = useState(0)
  const dialog = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    if (!seed) return
    const controller = new AbortController()
    let prepareAudio = true
    try {
      setBest(Number(localStorage.getItem('fall-line:best')) || 0)
      prepareAudio = localStorage.getItem('fall-line:muted') !== '1'
      setMuted(!prepareAudio)
    } catch {}
    setCanExpand(document.fullscreenEnabled)
    function screen() {
      setFullscreen(!!document.fullscreenElement)
    }
    document.addEventListener('fullscreenchange', screen)
    let last = 0
    loadGame(
      canvas.current!,
      seed,
      (p) => {
        const t = performance.now()
        if (t - last < 65) return
        last = t
        setHud({
          speed: Math.round(p.speed * 3.6),
          distance: Math.floor(p.distance),
          points: p.points,
          area: p.area,
          race: p.race
            ? p.race.hits +
              '/' +
              p.race.course.gates +
              ' gates · ' +
              p.race.elapsed.toFixed(1) +
              's'
            : '',
          air: p.airborne,
          message:
            p.crash > 0
              ? 'Wipeout'
              : p.airborne
                ? p.flip
                  ? 'Backflip'
                  : p.spin
                    ? '360°'
                    : p.tricks.join(' + ') || p.airTime.toFixed(1) + 's air'
                : p.popupTime > 0
                  ? p.popup
                  : '',
        })
      },
      controller.signal,
      prepareAudio,
    )
      .then((instance) => {
        if (!instance) return
        if (controller.signal.aborted) {
          instance.dispose()
          return
        }
        game.current = instance
        setStatus('ready')
      })
      .catch((error) => {
        if (!controller.signal.aborted) {
          console.error(error)
          setStatus('failed')
        }
      })
    return () => {
      controller.abort()
      document.removeEventListener('fullscreenchange', screen)
      game.current?.dispose()
      game.current = null
    }
  }, [seed])

  useEffect(() => {
    if (hud.points > best) {
      setBest(hud.points)
      try {
        localStorage.setItem('fall-line:best', String(hud.points))
      } catch {}
    }
  }, [hud.points, best])
  useEffect(() => {
    if (library || help || mode === 'paused') dialog.current?.showModal()
    else dialog.current?.close()
  }, [help, mode, library])

  function change(next: Mode, reset = false) {
    if (!game.current) return
    setHelp(false)
    drag.current = null
    game.current.mode(next, reset)
    game.current.audio(!muted)
    setMode(next)
    canvas.current?.focus({ preventScroll: true })
  }
  function close() {
    if (library) setLibrary(false)
    else if (help) setHelp(false)
    else change('playing')
  }
  function toggleSound() {
    setMuted(!muted)
    game.current?.audio(muted)
    try {
      localStorage.setItem('fall-line:muted', muted ? '0' : '1')
    } catch {}
  }
  useEffect(() => {
    const pressed = new Set<string>()
    function key(event: KeyboardEvent) {
      const instance = game.current
      if (
        !instance ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        help ||
        library
      )
        return
      const k = event.code,
        down = event.type === 'keydown'
      if (
        (k === 'Enter' || k === 'Space') &&
        event.target instanceof HTMLButtonElement &&
        mode !== 'playing'
      )
        return
      if (k === 'KeyP' || k === 'Escape') {
        if (mode !== 'ready' && down && !event.repeat) {
          event.preventDefault()
          change(mode === 'playing' ? 'paused' : 'playing')
        }
        return
      }
      if (mode !== 'playing') {
        if (down && (k === 'Space' || k === 'Enter') && !event.repeat) {
          event.preventDefault()
          change('playing')
        }
        return
      }
      if (
        ![
          'ArrowLeft',
          'ArrowRight',
          'ArrowUp',
          'ArrowDown',
          'KeyW',
          'KeyA',
          'KeyS',
          'KeyD',
          'Space',
          'KeyZ',
          'KeyX',
        ].includes(k)
      )
        return
      event.preventDefault()
      if (down) pressed.add(k)
      else pressed.delete(k)
      const input = instance.input
      const held = (a: string, b: string) => pressed.has(a) || pressed.has(b)
      input.steer =
        Number(held('ArrowRight', 'KeyD')) - Number(held('ArrowLeft', 'KeyA'))
      if (
        down &&
        !event.repeat &&
        ['ArrowLeft', 'ArrowRight', 'KeyA', 'KeyD'].includes(k)
      )
        input.tap = input.steer
      input.tuck = held('ArrowUp', 'KeyW')
      input.brake = held('ArrowDown', 'KeyS')
      if (down && !event.repeat) {
        if (k === 'Space') input.jump = true
        if (k === 'KeyZ') input.spin = true
        if (k === 'KeyX') input.flip = true
      }
    }
    function blur() {
      if (mode === 'playing') change('paused')
    }
    window.addEventListener('blur', blur)
    window.addEventListener('keydown', key)
    window.addEventListener('keyup', key)
    return () => {
      window.removeEventListener('blur', blur)
      window.removeEventListener('keydown', key)
      window.removeEventListener('keyup', key)
    }
  }, [mode, help, muted, library])

  function touch(
    name: Exclude<keyof Controls, 'tap'>,
    label: string,
    direction?: -1 | 1,
  ) {
    const press = (active: boolean) => {
      const input = game.current?.input
      if (!input) return
      if (name === 'steer') {
        if (active) input.tap = input.steer = direction!
        else if (input.steer === direction) input.steer = 0
      } else if (active || name === 'tuck' || name === 'brake')
        input[name] = active
    }
    return (
      <button
        aria-label={label}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          press(true)
        }}
        onLostPointerCapture={() => press(false)}
      >
        {direction ? (
          <Icon name={direction === 1 ? 'right' : 'left'} />
        ) : name === 'jump' ? (
          <Icon name="jump" />
        ) : (
          label
        )}
      </button>
    )
  }

  const ready = mode === 'ready'
  return (
    <main className={'ski ' + mode}>
      <canvas
        tabIndex={-1}
        ref={canvas}
        aria-label="Endless downhill skiing"
        onPointerDown={(e) => {
          if (mode !== 'playing' || drag.current) return
          drag.current = { id: e.pointerId, x: e.clientX }
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerMove={(e) => {
          const start = drag.current
          if (!start || start.id !== e.pointerId || !game.current) return
          const travel = Math.min(147, e.currentTarget.clientWidth * 0.21)
          const offset = e.clientX - start.x
          const value = Math.max(-1, Math.min(1, offset / travel))
          game.current.input.steer = value
          if (Math.abs(value) === 1) start.x = e.clientX - value * travel
        }}
        onLostPointerCapture={(e) => {
          if (drag.current?.id !== e.pointerId) return
          drag.current = null
          if (game.current) game.current.input.steer = 0
        }}
      />
      <div className="shade" />
      <div className="tools">
        <button
          aria-label={muted ? 'Turn sound on' : 'Mute sound'}
          onClick={toggleSound}
        >
          <Icon name={muted ? 'muted' : 'sound'} />
        </button>
        {canExpand && (
          <button
            aria-label={fullscreen ? 'Exit full screen' : 'Full screen'}
            onClick={() =>
              fullscreen
                ? document.exitFullscreen()
                : document.documentElement.requestFullscreen()
            }
          >
            <Icon name={fullscreen ? 'exit' : 'screen'} />
          </button>
        )}
        {!ready && (
          <button aria-label="Pause" onClick={() => change('paused')}>
            <Icon name="pause" />
          </button>
        )}
      </div>
      {ready ? (
        <section className="intro">
          <div className="tag">
            <svg viewBox="0 0 44 22" aria-hidden="true" fill="currentColor">
              <path d="M0 22 14 3l4 6-4 6-1-3-6 10zm12 0L27 0l17 22H31l-4-7-2 3-2-3-5 7z" />
            </svg>
            Endless skiing
          </div>
          <Logo />
          <div className="actions">
            {status === 'failed' ? (
              <>
                <p>
                  Couldn’t load the mountain. Check WebGL and your connection.
                </p>
                <button className="primary" onClick={() => location.reload()}>
                  Retry
                </button>
              </>
            ) : (
              <>
                <button
                  className="primary"
                  disabled={status !== 'ready'}
                  onClick={() => change('playing')}
                >
                  {status === 'ready' ? (
                    <>
                      Drop in <Icon name="go" />
                    </>
                  ) : (
                    'Loading…'
                  )}
                </button>
                <button className="secondary" onClick={() => setHelp(true)}>
                  <Icon name="gamepad" /> Controls
                </button>
              </>
            )}
          </div>
          <footer>
            <Location area={WILD} />
            <button
              className="seed"
              onClick={() => setLibrary(true)}
              disabled={!seed}
            >
              Seed {seed} · Worlds <Icon name="right" />
            </button>
            {best > 0 && <span>Best {best.toLocaleString()}</span>}
          </footer>
        </section>
      ) : (
        <>
          <div className="score">
            <Location area={hud.area} />
            <strong>{hud.points.toLocaleString()}</strong> pts
            {hud.race && <div className="race-time">{hud.race}</div>}
          </div>
          <div className="readout">
            <div>
              <strong>{hud.speed}</strong> km/h
            </div>
            <div className="meter">
              <div
                style={{
                  width:
                    Math.min(100, (100 * hud.speed) / (MAX_SPEED * 3.6)) + '%',
                }}
              />
            </div>
            <span>
              {hud.distance < 1000
                ? hud.distance + ' m'
                : (hud.distance / 1000).toFixed(2) + ' km'}
            </span>
          </div>
          <div
            className={'callout' + (hud.air ? ' airborne' : '')}
            key={hud.message}
          >
            {hud.message}
          </div>
          <div className="pad">
            <div>
              {touch('steer', 'Left', -1)}
              {touch('steer', 'Right', 1)}
              {touch('brake', 'Brake')}
            </div>
            <div>
              {touch('spin', '360°')}
              {touch('flip', 'Flip')}
              {touch('tuck', 'Tuck')}
              {touch('jump', 'Jump')}
            </div>
          </div>
        </>
      )}
      <dialog
        ref={dialog}
        onCancel={(e) => {
          e.preventDefault()
          close()
        }}
        className={library ? 'library' : ''}
        aria-label={library ? 'World history' : help ? 'Controls' : 'Paused'}
      >
        <button className="close" aria-label="Close" onClick={close}>
          <Icon name="close" />
        </button>
        <h2>{library ? 'World history' : help ? 'Controls' : 'Paused'}</h2>
        {library ? (
          <Worlds
            worlds={worlds}
            onLoad={(next) => {
              setLibrary(false)
              if (next === seed) return
              setMode('ready')
              setStatus('loading')
              setHud(stats)
              worlds.visit(next)
            }}
          />
        ) : help ? (
          <>
            <div className="keys">
              {commands.map(([name, key, other]) => (
                <div key={name}>
                  {name}
                  <span>
                    <kbd>{key}</kbd>
                    {other && (
                      <>
                        {' '}
                        or <kbd>{other}</kbd>
                      </>
                    )}
                  </span>
                </div>
              ))}
            </div>
            <p className="touch-help">
              Tuck for speed or brake for tighter turns. Tap ↑ to jump, then
              360° or Flip in the air.
            </p>
            <p>
              Point straight downhill to build speed. Drag or hold an arrow to
              carve and slow down. Tap to adjust your line. Finish rotations
              before landing to score.
            </p>
            <p>
              Ski through Start to race. Pass between matching flags and cross
              Finish to stop the clock. Ski around the arches to explore freely.
            </p>
            <button className="primary" onClick={close}>
              Got it
            </button>
          </>
        ) : (
          <>
            <p>
              {hud.distance.toLocaleString()} m skied ·{' '}
              {hud.points.toLocaleString()} points · Best{' '}
              {best.toLocaleString()}
            </p>
            <button className="primary" onClick={() => change('playing')}>
              Resume <Icon name="go" />
            </button>
            <button
              className="secondary"
              onClick={() => change('playing', true)}
            >
              Restart
            </button>
            <button className="secondary" onClick={() => setLibrary(true)}>
              World history · #{seed}
            </button>
            <button className="secondary" onClick={() => setHelp(true)}>
              Controls
            </button>
            <button className="secondary" onClick={() => change('ready')}>
              Main menu
            </button>
          </>
        )}
      </dialog>
    </main>
  )
}
