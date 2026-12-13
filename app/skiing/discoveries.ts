// Fronts of the stamps. Keep their IDs stable in saved passports and links.
export const places = {
  lodge: {
    name: 'Kettle Peak Lodge',
    hint: 'Pull in for a warm lunch',
    menu: ['Order coffee', 'Order rösti'],
    served: [
      'A flat white and a little square of dark chocolate.',
      'Crisp potatoes, raclette and a sunny-side-up egg.',
    ],
  },
  onsen: {
    name: 'Yuzu Springs',
    hint: 'Join the snow monkeys',
    menu: ['Add citrus', 'Run a duck race'],
    served: [
      'The whole pool smells like winter oranges.',
      'Number three takes the inside line.',
    ],
  },
  pup: {
    name: 'Barrel Patrol',
    hint: 'Meet the off-duty rescue dog',
    menu: ['Play fetch', 'Give a biscuit'],
    served: [
      'One more throw? His shift starts at four.',
      'The best tip of his entire career.',
    ],
  },
  orbit: {
    name: 'Far Side Observatory',
    hint: 'Look through the telescope',
    menu: ['Find Saturn', 'Find the Moon'],
    served: [
      'You can just make out a gap in the rings.',
      'An awful lot of fresh tracks up there.',
    ],
  },
  ice: {
    name: 'The Ice Atelier',
    hint: 'Carve a block of glacier ice',
    menu: ['Carve a swan', 'Carve a dragon'],
    served: [
      'Perfect balance on a paper-thin edge.',
      'Keep well away from open flames.',
    ],
  },
  mail: {
    name: 'Airmail',
    hint: 'Visit the summit post office',
    menu: ['Fly a letter', 'Save postcard'],
    served: [
      'Off to the next valley, wind permitting.',
      'A souvenir of this run.',
    ],
  },
} as const

const company = {
  sofa: { name: 'The Sofa Surfer', hint: 'Room for a yeti and a half' },
  fox: { name: 'The Powder Fox', hint: 'Jump and she’ll follow' },
  penguins: { name: 'Belly Slide Club', hint: 'Five birds. Zero skis.' },
  goat: { name: 'Rocket Ibex', hint: 'Watch the afterburners' },
  ducks: { name: 'The Quack Pack', hint: 'The ducklings follow your turns' },
  crowd: { name: 'The Local Fans', hint: 'A standing ovation in the snow' },
}
const wonders = {
  whale: { name: 'The Snow Whale', hint: 'Look for the spout' },
  balloons: {
    name: 'Balloon Fiesta',
    hint: 'A sunrise launch above the ridge',
  },
  train: {
    name: 'Cloud Nine Express',
    hint: 'The highest railway in the world',
  },
  kites: { name: 'River of Carp', hint: 'Swimming against the wind' },
  aurora: { name: 'Polar Night', hint: 'Lights over the ridge' },
  mill: { name: 'Cuckoo Pass', hint: 'The mountains keep their own time' },
}
const games = {
  pins: { name: 'Snowball Lanes', hint: 'Ski through the headpin' },
  bells: { name: 'The Bell Run', hint: 'Pass under the bells to play them' },
  caps: { name: 'Trampoline Grove', hint: 'Ski onto a red cap to bounce' },
  bubbles: { name: 'Bubble Blizzard', hint: 'Pop the floating bubbles' },
  moon: { name: 'One Small Step', hint: 'Jump in low gravity' },
  prism: { name: 'Prism Powder', hint: 'Link gold turns to paint the snow' },
}

export const stamps = { ...places, ...company, ...wonders, ...games }
export type Stamp = keyof typeof stamps
export type Stop = keyof typeof places
export const ids = Object.keys(stamps) as Stamp[]
export function isStamp(value: unknown): value is Stamp {
  return ids.includes(value as Stamp)
}
export function isStop(id: Stamp): id is Stop {
  return id in places
}

export type Entry = {
  id: Stamp
  seed: number
  area: number
  distance: number
  x: number
  d: number
}
export function postcardURL({ seed, id, x, d }: Entry) {
  return '/skiing?seed=' + seed + '&postcard=' + id + '&at=' + x + ',' + d
}

// Deal one of each kind per quartet so long runs don't clump several
// side trips or several challenges together. Each deck visits all 24.
export function itinerary(
  random: (x: number, d: number, salt: number) => number,
  round: number,
  first?: Stamp,
  last?: Stamp,
) {
  let salt = 0
  const shuffle = <T>(items: T[]) => {
    for (let i = items.length - 1; i > 0; i--) {
      const j = Math.floor((i + 1) * random(round, ++salt, 2481))
      const a = items[i]
      items[i] = items[j]
      items[j] = a
    }
    return items
  }
  const families = [places, company, wonders, games].map((group) =>
    shuffle(Object.keys(group) as Stamp[]),
  )
  const out: Stamp[] = []
  let previous = families.find((group) => last && group.includes(last))
  for (let i = 0; i < families[0].length; i++) {
    shuffle(families)
    if (!i && first) {
      const group = families.find((group) => group.includes(first))!
      families.splice(families.indexOf(group), 1)
      families.unshift(group)
      group.splice(group.indexOf(first), 1)
      group.unshift(first)
    } else if (previous === families[0]) {
      families.push(families.shift()!)
    }
    for (const group of families) out.push(group[i])
    previous = families[families.length - 1]
  }
  return out
}
