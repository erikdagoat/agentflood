// A board can come with a project somebody else made, so nothing in its files is drawn as it stands. Same rules as scripts/lib.js.
import type { Board, Member, Post, Task } from '../types'

type Raw = Record<string, unknown>
const raw = (v: unknown): Raw | null => (v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Raw) : null)
export const text = (v: unknown, most = 20000): string =>
  (v === undefined || v === null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v)).slice(0, most).replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, ' ')
export const name = (v: unknown): string => (typeof v === 'string' ? v : '').replace(/^@/, '').replace(/[^\w-]/g, '').toLowerCase()
const time = (v: unknown): string | undefined => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : undefined)

export function cleanPost(v: unknown, n: number): Post | null {
  const p = raw(v)
  return p && { n, from: name(p.from) || 'unknown', time: time(p.time) ?? new Date(0).toISOString(), text: text(p.text), channel: name(p.channel) || undefined }
}

export function cleanMember(v: unknown): Member | null {
  const m = raw(v)
  if (!m || !name(m.name)) return null
  return {
    name: name(m.name),
    state: m.state === 'active' || m.state === 'killed' ? m.state : 'waiting',
    model: text(m.model, 60) || undefined,
    doing: text(m.doing, 300) || undefined,
    busy: typeof m.busyUntil === 'number' && m.busyUntil > Date.now() ? text(m.busy, 100) || 'busy' : undefined,
    owns: Array.isArray(m.owns) ? m.owns.slice(0, 200).map(o => text(o, 300)) : [],
    root: text(m.root, 500) || undefined,
  }
}

export function cleanTask(v: unknown): Task | null {
  const t = raw(v)
  if (!t || !name(t.id) || t.dropped) return null
  return {
    id: name(t.id),
    owner: name(t.owner),
    group: text(t.group, 80) || 'Other',
    title: text(t.title, 300),
    built: time(t.built),
    done: time(t.done),
    parked: text(t.parked, 500) || undefined,
    needsUser: t.needsUser === true,
  }
}

export function cleanMeta(v: unknown): Pick<Board, 'title' | 'goal' | 'task' | 'groups'> {
  const m = raw(v) ?? {}
  const groups = raw(m.groups)
  return {
    title: text(m.title, 200) || 'AgentFlood',
    goal: text(m.goal, 500) || undefined,
    task: text(m.task, 2000) || undefined,
    groups: groups ? Object.fromEntries(Object.entries(groups).slice(0, 50).map(([k, g]) => [text(k, 80), text(g, 500)])) : undefined,
  }
}

// Only the coordinator closes a board, and work added later opens it again.
export function isClosed(posts: Post[]): boolean {
  const last = posts.filter(p => p.from === 'coordinator' && /^@all (CLOSE|REOPEN)\b/.test(p.text)).pop()
  return !!last && last.text.startsWith('@all CLOSE')
}

// Which board a command is for, and who signed it.
export function boardCommand(command: string): { verb: string; dir: string; signer: string } | null {
  const found = /board\.js["']?\s+(setup|post|read|wait|turn|monitor|status|task|member|handoff|reopen|close)\s+(?:"([^"\n]+)"|'([^'\n]+)'|(\S+))/.exec(command)
  const dir = (found?.[2] ?? found?.[3] ?? found?.[4] ?? '').replace(/\\/g, '/').replace(/\/+$/, '')
  if (!/(^|\/)\.agentflood\/[\w-]+$/.test(dir) || dir.startsWith('//')) return null
  // The signature comes before any message.
  const head = command.slice(found!.index).split('\n')[0] ?? ''
  return { verb: found![1] ?? '', dir, signer: name(/(?:^|\s)["']?([\w-]+):[0-9a-f]{12}["']?(?=\s|$)/i.exec(head)?.[1]) }
}

export function absolute(path: string, cwd: string): string {
  const slashed = path.replace(/\\/g, '/')
  const parts: string[] = []
  for (const part of (/^([a-z]:)?\//i.test(slashed) ? slashed : `${cwd.replace(/\\/g, '/')}/${slashed}`).split('/')) {
    if (part === '..') parts.pop()
    else if (part !== '.' && (part !== '' || parts.length === 0)) parts.push(part)
  }
  return parts.join('/').replace(/^\/([a-z])\//i, '$1:/')
}

// Why somebody may not write a file at all. Nobody writes the board's own files by hand, and a verifier changes nothing in the project.
export function forbidden(file: string, me: string, dir: string): string | null {
  const path = file.toLowerCase()
  const board = `${dir.toLowerCase()}/`
  if (path.startsWith(`${board}checks-`) || path.startsWith(`${board}shots`)) return null
  if (path.startsWith(board)) return `is part of the board, which only its command may change. For scripts of your own use ${dir}/checks-${me}/`
  const role = /^(verifier|attacker)(\d+$|-|$)/.exec(me)?.[1]
  if (role) return `may not be changed by ${role === 'verifier' ? 'a' : 'an'} ${role}. Report the fault to its owner. For test scripts of your own use ${dir}/checks-${me}/`
  return null
}

// The teammate a file belongs to, if it is somebody else's.
export function ownerOf(file: string, me: string, dir: string, members: Member[]): string | null {
  const project = dir.replace(/\/\.agentflood\/[\w-]+$/, '').toLowerCase()
  const path = file.toLowerCase()
  const team = members.filter(m => m.state !== 'killed')
  const others = team.filter(m => m.name !== me)
  // A folder can be the copy of one member or shared by the whole team.
  const roots = team.flatMap(m => (m.root ? [{ who: m.name, at: m.root.replace(/\\/g, '/').toLowerCase() }] : [])).filter(r => path.startsWith(`${r.at}/`))
  const copy = roots.find(r => r.who === me) ?? roots[0]
  if (copy && copy.who !== me) return copy.who
  const base = copy?.at ?? project
  if (!path.startsWith(`${base}/`)) return null
  const rel = path.slice(base.length + 1)
  return others.find(m => m.owns.some(o => rel === o.toLowerCase() || rel.startsWith(`${o.toLowerCase()}/`)))?.name ?? null
}
