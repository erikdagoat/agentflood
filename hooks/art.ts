// The drawings: our own pixel critters and the two graphs, as SVG text.
import type { Board, Member, Post } from '../types'

const SHELL: Record<string, string> = { coordinator: '#e8825a', verifier: '#7d93ff', monitor: '#a8a8b0' }
const BODY = ['#d277e8', '#6fcf7f', '#4cc3d0', '#f07a8c', '#e0bd45', '#a08cf0', '#5fb0f5', '#b5d14c', '#f59fc6', '#3fbf9b', '#d99a5b', '#c7a6ff']
const hash = (s: string) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7)
// Handed out in team order, so agents share a color only once the palette runs out.
const given = new Map<string, string>()
export function giveColors(names: string[]): void {
  given.clear()
  names.filter(n => !Object.hasOwn(SHELL, n)).sort().forEach((n, i) => given.set(n, BODY[i % BODY.length] ?? '#a08cf0'))
}
export const color = (n: string) => (Object.hasOwn(SHELL, n) ? SHELL[n] : undefined) ?? given.get(n) ?? BODY[hash(n) % BODY.length] ?? '#a08cf0'
export const esc = (s: string) =>
  s.replace(/[\x00-\x08\x0b-\x1f]/g, ' ').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)
const short = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)

// o outline, b body, l light, d shade, w flap, e eye
const PIXELS = [
  '............rr..', '............ss..', '............ss..', '.....oooooo.ss..',
  '...oollllbbooss.', '..olllbbbbbbbos.', '..olbbbbbbbbdos.', '..obgggbgggdoss',
  '..obgegbgegdos.', 'w.obgggbgggdo.w', 'wwobbbbbbbbbdoww', '..obbbbbbbbddo..',
  '...odbbbbddddo..', '....oodddddoo...', '.....dd...dd....',
]

// One path per color, with neighboring pixels joined, keeps a large team inside the drawing's size limit.
export function critter(name: string, state: Member['state']): string {
  const paths = new Map<string, [number, number, number, number][]>()
  const put = (fill: string, x: number, y: number, w = 1, h = 1): void => {
    const boxes = paths.get(fill) ?? []
    const prev = boxes[boxes.length - 1]
    if (prev && prev[1] === y && prev[3] === h && prev[0] + prev[2] === x) prev[2] += w
    else boxes.push([x, y, w, h])
    paths.set(fill, boxes)
  }
  const body = state === 'killed' ? '#777' : color(name)
  PIXELS.forEach((row, y) =>
    [...row].forEach((ch, x) => {
      if (ch === '.' || (ch === 'w' && state !== 'active')) return
      if (ch === 'o') return put('#15121a', x, y)
      if (ch === 'w') return put(body, x, y)
      if (ch === 'r' || ch === 's') return name === 'coordinator' ? undefined : put(ch === 'r' ? '#ff5d4d' : '#ffc93c', x, y)
      if (ch === 'g') return put('#d8f6ff', x, y)
      put(ch === 'e' ? '#d8f6ff' : body, x, y)
      if (ch === 'l') put('#ffffff66', x, y)
      if (ch === 'd') put('#00000044', x, y)
      if (ch === 'e') put('#0b1520', x, state === 'active' ? y : y + 0.6, 1, state === 'active' ? 2 : 0.4)
    }),
  )
  if (name === 'coordinator') {
    for (const [x, y, w, h] of [[5, 1, 1, 2], [7, 0, 1, 3], [9, 1, 1, 2], [5, 2, 5, 2]] as const)
      put('#f5c542', x, y, w, h)
  }
  return [...paths].map(([fill, boxes]) => `<path fill="${fill}" d="${boxes.map(([x, y, w, h]) => `M${x} ${y}h${w}v${h}h${-w}z`).join('')}"/>`).join('')
}

export const avatar = (name: string, state: Member['state']) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" shape-rendering="crispEdges">${critter(name, state)}</svg>`

