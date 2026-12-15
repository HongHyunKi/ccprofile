import { currentProfile, listProfiles, profileEmail } from './profiles.js'

// 9x6 pixels each. Two pixels share one character, so a sprite is 3 lines tall.
const SPRITES = [
  ['#.......#', '##.....##', '#########', '##.###.##', '#########', '.#######.'], // cat
  ['....#....', '.#######.', '##.###.##', '#########', '.#.#.#.#.', '.#######.'], // robot
  ['..#...#..', '..#...#..', '.#######.', '.#.###.#.', '.#######.', '..##.##..'], // bunny
  ['.........', '...###...', '.#######.', '##.###.##', '#########', '#########'], // slime
  ['##.....##', '#########', '##.###.##', '####.####', '#########', '.#######.'], // bear
  ['.##...##.', '##.#.#.##', '#########', '#.......#', '#########', '.##...##.'] // frog
]
// 256-color codes, because macOS Terminal does not always support true color.
const COLORS = [79, 215, 141, 117, 211, 149]

const fancy = Boolean(process.stdout.isTTY) && !process.env.NO_COLOR
const dim = (text: string): string => `\x1b[2m${text}\x1b[0m`

function sprite(index: number): string[] {
  const pixels = SPRITES[index % SPRITES.length]!
  return [0, 2, 4].map((y) =>
    Array.from(pixels[y]!, (top, x) => {
      const bottom = pixels[y + 1]![x]
      if (top === '#') return bottom === '#' ? '█' : '▀'
      return bottom === '#' ? '▄' : ' '
    }).join('')
  )
}

/** Sprite on the left, with the email as the most prominent text. */
function card(name: string, note: string, selected = true): string[] {
  const index = listProfiles().indexOf(name)
  // The color shifts each time the sprites repeat, so 36 accounts look different.
  const color = `\x1b[38;5;${COLORS[(index + Math.floor(index / SPRITES.length)) % COLORS.length]}m`
  const art = sprite(index).map((line) => (selected ? `${color}${line}\x1b[0m` : dim(line)))
  const email = profileEmail(name)
  return [
    `  ${art[0]}`,
    `  ${art[1]}   ${selected ? `\x1b[1m${color}${email}\x1b[0m` : email}`,
    `  ${art[2]}   ${dim(note)}`
  ]
}

const plain = (name: string): string => `${name.padEnd(14)} ${profileEmail(name)}`

export function switched(name: string): string {
  if (!fancy) return `✓ ${plain(name)}`
  return ['', ...card(name, `✓ switched to ${name}`), ''].join('\n')
}

export function list(): string {
  const current = currentProfile()
  return listProfiles()
    .map((name) => `${name === current ? '●' : ' '} ${plain(name)}`)
    .join('\n')
}

/** Lines of the picker. Falls back to one line per account when cards would not fit. */
export function menu(selected: number): string[] {
  const current = currentProfile()
  const names = listProfiles()
  const hint = dim('  ↑↓ move   enter switch   q quit')
  if (!fancy || names.length * 4 + 3 > (process.stdout.rows || 24)) {
    const rows = names.map(
      (name, i) => `${i === selected ? '▶' : ' '} ${name === current ? '●' : ' '} ${plain(name)}`
    )
    return [...rows, fancy ? hint : '  ↑↓ move   enter switch   q quit']
  }
  const cards = names.flatMap((name, i) => {
    const lines = card(name, name === current ? `${name} · active` : name, i === selected)
    lines[1] = `${i === selected ? '▶' : ' '}${lines[1]!.slice(1)}`
    return [...lines, '']
  })
  return ['', ...cards, hint]
}
