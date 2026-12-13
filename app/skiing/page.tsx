'use client'

import { useEffect, useRef, useState, useMemo, type PointerEvent } from 'react'
import { loadGame, type Mode } from './game'
import { regions, openingRegion, WILD, mountain } from './mountain'
import { useWorlds, Worlds } from './worlds'
import { MAX_SPEED } from './physics'
import { Swipes } from './swipes'
import { Invitation, notice, Passport, StopMenu, usePassport } from './passport'
import { isStop, stamps } from './discoveries'
import './discoveries.css'

const icons = {
  book: (
    <>
      <path d="M6 3h12a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm2 14h8M8 13l3-6 2 3 1-1 2 4Z" />
    </>
  ),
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
  ['Carve / spin', '← →', 'A D'],
  ['Tuck / frontflip', '↑', 'W'],
  ['Brake / backflip', '↓', 'S'],
  ['Jump', 'Space'],
  ['Hold to spin', 'Z'],
  ['Hold to backflip', 'X'],
  ['Safety / mute grab', 'G', 'F'],
  ['Stop at a discovery', 'E'],
  ['Pause', 'Esc', 'P'],
]
const stats = {
  speed: 0,
  distance: 0,
  points: 0,
  carvePoints: 0,
  longestLink: 0,
  area: WILD,
  race: '',
  message: '',
  air: false,
  linedUp: false,
  rhythm: 0,
  switched: false,
  encounter: undefined as ReturnType<typeof notice>,
}
type Game = NonNullable<Awaited<ReturnType<typeof loadGame>>>