const icon = (w: number, h: number, inner: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${inner}</svg>`

// The run's progress as one strip, and as a ring for the task count.
export function strip(width: number, done: number, running: number, total: number): string {
  const part = (n: number) => (width * n) / Math.max(1, total)
  return icon(width, 6, `<clipPath id="r"><rect width="${width}" height="6" rx="3"/></clipPath><g clip-path="url(#r)"><rect width="${width}" height="6" fill="#80808040"/>` +
    `<rect width="${part(done)}" height="6" fill="#3fd6b4"/><rect x="${part(done)}" width="${part(running)}" height="6" fill="#3fb4f0"/></g>`)
}

export const ring = (done: number, total: number) => icon(36, 36,
  `<g fill="none" stroke-width="4" transform="rotate(-90 18 18)"><circle cx="18" cy="18" r="15" stroke="#80808040"/>` +
    `<circle cx="18" cy="18" r="15" stroke="#3fd6b4" pathLength="100" stroke-dasharray="${(100 * done) / Math.max(1, total)} 100"/></g>`)

// A thread's progress: green for done, blue for what is being worked now.
export function bar(done: number, running: number, total: number): string {
  const green = (32 * done) / Math.max(1, total)
  const blue = (32 * running) / Math.max(1, total)
  return icon(32, 6,
    `<rect width="32" height="6" rx="3" fill="#2a2a30"/><rect width="${green}" height="6" rx="3" fill="#3fd6b4"/>` +
      `<rect x="${green}" width="${blue}" height="6" fill="#3fb4f0"/>`)
}

export const spinner = icon(16, 16,
  '<circle cx="8" cy="8" r="6" fill="none" stroke="#3fb4f0" stroke-width="2" stroke-dasharray="26 12">' +
    '<animateTransform attributeName="transform" type="rotate" from="0 8 8" to="360 8 8" dur="1s" repeatCount="indefinite"/></circle>')

export const memberOf = (board: Board, name: string): Member =>
  board.members.find(m => m.name === name) ?? { name, state: 'waiting', owns: [] }

export function mentioned(board: Board, post: Post): string[] {
  const calls = new Set((post.text.match(/@[\w-]+/g) ?? []).map(s => s.slice(1).toLowerCase()))
  const names = board.members.map(m => m.name)
  // An exact name wins over a group: @verifier is not @verifier-2 where somebody is called verifier.
  const group = (n: string) => n.replace(/-\d+$/, '')
  return names.filter(n => n !== post.from && (calls.has('all') || calls.has(n) || (calls.has(group(n)) && !names.includes(group(n)))))
}

// The frame is the part of the canvas that gets drawn; the size sets how big it shows.
export const FRAME = { hive: [74, 28, 572, 636], mentions: [20, 30, 680, 480] } as const
const swell = (x: number, y: number, w: number, h: number, len: number, amp: number) => {
  let d = `M${x} ${y}`
  for (let i = 0; i < Math.ceil(w / len) + 1; i++) d += `q${len / 4} ${-amp} ${len / 2} 0t${len / 2} 0`
  return `${d}V${y + h}H${x}z`
}
const svg = ([x, y, w, h]: readonly [number, number, number, number], inner: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${x} ${y} ${w} ${h}" font-family="system-ui,sans-serif">` +
  `<defs><linearGradient id="sea" x2="0" y2="1"><stop stop-color="#0c2433"/><stop offset="1" stop-color="#050c14"/></linearGradient>` +
  `<linearGradient id="ray" x2="0" y2="1"><stop stop-color="#9fe4ff" stop-opacity=".05"/><stop offset="1" stop-color="#9fe4ff" stop-opacity="0"/></linearGradient>` +
  `<linearGradient id="wet" x2="0" y2="1"><stop stop-color="#2393cf"/><stop offset="1" stop-color="#0d3f66"/></linearGradient>` +
  `<linearGradient id="full" x2="0" y2="1"><stop stop-color="#1c9d94"/><stop offset="1" stop-color="#0c4a57"/></linearGradient>` +
  `<clipPath id="page"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="14"/></clipPath></defs>` +
  `<g clip-path="url(#page)"><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="url(#sea)"/>` +
  [[0.08, 60, 150], [0.36, 40, 120], [0.66, 80, 190]].map(([at, top, low]) => `<path d="M${x + w * at!} ${y}h${top}l${-70 + (low! - top!)} ${h}h${-low!}z" fill="url(#ray)"/>`).join('') + `</g>` +
  `<style>.f{stroke-dasharray:8 4;animation:f .6s linear infinite}@keyframes f{to{stroke-dashoffset:-12}}` +
  `.w{animation:w 5s linear infinite}.v{animation:w 8s linear infinite reverse}@keyframes w{to{transform:translateX(-72px)}}` +
  `.b{animation:b 3s ease-in-out infinite}@keyframes b{50%{transform:translateY(-3px)}}` +
  `.o{animation:o 3.4s ease-in infinite}@keyframes o{0%{transform:translateY(0);opacity:0}15%{opacity:.75}100%{transform:translateY(-58px);opacity:0}}` +
  `@media (prefers-reduced-motion:reduce){*{animation:none!important}}</style>${inner}</svg>`

const sprite = (m: Member, x: number, y: number, size: number, beat = 0) =>
  `<g class="b" style="animation-delay:${-beat * 0.7}s"><g transform="translate(${x - size / 2} ${y - size / 2}) scale(${size / 16})" shape-rendering="crispEdges">${critter(m.name, m.state)}</g></g>`

const line = (a: [number, number], b: [number, number], stroke: string, cls: string, width = 1.5) => {
  const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
  const qx = (a[0] + b[0]) / 2 - ((b[1] - a[1]) / d) * 30
  const qy = (a[1] + b[1]) / 2 + ((b[0] - a[0]) / d) * 30
  return `<path d="M${a[0]} ${a[1]}Q${qx} ${qy} ${b[0]} ${b[1]}" fill="none" stroke="${stroke}" stroke-width="${width}" ${cls}/>` +
    `<circle cx="${b[0]}" cy="${b[1]}" r="3" fill="${stroke}"/>`
}

export function hive(board: Board, at: number | null): string {
  const R = 108
  const H = R * Math.sqrt(3)
  const last = board.posts[(at ?? board.posts.length) - 1]
  const isDone = (t: { done?: string }) => !!t.done && (at === null || (!!last && t.done <= last.time))
  // Built but not checked yet counts for half the water.
  const isBuilt = (t: { built?: string }) => !!t.built && (at === null || (!!last && t.built <= last.time))
  const level = (tasks: Board['tasks']) => tasks.reduce((sum, t) => sum + (isDone(t) ? 1 : isBuilt(t) ? 0.5 : 0), 0)
  const crew = board.members.filter(m => m.name !== 'coordinator' && m.name !== 'monitor')
  const groupOf = (name: string) => {
    const mine = board.tasks.filter(t => t.owner === name)
    return (mine.find(t => !isDone(t)) ?? mine[mine.length - 1])?.group ?? 'Other'
  }
  let groups = [...new Set(board.tasks.map(t => t.group))]
  if (crew.some(m => groupOf(m.name) === 'Other') && !groups.includes('Other')) groups.push('Other')
  if (groups.length > 6) groups = [...groups.filter(g => g !== 'Other').slice(0, 5), 'Other']
  const cellOf = (g: string) => (groups.includes(g) ? g : 'Other')
  // Points start at the top left, so the progress border fills clockwise from the top.
  const hex = (cx: number, cy: number, r: number) =>
    [4, 5, 0, 1, 2, 3].map(i => `${cx + r * Math.cos((i * Math.PI) / 3)},${cy + r * Math.sin((i * Math.PI) / 3)}`).join(' ')
  const text = (x: number, y: number, s: string, size = 11, fill = '#888') =>
    `<text x="${x}" y="${y}" text-anchor="middle" font-size="${size}" fill="${fill}">${esc(s)}</text>`
  // A glass tank. Its water stands for the share of tasks done; a full tank turns seafoam.
  const surface = (cy: number, done: number, total: number) => (total && done === total ? cy - H / 2 - 12 : cy + 46 - (total ? done / total : 0) * 82)
  let tanks = 0
  const cell = (cx: number, cy: number, done: number, total: number, busy: boolean, wet = done) => {
    const id = `t${tanks++}`
    const isFull = total > 0 && done === total
    const top = surface(cy, wet, total)
    const shape = `<polygon points="${hex(cx, cy, R - 9)}" stroke-width="10" stroke-linejoin="round"`
    const bubbles = busy ? [[-46, 0], [18, 1.3], [58, 2.2]].map(([dx, wait]) =>
      `<circle class="o" style="animation-delay:${-wait!}s" cx="${cx + dx!}" cy="${cy + 84}" r="${2 + wait! / 2}" fill="none" stroke="#bfeaff"/>`).join('') : ''
    return `<clipPath id="${id}">${shape}/></clipPath>${shape} fill="#0a1a26" stroke="#0a1a26"/><g clip-path="url(#${id})">` +
      `<g class="v"><path d="${swell(cx - R, top - 4, 2 * R + 72, 200, 72, 5)}" fill="${isFull ? '#1c9d94' : '#2393cf'}" opacity=".45"/></g>` +
      `<g class="w"><path d="${swell(cx - R, top, 2 * R + 72, 200, 72, 6)}" fill="url(#${isFull ? 'full' : 'wet'})"/></g>${bubbles}</g>` +
      `<polygon points="${hex(cx, cy, R - 4)}" fill="none" stroke="${isFull ? '#3fd6b4' : busy ? '#3d7fa8' : '#2a4a5e'}" stroke-width="${isFull ? 2.5 : 1.8}" stroke-linejoin="round"/>` +
      `<path d="M${cx - R + 17} ${cy - 6}L${cx - R / 2 + 5} ${cy - H / 2 + 14}" stroke="#fff" stroke-opacity=".16" stroke-width="4" stroke-linecap="round"/>`
  }
  // Clockwise from the top. Fewer than six groups spread evenly instead of bunching on one side.
  const sides = [[0, -H], [1.5 * R, -H / 2], [1.5 * R, H / 2], [0, H], [-1.5 * R, H / 2], [-1.5 * R, -H / 2]] as const
  const spots = ([[], [0], [0, 3], [0, 2, 4], [1, 2, 4, 5], [0, 1, 2, 4, 5], [0, 1, 2, 3, 4, 5]][groups.length] ?? []).map(i => sides[i])
  const pos = new Map<string, [number, number]>([['coordinator', [360, 315]]])
  let cells = ''
  let bugs = ''
  groups.forEach((g, i) => {
    const cx = 360 + (spots[i]?.[0] ?? 0)
    const cy = 330 + (spots[i]?.[1] ?? 0)
    const tasks = board.tasks.filter(t => cellOf(t.group) === g)
    const done = tasks.filter(isDone).length
    cells += cell(cx, cy, done, tasks.length, tasks.some(t => !isDone(t) && memberOf(board, t.owner).state === 'active'), level(tasks)) + text(cx, cy - H / 2 + 26, short(g, 18), 13, '#eee') +
      (tasks.length ? text(cx, cy - H / 2 + 41, `${done}/${tasks.length}`, 11, '#a9cbdb') : '')
    const here = crew.filter(m => cellOf(groupOf(m.name)) === g)
    here.slice(0, 6).forEach((m, j) => {
      const row = j < 3 ? 0 : 1
      const n = Math.min(3, here.length - row * 3)
      const x = cx + (j - row * 3 - (n - 1) / 2) * 56
      // They ride the water, and stay clear of the title when it is high.
      const y = here.length > 3 ? cy - 12 + row * 54 : done === tasks.length ? cy : Math.max(cy - 12, surface(cy, level(tasks), tasks.length) - 14)
      pos.set(m.name, [x, y])
      const mine = board.tasks.filter(t => t.owner === m.name)
      bugs += sprite(m, x, y, 38, j + i) + text(x, y + 31, short(m.name, 11), 10, '#e6f5fc') +
        (mine.length && mine.every(isDone) ? `<circle cx="${x - 18}" cy="${y - 13}" r="3.5" stroke="#0a1a26" fill="#3fd6b4"/>` : '')
    })
    if (here.length > 6) bugs += text(cx, cy + 92, `+${here.length - 6} more`)
  })
  const done = board.tasks.filter(isDone).length
  cells += cell(360, 330, done, board.tasks.length, false, level(board.tasks)) + text(360, 384, 'Coordinator', 13, '#fff') +
    text(360, 400, `${done} of ${board.tasks.length} checked`, 11, '#d3ecf7')
  bugs += sprite(memberOf(board, 'coordinator'), 360, 322, 56)
  let lines = ''
  const link = (a: string, b: string, stroke: string, cls: string) => {
    const from = pos.get(a)
    const to = pos.get(b)
    if (from && to) lines += line(from, to, stroke, cls)
  }
  if (at === null) {
    for (const m of board.members.filter(one => one.state === 'waiting')) {
      const post = [...board.posts].reverse().find(p => p.from === m.name)
      if (post && !post.text.includes('@all'))
        for (const n of mentioned(board, post))
          if (memberOf(board, n).state === 'active') link(m.name, n, '#e0bd45', 'stroke-dasharray="5 4"')
    }
  }
  if (last) for (const n of mentioned(board, last)) link(last.from, n, '#3fb4f0', 'class="f"')
  const key = [['#3fd6b4', 'checked'], ['#3fb4f0', 'just sent'], ['#e0bd45', 'waiting on']] as const
  const legend = key.map(([fill, label], i) =>
    `<circle cx="${250 + i * 84}" cy="646" r="4" fill="${fill}"/><text x="${259 + i * 84}" y="650" font-size="11" fill="#a9cbdb">${label}</text>`).join('')
  return svg(FRAME.hive, cells + lines + bugs + legend)
}

export function mentions(board: Board, at: number | null): string {
  const shown = board.posts.slice(0, at ?? board.posts.length)
  const edges = new Map<string, number>()
  for (const p of shown) {
    // @all is one note to everyone, not an arrow to each.
    if (p.text.includes('@all')) continue
    for (const n of mentioned(board, p)) edges.set(`${p.from}>${n}`, (edges.get(`${p.from}>${n}`) ?? 0) + 1)
  }
  const pos = new Map<string, [number, number]>()
  board.members.forEach((m, i) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / Math.max(1, board.members.length)
    pos.set(m.name, [360 + 270 * Math.cos(a), 270 + 210 * Math.sin(a)])
  })
  let out = ''
  for (const [key, count] of edges) {
    const [a = '', b = ''] = key.split('>')
    const from = pos.get(a)
    const to = pos.get(b)
    if (from && to) out += line(from, to, '#667', '', Math.min(7, 0.8 + count))
  }
  for (const m of board.members) {
    const [x, y] = pos.get(m.name) ?? [0, 0]
    out += `<rect x="${x - 62}" y="${y - 20}" width="124" height="40" rx="20" fill="#0a1a26" stroke="${color(m.name)}66"/>` +
      sprite(m, x - 40, y, 30) + `<text x="${x - 20}" y="${y + 4}" font-size="12" fill="#ddd">${esc(short(m.name, 12))}</text>`
  }
  return svg(FRAME.mentions, out)
}
