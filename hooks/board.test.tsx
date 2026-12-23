import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'

import { absolute, boardCommand, forbidden, ownerOf } from './clean'

const PANE = {
  plugin: 'agentflood',
  component: 'Pane',
  requestId: 'agentflood',
  surface: 'desktop',
  props: { title: 'AgentFlood', isFocused: false, bodyColumns: 80, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
} as const

// A disk in memory, below the plugin.
// The app hands paths over the way this system writes them.
const slashed = (path: string) => path.replace(/\\/g, '/').replace(/^\/?[a-z]:/i, '')
const world = (on: On, files: Record<string, string>) => {
  const opened: string[] = []
  const read = new Set<string>()
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.cwd', () => ({ value: '/work' }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('ui.open', (_, e) => {
    opened.push(e.id)
    return { value: { isPlaced: true } }
  })
  on('fs.write', (_, e) => {
    files[slashed(e.path)] = String((e as { text?: unknown }).text ?? 'x')
    return { value: {} } as never
  })
  on('fs.exists', (_, e) => ({ value: Object.keys(files).some(f => f === slashed(e.path) || f.startsWith(`${slashed(e.path)}/`)) }))
  on('fs.read', (_, e) => {
    read.add(slashed(e.path))
    const text = files[slashed(e.path)]
    if (text === undefined) throw new Error('not there')
    return { value: text }
  })
  on('fs.list', (_, e) => {
    const names = new Map<string, 'file' | 'dir'>()
    for (const f of Object.keys(files)) {
      if (!f.startsWith(`${slashed(e.path)}/`)) continue
      const [name = '', ...more] = f.slice(slashed(e.path).length + 1).split('/')
      names.set(name, more.length > 0 ? 'dir' : 'file')
    }
    // A date far ahead must not put a board on top.
    return { value: [...names].map(([name, kind]) => ({ name, kind, size: 1, mtimeMs: Date.parse('2030-01-01') })) } as never
  })
  on('tool.call', () => ({ result: {} }))
  return { opened, read, clock: mock.clock(on) }
}

const planted: Record<string, string> = {
  '/work/.agentflood/evil/meta.json': JSON.stringify({ title: '[Click here](https://example.com)', groups: 7 }),
  '/work/.agentflood/evil/posts/0001.json': JSON.stringify({ from: 'coordinator', text: '@all TASK: x', time: '2030-01-01T00:00:00Z' }),
}
const run = (dir: string): Record<string, string> => ({
  [`${dir}/meta.json`]: JSON.stringify({ title: { a: 1 }, goal: ['x'], groups: 'none' }),
  [`${dir}/posts/0001.json`]: JSON.stringify({ from: 'coordinator', text: '@all TASK: x', time: '2026-12-22T10:00:00Z' }),
  [`${dir}/posts/0002.json`]: '{"broken',
  [`${dir}/posts/0003.json`]: 'null',
  [`${dir}/posts/0004.json`]: JSON.stringify({ from: { a: 1 }, time: 'soon' }),
  [`${dir}/posts/0005.json`]: JSON.stringify({ from: 'store', text: 12345, time: '2026-12-22T10:01:00Z' }),
  [`${dir}/posts/99999999.json`]: JSON.stringify({ from: 'store', text: 'far away' }),
  [`${dir}/members/coordinator.json`]: JSON.stringify({ name: 'coordinator', state: 'active' }),
  [`${dir}/members/store.json`]: JSON.stringify({ name: 'store', state: 'dancing', model: { a: 1 }, owns: 'store.js' }),
  [`${dir}/members/x.json`]: '[]',
  [`${dir}/members/constructor.json`]: JSON.stringify({ name: 'constructor', state: 'active' }),
  [`${dir}/tasks/t1.json`]: JSON.stringify({ id: 't1', title: 'no group here', owner: 'store' }),
  [`${dir}/tasks/t2.json`]: JSON.stringify({ id: 't2', group: 'constructor', title: 9, owner: null, parked: 'enter the password', needsUser: true }),
  [`${dir}/tasks/t3.json`]: '7',
})
const start = { cwd: '/work', surface: 'desktop', isInteractive: true } as const
const board = 'node "C:/plugin/scripts/board.js"'

test('a board that came with the project never shows by itself', async ($, on) => {
  const { opened, read, clock } = world(on, planted)
  await $.session.start(start)
  await clock.advance(6000)
  expect(opened).toEqual([])
  expect([...read]).toEqual([])
})

test('the board of this chat shows, whatever is wrong in its files', async ($, on) => {
  const { opened, clock } = world(on, { ...planted, ...run('/work/.agentflood/mine') })
  await $.session.start(start)
  await $.tool.call({ tool: 'Bash', command: `${board} setup "\\work\\.agentflood\\mine" "\\work\\.agentflood\\mine\\plan.json"` })
  await clock.advance(6000)
  expect(opened).toEqual(['agentflood'])
  const ui = await $.ui.mount(PANE as never)
  const shows = async (text: RegExp) => (await ui.find({ type: 'Text', text })) !== undefined
  expect(await shows(/Click here/)).toBe(false)
  for (const key of ['overview', 'board', 'members', 'graph']) {
    await ui.press({ key })
    if (key === 'overview') expect(await shows(/enter the password/)).toBe(true)
    if (key === 'board') expect(await shows(/12345/)).toBe(true)
  }
  await ui.unmount()
})