export default function Skiing() {
  const canvas = useRef<HTMLCanvasElement>(null)
  const game = useRef<Game | null>(null)
  const swipes = useRef(new Swipes())
  const guides = useRef<HTMLDivElement>(null)
  const worlds = useWorlds()
  const { seed, start, postcard } = worlds
  const album = usePassport()
  const [passport, setPassport] = useState(false)
  const startArea = useMemo(
    () =>
      seed
        ? start
          ? mountain(seed).region(start.x, start.d)
          : openingRegion(seed)
        : WILD,
    [seed, start],
  )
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
      (p, e) => {
        const t = performance.now()
        if (t - last < (p.airborne ? 24 : 65)) return
        last = t
        setHud({
          speed: Math.round(p.speed * 3.6),
          distance: Math.floor(p.distance),
          points: p.points,
          carvePoints: p.carvePoints,
          longestLink: p.longestLink,
          area: p.area,
          race: p.race
            ? p.race.hits +
              '/' +
              p.race.course.gates +
              ' gates · ' +
              (p.race.missed ? 'DNF' : p.race.elapsed.toFixed(1) + 's')
            : '',
          air: p.airborne,
          rhythm: p.moguls.streak,
          switched: p.rotation.switched,
          encounter: e?.stop && (p.fall || p.race) ? undefined : notice(e),
          linedUp: p.airborne && p.rotation.ready && !p.crash,
          message:
            p.crash > 0
              ? 'Wipeout'
              : p.airborne
                ? p.rotation.label || p.airTime.toFixed(1) + 's air'
                : p.popupTime > 0
                  ? p.popup
                  : '',
        })
      },
      controller.signal,
      prepareAudio,
      start,
      postcard,
      album.collect,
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
  }, [seed, start, postcard])

  useEffect(() => {
    if (hud.points > best) {
      setBest(hud.points)
      try {
        localStorage.setItem('fall-line:best', String(hud.points))
      } catch {}
    }
  }, [hud.points, best])
  useEffect(() => {
    if (library || help || passport || mode === 'paused')
      dialog.current?.showModal()
    else dialog.current?.close()
  }, [help, mode, library, passport])

  function change(next: Mode, reset = false) {
    if (!game.current) return
    if (!game.current.mode(next, reset)) return
    if (next === 'playing' && mode === 'visiting')
      setHud((current) => ({ ...current, encounter: undefined }))
    setHelp(false)
    swipes.current = new Swipes()
    guides.current?.removeAttribute('style')
    game.current.audio(!muted)
    setMode(next)
    canvas.current?.focus({ preventScroll: true })
  }
  function selectWorld(
    next?: number,
    spot?: { x: number; d: number },
    first?: typeof postcard,
  ) {
    setLibrary(false)
    setPassport(false)
    if (next === seed && !spot && !start && !postcard) return
    setMode('ready')
    setStatus('loading')
    setHud(stats)
    worlds.visit(next, spot, first)
  }
  function close() {
    if (passport) setPassport(false)
    else if (library) setLibrary(false)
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
        passport ||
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
      if (k === 'KeyE' && (mode === 'playing' || mode === 'visiting')) {
        if (down && !event.repeat) {
          event.preventDefault()
          change(mode === 'playing' ? 'visiting' : 'playing')
        }
        return
      }
      if (k === 'KeyP' || k === 'Escape') {
        if (mode !== 'ready' && down && !event.repeat) {
          event.preventDefault()
          change(mode === 'playing' ? 'paused' : 'playing')
        }
        return
      }
      if (mode === 'visiting') return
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
          'KeyF',
          'KeyG',
        ].includes(k)
      )
        return
      event.preventDefault()
      if (down) pressed.add(k)
      else pressed.delete(k)
      const input = instance.input
      const held = (a: string, b: string) => pressed.has(a) || pressed.has(b)
      if (!swipes.current.steer)
        input.steer =
          Number(held('ArrowRight', 'KeyD')) - Number(held('ArrowLeft', 'KeyA'))
      if (
        down &&
        !event.repeat &&
        ['ArrowLeft', 'ArrowRight', 'KeyA', 'KeyD'].includes(k)
      )
        input.tap = input.steer
      if (!swipes.current.pace)
        input.pace = held('ArrowDown', 'KeyS')
          ? -1
          : Number(held('ArrowUp', 'KeyW'))
      input.spin = pressed.has('KeyZ')
      input.flip = pressed.has('KeyX')
      if (k === 'KeyF' || k === 'KeyG')
        input.grab = pressed.has('KeyF') ? -1 : Number(pressed.has('KeyG'))
      if (k === 'Space' && down && !event.repeat) input.jump = true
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
  }, [mode, help, muted, library, passport])

  function release(e: PointerEvent<HTMLCanvasElement>) {
    if (!game.current) return
    const axis = swipes.current.end(
      e,
      game.current.input,
      e.type === 'pointerup',
    )
    if (axis) guides.current?.style.removeProperty('--' + axis)
  }

  const ready = mode === 'ready'
  const title = passport
    ? 'Ski passport'
    : library
      ? 'World history'
      : help
        ? 'Controls'
        : 'Paused'
  const place = mode === 'visiting' ? game.current?.stop : undefined
  return (
    <main className={'ski ' + mode}>
      <canvas
        tabIndex={-1}
        ref={canvas}
        aria-label="Endless downhill skiing"
        onPointerDown={(e) => {
          if (mode !== 'playing') return
          const el = e.currentTarget
          if (
            swipes.current.start(
              e,
              el.clientWidth,
              el.clientHeight,
              game.current?.airborne ? game.current.input : undefined,
            )
          )
            el.setPointerCapture(e.pointerId)
        }}
        onPointerMove={(e) => {
          if (!game.current) return
          const input = game.current.input
          const axis = swipes.current.move(e, input)
          if (axis)
            guides.current?.style.setProperty('--' + axis, String(input[axis]))
        }}
        onPointerUp={release}
        onPointerCancel={release}
        onLostPointerCapture={release}
      />
      <div className="shade" />
      <div className="tools">
        {ready && (
          <button
            className="passport-button"
            aria-label="Ski passport"
            title="Ski passport"
            onClick={() => setPassport(true)}
          >
            <Icon name="book" />
            <span>Passport</span>
          </button>
        )}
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
        {mode === 'playing' && (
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
            {postcard ? 'Next up · ' + stamps[postcard].name : 'Endless skiing'}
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
            {seed && <Location area={startArea} />}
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
      ) : mode === 'visiting' && place && isStop(place) ? (
        <StopMenu
          id={place}
          pick={(index) => game.current?.order(index)}
          leave={() => change('playing')}
        />
      ) : (
        <>
          {hud.encounter && (
            <Invitation
              key={hud.encounter.id}
              item={hud.encounter}
              enter={() => change('visiting')}
            />
          )}
          <div className="score">
            <Location area={!hud.distance ? startArea : hud.area} />
            <strong>{hud.points.toLocaleString()}</strong> pts
            {hud.switched && <div className="race-time">Switch</div>}
            {hud.rhythm > 0 && (
              <div className="race-time">
                {hud.rhythm} linked {hud.rhythm === 1 ? 'bump' : 'bumps'}
              </div>
            )}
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
            className={
              'callout' +
              (hud.air ? ' airborne' : '') +
              (hud.linedUp ? ' aligned' : '')
            }
            key={hud.air ? 'flight' : hud.message}
          >
            {hud.message}
          </div>
          <div className="swipes" ref={guides} aria-hidden="true">
            <div className="steer">
              <span className="rail">
                <Icon name="left" />
                <i />
                <Icon name="right" />
              </span>
              {hud.air ? 'Spin' : 'Carve'}
            </div>
            <div className="pace">
              <span className="rail">
                <Icon name="left" />
                <i />
                <Icon name="right" />
              </span>
              <span>{hud.air ? 'Front' : 'Tuck'}</span>
              <span>{hud.air ? 'Back' : 'Brake'}</span>
              <small>{hud.air ? 'Hold to grab' : 'Tap to jump'}</small>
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
        className={
          passport
            ? 'library passport'
            : library
              ? 'library'
              : help
                ? 'control-list'
                : ''
        }
        aria-label={title}
      >
        <button className="close" aria-label="Close" onClick={close}>
          <Icon name="close" />
        </button>
        <h2>{title}</h2>
        {passport ? (
          <Passport
            album={album}
            revisit={({ seed, x, d, id }) => selectWorld(seed, { x, d }, id)}
          />
        ) : library ? (
          <Worlds
            worlds={worlds}
            spot={mode === 'paused' ? game.current?.spot : start}
            onLoad={selectWorld}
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
              Slide your left thumb sideways to carve. On the right, swipe up to
              tuck, down to brake or tap to jump. In the air, hold still on the
              right for a safety grab, or on the left for a mute.
            </p>
            <p>
              Switch edges at the gold glint for a kick. Link turns for up to 4×
              points. Go quick in bumps, long on groomers. Hold to slow down.
            </p>
            <p>
              In the air, steer to spin and use up or down to flip. Release on
              green. Land a 180 to ski switch. Another 180 turns you forward.
            </p>
            <p>
              Ease off at the pipe lip to drop back in. Link eight bumps for a
              bonus. Cross Start and pass between the flags to race.
            </p>
            <p>
              Tap Stop or press E for a break. Revisit discoveries in your ski
              passport.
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
              {hud.longestLink > 0 && (
                <>
                  <br />
                  {hud.carvePoints.toLocaleString()} carve pts · Longest streak{' '}
                  {hud.longestLink}
                </>
              )}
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
            <button className="secondary" onClick={() => setPassport(true)}>
              Ski passport · {album.count}/24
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