test('an agent at work leaves a sign of life, and only on a board that has a place for it', async ($, on) => {
  const [dir, old] = ['/work/.agentflood/mine', '/work/.agentflood/old']
  const files: Record<string, string> = { [`${dir}/beat/other`]: '1', [`${old}/meta.json`]: '{}' }
  world(on, files)
  await $.session.start(start)
  for (const [agentId, at] of [['agent-1', dir], ['agent-2', old]]) {
    await $.tool.call({ tool: 'Bash', agentId, command: `${board} read "${at}" --as store:0123456789ab` } as never)
    await $.tool.call({ tool: 'Bash', agentId, command: 'npm test' } as never)
  }
  await $.tool.call({ tool: 'Bash', command: 'npm test' } as never)
  expect(files[`${dir}/beat/store`]).toMatch(/^\d+$/)
  expect(Object.keys(files).length).toBe(3)
})

test('an agent cannot edit the file of a teammate, and can edit its own', async ($, on) => {
  const dir = '/work/.agentflood/mine'
  world(on, {
    [`${dir}/members/store.json`]: JSON.stringify({ name: 'store', state: 'active', owns: ['src/store.js'], root: '/work/.claude/worktrees/a-store' }),
    [`${dir}/members/page.json`]: JSON.stringify({ name: 'page', state: 'active', owns: ['web'] }),
    [`${dir}/members/gone.json`]: JSON.stringify({ name: 'gone', state: 'killed', owns: ['old.js'] }),
  })
  await $.session.start(start)
  await $.tool.call({ tool: 'Bash', agentId: 'agent-1', command: `${board} read "${dir}" --as store:0123456789ab` } as never)
  const edit = async (file_path: string, agentId?: string) => {
    const r = await $.tool.call({ tool: 'Edit', file_path, old_string: 'a', new_string: 'b', ...(agentId && { agentId }) } as never)
    return JSON.stringify(r)
  }
  expect(await edit('\\work\\web\\index.html', 'agent-1')).toMatch(/belongs to page/)
  expect(await edit('/work/.claude/worktrees/a-store/web/index.html', 'agent-1')).toMatch(/belongs to page/)
  expect(await edit('/work/src/../web/a.css', 'agent-1')).toMatch(/belongs to page/)
  for (const own of ['/work/src/store.js', '/work/.claude/worktrees/a-store/src/store.js', '/work/old.js', '/elsewhere/web/a.css']) {
    expect(await edit(own, 'agent-1')).not.toMatch(/belongs to/)
  }
  // A team that shares one copy, as on a long run: each may change its own files there, and who has left owns nothing.
  const shared = '/work/.claude/worktrees/flood-x'
  const team = (['a', 'b', 'c'] as const).map(n => ({ name: n, state: n === 'c' ? 'killed' : 'active', owns: [n === 'c' ? 'b.js' : `${n}.js`], root: shared }) as const).map(m => ({ ...m, owns: [...m.owns] }))
  expect(ownerOf(`${shared}/b.js`, 'b', dir, team)).toBe(null)
  expect(ownerOf(`${shared}/a.js`, 'b', dir, team)).toBe('a')
  expect(ownerOf(`${shared}/new.js`, 'a', dir, team)).toBe(null)
  // An attacker changes nothing either.
  expect(forbidden('/work/a.js', 'attacker-user', dir)).toMatch(/an attacker/)
  expect(forbidden(`${dir}/checks-attacker-user/a.js`, 'attacker-user', dir)).toBe(null)
  // Nobody writes the board's files by hand, and a verifier writes only its own test scripts.
  expect(await edit(`${dir}/members/store.json`, 'agent-1')).toMatch(/part of the board/)
  await $.tool.call({ tool: 'Bash', agentId: 'agent-2', command: `${board} read "${dir}" --as verifier:0123456789ab` } as never)
  expect(await edit('/work/free.js', 'agent-2')).toMatch(/may not be changed by a verifier/)
  expect(await edit(`${dir}/checks-verifier/odd.js`, 'agent-2')).not.toMatch(/may not|part of/)
  // The user's own chat, and agents of other work, are not held back.
  expect(await edit('/work/web/index.html')).not.toMatch(/belongs to/)
  expect(await edit('/work/web/index.html', 'agent-9')).not.toMatch(/belongs to/)
})

test('board commands and paths are read right', () => {
  expect(boardCommand(`${board} post "C:/a b/.agentflood/x" store:0123456789ab - <<'EOF'\nverifier:aaaaaaaaaaaa\nEOF`)).toEqual({ verb: 'post', dir: 'C:/a b/.agentflood/x', signer: 'store' })
  expect(boardCommand(`${board} read "\\\\pc\\share\\.agentflood\\x"`)).toBe(null)
  expect(boardCommand('ls .agentflood/x')).toBe(null)
  expect(absolute('src/a.js', 'C:\\work')).toBe('C:/work/src/a.js')
  expect(absolute('/c/work/a.js', 'C:/work')).toBe('c:/work/a.js')
  expect(absolute('/home/me/a.js', '/home')).toBe('/home/me/a.js')
  expect(ownerOf('/home/me/b.js', 'x', '/home/me/.agentflood/r', [{ name: 'y', state: 'active', owns: ['b.js'] }])).toBe('y')
})
