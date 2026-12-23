import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { Board, Member, Post, Task, View } from '../types'
import { absolute, boardCommand, cleanMember, cleanMeta, cleanPost, cleanTask, forbidden, isClosed as closed, ownerOf } from './clean'
import { FRAME, avatar, bar, color, giveColors, hive, ring, spinner, strip, memberOf, mentioned, mentions } from './art'

const PANE = 'agentflood'
const boardAtom = atom({ plugin: 'agentflood', key: 'board' } as const, null as Board | null, { shape: 'board-3' })
// The boards this chat has worked with, the latest last. Any other board in the folder may be somebody else's.
const runsAtom = atom({ plugin: 'agentflood', key: 'runs' } as const, [] as string[], { shape: 'runs-1' })
const viewAtom = atom(
  { plugin: 'agentflood', key: 'view' } as const,
  { tab: 'graph', member: '', query: '', graph: 'hive', at: null, playing: false, page: 0, open: 0, thread: '' } as View,
  { shape: 'view-3' },
)

// What `/flood ` turns into in the prompt box.
const TAG = '🌊 Flood'
const isTagged = (text: string) => text.startsWith(TAG) && /^(\s|$)/.test(text.slice(TAG.length))

export const register: Register = on => {
  // A reload starts these over, which only costs one fresh read.
  const cache = new Map<number, Post>()
  let cached = ''
  let shown = ''
  let pinned = ''
  let opened = ''
  let newest = async () => ''
  let ticks = 0
  // Which agent signed which board, learned from its own board commands.
  const signed = new Map<string, { dir: string; me: string }>()
  // When each agent last left a sign of life.
  const beats = new Map<string, number>()

  on('session.start', async ($, e, next) => {
    const json = async (path: string): Promise<unknown> => {
      try {
        return JSON.parse(await $.fs.read(path))
      } catch {
        return null
      }
    }
    const list = async (path: string) => {
      try {
        return (await $.fs.exists(path)) ? await $.fs.list(path) : []
      } catch {
        return []
      }
    }
    const folder = async <T,>(path: string, clean: (v: unknown) => T | null) =>
      (await Promise.all((await list(path)).filter(f => f.kind === 'file' && f.name.endsWith('.json')).slice(0, 500).map(f => json(`${path}/${f.name}`))))
        .map(clean).filter((x): x is Awaited<T> & T => x !== null)

    // The newest run under .agentflood, by when it last had a post. Only for somebody who asks to see it.
    newest = async () => {
      const root = `${await $.session.cwd()}/.agentflood`
      let best = ''
      let when = 0
      for (const run of await list(root)) {
        if (run.kind !== 'dir') continue
        for (const file of await list(`${root}/${run.name}/posts`)) {
          if (file.mtimeMs > when) {
            when = file.mtimeMs
            best = `${root}/${run.name}`
          }
        }
      }
      return best
    }

    const refresh = async () => {
      const runs = await read($, runsAtom)
      const dir = pinned || runs[runs.length - 1]
      if (!dir) return
      if (dir !== cached) {
        cache.clear()
        cached = dir
      }
      const files = (await list(`${dir}/posts`)).filter(f => f.kind === 'file' && /^\d{1,6}\.json$/.test(f.name)).map(f => parseInt(f.name, 10)).sort((a, b) => a - b).slice(-600)
      for (const n of files) {
        if (cache.has(n)) continue
        const post = cleanPost(await json(`${dir}/posts/${String(n).padStart(4, '0')}.json`), n)
        if (post) cache.set(n, post)
      }
      const members = await folder<Member>(`${dir}/members`, cleanMember)
      members.sort((a, b) => Number(b.name === 'coordinator') - Number(a.name === 'coordinator') || a.name.localeCompare(b.name))
      const tasks = await folder<Task>(`${dir}/tasks`, cleanTask)
      tasks.sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }))
      const board: Board = {
        dir,
        isForeign: !runs.includes(dir),
        ...cleanMeta(await json(`${dir}/meta.json`)),
        posts: [...cache.values()].sort((a, b) => a.n - b.n).slice(-600),
        members,
        tasks,
      }
      const now = JSON.stringify(board)
      // Writing only on change keeps the panel still between posts.
      if (now === shown) return
      const isLive = board.posts.length > 0 && !closed(board.posts)
      shown = now
      await update($, boardAtom, () => board)
      // Open by itself once for each run that is still going.
      if (isLive && opened !== dir) {
        opened = dir
        void $.ui.open({ id: PANE, title: 'AgentFlood' })
      }
    }

    await $.command.register({ name: 'flood', description: 'Send a team of agents at a job, or at the one under way here', argumentHint: '[job]' })
    await $.command.register({ name: 'flood-panel', description: 'Show the team panel (optionally for a board folder)' })
    let busy = false
    $.clock.every(1000, () => {
      if (busy) return
      busy = true
      ticks += 1
      void (async () => {
        const view = await read($, viewAtom)
        if (view.playing) {
          const total = (await read($, boardAtom))?.posts.length ?? 0
          await update($, viewAtom, v =>
            v.at === null || v.at >= total ? { ...v, playing: false } : { ...v, at: v.at + 1 },
          )
        }
        if (ticks % 2 === 0) await refresh()
      })().finally(() => {
        busy = false
      })
    })

    return next(e)
  })

  // Remembers the boards this chat works with, and which agent is who on them.
  on('tool.call', { tool: 'Bash' }, async ($, e, next) => {
    const ran = await next(e)
    const to = ran.deny === undefined && ran.isError !== true ? boardCommand(e.command) : null
    if (!to) return ran
    const dir = absolute(to.dir, await $.session.cwd())
    if (e.agentId && to.signer) signed.set(e.agentId, { dir, me: to.signer })
    const runs = await read($, runsAtom)
    // An agent's own posts do not bring an older run back to the front.
    if (runs.includes(dir) && to.signer) return ran
    // Nor does an agent that only looked at a board.
    if (e.agentId && !['setup', 'monitor'].includes(to.verb)) return ran
    await update($, runsAtom, all => [...all.filter(d => d !== dir), dir].slice(-20))
    return ran
  }).catch(($, e, next) => next(e))

  // A sign of life for each agent, so that quiet work is not taken for a hang. Boards from before 0.8.1 have no place for it.
  on('tool.call', async ($, e, next) => {
    const who = e.agentId ? signed.get(e.agentId) : undefined
    const sign = async () => {
      if (!who || Date.now() - (beats.get(`${who.dir} ${who.me}`) ?? 0) < 20000) return
      beats.set(`${who.dir} ${who.me}`, Date.now())
      try {
        if (await $.fs.exists(`${who.dir}/beat`)) await $.fs.write(`${who.dir}/beat/${who.me}`, String(Date.now()))
      } catch {
        // Only a sign of life. The work goes on without it.
      }
    }
    await sign()
    const ran = await next(e)
    await sign()
    return ran
  }).catch(($, e, next) => next(e))

  // One owner for each file, held by the app and not only by the instructions.
  on('tool.call', { tool: ['Edit', 'Write', 'NotebookEdit'] }, async ($, e, next) => {
    const who = e.agentId ? signed.get(e.agentId) : undefined
    if (!who || who.me === 'coordinator') return next(e)
    const path = e.tool === 'NotebookEdit' ? e.notebook_path : e.file_path
    const file = absolute(path, await $.session.cwd())
    const no = forbidden(file, who.me, who.dir)
    if (no) return { deny: `${path} ${no}` }
    const members: Member[] = []
    for (const f of (await $.fs.exists(`${who.dir}/members`)) ? await $.fs.list(`${who.dir}/members`) : []) {
      if (!f.name.endsWith('.json')) continue
      try {
        const m = cleanMember(JSON.parse(await $.fs.read(`${who.dir}/members/${f.name}`)))
        if (m) members.push(m)
      } catch {
        // Being replaced at this very moment. The others still count.
      }
    }
    const owner = ownerOf(file, who.me, who.dir, members)
    return owner ? { deny: `${path} belongs to ${owner}, so it was not changed. Ask on the board: "@${owner} please change ...", and carry on with your own files.` } : next(e)
  }).catch(($, e, next) => next(e))

  // The short name for the skill. It starts once this command has ended, because a command cannot run another inside itself.
  on('command.run', { command: 'flood' }, async ($, e) => {
    const args = e.args.trim()
    $.clock.after(0, () => void $.command.run({ command: 'agentflood:flood', args }).catch(error => $.ui.toast(`AgentFlood did not start: ${String(error)}`)))
    return { text: args ? '🌊 Flooding the job' : '🌊 Flooding the job under way' }
  })

  // Typing `/flood ` turns into `🌊 Flood ` in the prompt box, and every edit after it keeps the color.
  on('prompt.edit', async ($, e, next) => {
    const box = await next(e)
    const typed = /^\/(?:agentflood:)?flood(?=\s)/.exec(box.text)?.[0]
    const text = typed ? TAG + box.text.slice(typed.length) : box.text
    if (!isTagged(text)) return box
    return {
      ...box,
      text,
      cursor: typed ? Math.max(TAG.length, box.cursor + TAG.length - typed.length) : box.cursor,
      decorations: [...(box.decorations ?? []), { start: 0, end: TAG.length, color: '#3fb4f0', bold: true }],
    }
  })

  // The desktop app's messages arrive as `sdk`, a phone's as `bridge`. The tag is no slash command, so the message itself carries what it stands for. Pictures sent along stay with it.
  on('prompt.submit', ($, e, next) =>
    !e.command && ['composer', 'sdk', 'bridge'].includes(e.origin.kind) && isTagged(e.text)
      ? next({ ...e, context: [...(e.context ?? []), `The user started this message with "${TAG}", the short form of AgentFlood's /flood command. Load the agentflood:flood skill with the Skill tool now, with everything after "${TAG}" as its arguments (none if nothing follows), and follow it.`] })
      : next(e),
  )

  // A wave in front of the person's own /flood line. Only the drawing changes, not the message.
  on('ui.render', { component: 'UserMessage' }, ($, e, next) =>
    /^\/(agentflood:)?flood(\s|$)/.test(e.props.text) ? next({ ...e, props: { ...e.props, text: `🌊 ${e.props.text}` } }) : next(e),
  )

  on('command.run', { command: 'flood-panel' }, async ($, e) => {
    const asked = e.args.trim().replace(/^"|"$/g, '').replace(/\\/g, '/').replace(/\/+$/, '')
    if (asked.startsWith('//')) return { text: 'That board is on another computer, so it was not opened.' }
    pinned = asked || ((await read($, runsAtom)).length ? '' : await newest())
    shown = ''
    const seat = await $.ui.open({ id: PANE, title: 'AgentFlood' })
    // Say what the app answered, so a panel that never shows is not reported as open.
    if (!seat.isPlaced) return { text: `The app did not show the AgentFlood panel: ${seat.reason}` }
    return { text: 'AgentFlood panel opened. It fills in when a team has posted in this folder, or give it a board: /flood-panel <board folder>' }
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const ui = $.ui.resolve(e)
    const { Box, Text, Button } = ui
    const board = await read($, boardAtom)
    const view = await read($, viewAtom)
    if (!board) return <Text dimColor>No team yet. Start one with /flood.</Text>

    giveColors(board.members.map(m => m.name))
    const set = (change: Partial<View>) => () => update($, viewAtom, v => ({ ...v, ...change }))
    const face = (name: string, size: number) =>
      'Svg' in ui ? <ui.Svg source={avatar(name, memberOf(board, name).state)} alt={name} width={size} height={size} /> : null
    const draw = (source: string, alt: string, width: number, height: number) =>
      'Svg' in ui ? <ui.Svg source={source} alt={alt} width={width} height={height} /> : null
    const label = (name: string) => (name === 'coordinator' ? 'Coordinator' : name)
    const clip = (text: string, n: number) => (text.length > n ? `${text.slice(0, n - 1)}…` : text)
    const tint = { Moving: '#3fb4f0', Checking: '#7d93ff', Waiting: '#e0bd45', Done: '#3fd6b4' }
    const stateWord = { active: 'Working', waiting: 'Standing by', killed: 'Retired' }
    const stateTint = { active: tint.Moving, waiting: tint.Waiting, killed: '#888888' }
    // Filled cards, so the panel reads as blocks and not as a stack of outlines.
    const card = { flexDirection: 'column', backgroundColor: 'userMessageBackground', paddingX: 2, paddingY: 1 } as const
    const total = board.posts.length
    const upto = Math.min(view.at ?? total, total)
    const isRunning = (t: Task) => !t.done && !t.built && !t.parked && memberOf(board, t.owner).state === 'active'
    const yours = board.tasks.filter(t => t.needsUser && t.parked && !t.done)
    const doneCount = board.tasks.filter(t => t.done).length
    const runningCount = board.tasks.filter(isRunning).length
    const isClosed = closed(board.posts)
    const wide = Math.round(Math.min(1100, Math.max(240, (e.props.bodyColumns || 80) * 8 - 24)))
    const spent = Math.round((Date.parse(board.posts[total - 1]?.time ?? '') - Date.parse(board.posts[0]?.time ?? '')) / 1000) || 0

    const tabs = (
      <Box flexDirection="row" gap={1} flexWrap="wrap">
        {(['overview', 'board', 'members', 'graph'] as const).map(tab => {
          const name = { overview: 'Overview', board: `Board ${total}`, members: `Members ${board.members.length}`, graph: 'Graph' }[tab]
          return view.tab === tab
            ? <Button key={tab} variant="primary" label={name} onPress={set({ tab })} />
            : <Button key={tab} plain label={name} onPress={set({ tab })} />
        })}
      </Box>
    )

    // Names stand out in their own color, as they do on the graph.
    const said = (text: string) =>
      text.split(/(@[\w-]+)/).map(part => {
        const name = part.slice(1).toLowerCase()
        return part.startsWith('@') && (name === 'all' || board.members.some(m => m.name === name))
          ? <Text bold color={name === 'all' ? tint.Waiting : color(name)}>{part}</Text>
          : part
      })

    const postRow = (p: Post, limit = 600) => {
      const verdict = /@coordinator\b[^\n]{0,40}\bBLOCKED\b/.test(p.text) ? 'Blocked' : /^verifier/.test(p.from) && /\bNOT CHECKED\b/.test(p.text) ? 'Not checked' : /\bFAIL/.test(p.text) ? 'Needs a fix' : /\bPASS\b/.test(p.text) ? 'Passed' : /\[done\]/.test(p.text) ? 'Done' : ''
      const isOpen = view.open === p.n
      const text = p.text.replace(/\s*\[done\]/g, '')
      return (
        <Box flexDirection="row" gap={1}>
          {face(p.from, 30)}
          <Box flexDirection="column" flexGrow={1} flexShrink={1}>
            <Box flexDirection="row" gap={1} justifyContent="space-between">
              <Text>
                <Text bold color={color(p.from)}>{label(p.from)}</Text>
                {p.channel ? <Text dimColor> #{p.channel}</Text> : null}
                {verdict ? <Text bold color={verdict === 'Needs a fix' || verdict === 'Blocked' ? '#e5675f' : verdict === 'Not checked' ? tint.Waiting : tint.Done}>  {verdict}</Text> : null}
              </Text>
              <Text dimColor size="caption">#{p.n} · {new Date(p.time).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</Text>
            </Box>
            <Box {...card} paddingX={1}>
              <Text>{said(isOpen ? text : clip(text, limit))}</Text>
              {text.length > limit ? (
                <Button key={`more-${p.n}`} plain label={isOpen ? 'Show less' : 'Show more'} onPress={set({ open: isOpen ? 0 : p.n })} />
              ) : null}
            </Box>
          </Box>
        </Box>
      )
    }

    let body
    if (view.tab === 'overview') {
      // A member's latest post, without the names it opens with.
      const latest = (name: string) => {
        const post = [...board.posts].reverse().find(p => p.from === name)
        const said = post?.text.replace(/^(\s*@#?[\w-]+[,:]?)+/, '').replace(/\[done\]/g, '').trim()
        return clip(said?.split('\n')[0] || memberOf(board, name).doing || '', 110)
      }
      const running = board.tasks.filter(isRunning)
      const rank = { Moving: 0, Checking: 1, Waiting: 2, Done: 3 }
      const threads = [...new Set(board.tasks.map(t => t.group))]
        .map(group => {
          const tasks = board.tasks.filter(t => t.group === group)
          const now = tasks.find(isRunning)
          const status: 'Moving' | 'Checking' | 'Waiting' | 'Done' = tasks.every(t => t.done) ? 'Done' : now ? 'Moving' : tasks.some(t => t.built && !t.done) ? 'Checking' : 'Waiting'
          return { group, tasks, now, status }
        })
        .sort((a, b) => rank[a.status] - rank[b.status])
      const openThreads = threads.filter(t => t.status !== 'Done').length
      const taskRow = (t: Task) => (
        <Text>
          <Text color={t.done ? tint.Done : t.parked ? '#e5675f' : t.built ? tint.Checking : isRunning(t) ? tint.Moving : tint.Waiting}>{t.done ? '✓' : t.parked ? '‖' : t.built ? '◐' : isRunning(t) ? '●' : '○'}</Text>{' '}
          {t.title} <Text dimColor>{t.owner ? `@${t.owner}` : 'nobody yet'}{t.done ? '' : t.parked ? ` · set aside: ${clip(t.parked, 80)}` : t.built ? ' · being checked' : ''}</Text>
        </Text>
      )
      const toggle = (thread: string) => set({ thread: view.thread === thread ? '' : thread })

      body = (
        <Box flexDirection="column" gap={1}>
          <Box {...card}>
            <Text dimColor size="caption">GOAL</Text>
            <Text bold size="heading">{clip(board.goal ?? board.title, 120)}</Text>
            <Text dimColor>{clip(board.task ?? (board.posts[0]?.text ?? '').replace(/^@all TASK: /, ''), 200)}</Text>
          </Box>

          {yours.length > 0 ? (
            <Box {...card} gap={1}>
              <Text bold>
                <Text color={tint.Waiting}>●</Text> Waiting on you <Text dimColor>{yours.length}</Text>
              </Text>
              {yours.slice(0, 8).map(t => (
                <Box flexDirection="column">
                  <Text bold>{t.title}</Text>
                  <Text>{t.parked}</Text>
                </Box>
              ))}
            </Box>
          ) : null}

          {running.length > 0 ? (
            <Box {...card} gap={1}>
              <Text bold>
                <Text color={tint.Moving}>●</Text> Running <Text dimColor>{running.length}</Text>
              </Text>
              {running.slice(0, 6).map(t => (
                <Box flexDirection="row" gap={1} justifyContent="space-between">
                  <Box flexDirection="row" gap={1} flexShrink={1}>
                    {draw(spinner, 'working', 16, 16)}
                    <Box flexDirection="column" flexShrink={1}>
                      <Text bold>{t.title}</Text>
                      <Text dimColor>{latest(t.owner)}</Text>
                    </Box>
                  </Box>
                  <Box flexDirection="row" gap={1} flexShrink={0}>
                    {face(t.owner, 22)}
                    <Text bold color={color(t.owner)}>{t.owner}</Text>
                  </Box>
                </Box>
              ))}
              {running.length > 6 ? <Text dimColor>and {running.length - 6} more, listed under Threads</Text> : null}
            </Box>
          ) : null}

          <Box {...card}>
            <Box flexDirection="row" justifyContent="space-between" alignItems="center">
              <Box flexDirection="row" gap={1} alignItems="center">
                {draw(ring(doneCount, board.tasks.length), 'tasks done', 36, 36)}
                <Text>
                  <Text bold size="heading">{doneCount} of {board.tasks.length}</Text> tasks checked
                </Text>
              </Box>
              <Button key="all-tasks" plain label={`${openThreads} thread${openThreads === 1 ? '' : 's'} open ${view.thread === '*' ? '⌄' : '›'}`} onPress={toggle('*')} />
            </Box>
            {view.thread === '*' ? <Box flexDirection="column">{board.tasks.map(taskRow)}</Box> : null}
          </Box>

          {threads.length > 0 ? <Text bold>Threads</Text> : null}
          {threads.map(t => {
            const finished = t.tasks.filter(one => one.done).length
            return (
              <Box {...card}>
                <Box flexDirection="row" justifyContent="space-between" gap={1}>
                  <Text>
                    <Text color={tint[t.status]}>●</Text> <Text bold>{t.group}</Text> <Text dimColor>{t.status}</Text>
                  </Text>
                  <Box flexDirection="row" gap={1} alignItems="center">
                    {draw(bar(finished, t.tasks.filter(isRunning).length, t.tasks.length), 'progress', 32, 6)}
                    <Button key={`thread-${t.group}`} plain label={`${finished}/${t.tasks.length} ${view.thread === t.group ? '⌄' : '›'}`} onPress={toggle(t.group)} />
                  </Box>
                </Box>
                <Text dimColor>{clip((board.groups && Object.hasOwn(board.groups, t.group) ? board.groups[t.group] : undefined) ?? t.tasks.map(one => one.title).join(', '), 160)}</Text>
                {t.now ? (
                  <Text>
                    <Text bold>Now</Text> <Text dimColor>{latest(t.now.owner)}</Text>
                  </Text>
                ) : null}
                {view.thread === t.group ? <Box flexDirection="column" marginTop={1}>{t.tasks.map(taskRow)}</Box> : null}
              </Box>
            )
          })}

          <Text bold>The team</Text>
          <Box flexDirection="row" flexWrap="wrap" gap={1}>
            {board.members.map(m => (
              <Box {...card} flexDirection="row" gap={1} alignItems="center" paddingX={1}>
                {face(m.name, 24)}
                <Text bold color={color(m.name)}>{label(m.name)}</Text>
                <Text color={stateTint[m.state]}>●</Text>
              </Box>
            ))}
          </Box>
        </Box>
      )
    } else if (view.tab === 'board') {
      const query = view.query.toLowerCase()
      const posts = board.posts
        .filter(p => !view.member || p.from === view.member || mentioned(board, p).includes(view.member))
        .filter(p => !query || `${p.from} ${p.text}`.toLowerCase().includes(query))
        .reverse()
      // Newest first and a few to a page, so nothing sits out of reach at the bottom.
      const pages = Math.max(1, Math.ceil(posts.length / 8))
      const page = Math.min(view.page, pages - 1)
      const pager =
        pages > 1 ? (
          <Box flexDirection="row" gap={1}>
            <Button key={'newer'} label="‹ Newer" onPress={set({ page: Math.max(0, page - 1) })} />
            <Button key={'older'} label="Older ›" onPress={set({ page: Math.min(pages - 1, page + 1) })} />
            <Text dimColor>
              Page {page + 1} of {pages}
            </Text>
          </Box>
        ) : null
      body = (
        <Box flexDirection="column" gap={1}>
          {'Input' in ui ? (
            <ui.Input key="query" placeholder="Search, then Enter" value={view.query} onSubmit={(query: string) => update($, viewAtom, v => ({ ...v, query, page: 0 }))} />
          ) : null}
          {'Select' in ui ? (
            <ui.Select
              key="member"
              value={view.member}
              options={[{ value: '', label: 'All members' }, ...board.members.map(m => ({ value: m.name, label: m.name }))]}
              onSelect={(member: string) => update($, viewAtom, v => ({ ...v, member, page: 0 }))}
            />
          ) : null}
          {pager}
          {posts.slice(page * 8, page * 8 + 8).map(p => postRow(p, 300))}
        </Box>
      )
    } else if (view.tab === 'members') {
      body = (
        <Box flexDirection="column" gap={1}>
          {(['active', 'waiting', 'killed'] as const).map(state => {
            const here = board.members.filter(m => m.state === state)
            return here.length === 0 ? null : (
              <Box flexDirection="column" gap={1}>
                <Text bold>
                  <Text color={stateTint[state]}>●</Text> {stateWord[state]} · {here.length}
                </Text>
                {here.map(m => {
                  const mine = board.tasks.filter(t => t.owner === m.name)
                  const finished = mine.filter(t => t.done).length
                  return (
                    <Box {...card}>
                      <Box flexDirection="row" gap={1} justifyContent="space-between" alignItems="center">
                        <Box flexDirection="row" gap={1} alignItems="center" flexShrink={1}>
                          {face(m.name, 44)}
                          <Box flexDirection="column" flexShrink={1}>
                            <Text>
                              <Text bold color={color(m.name)}>{label(m.name)}</Text>
                              {m.model ? <Text dimColor size="caption">  {m.model}</Text> : null}
                            </Text>
                            <Text dimColor>{clip(m.busy || m.doing || (m.name === 'coordinator' ? 'splits the work and routes it' : ''), 100)}</Text>
                          </Box>
                        </Box>
                        <Box flexDirection="column" alignItems="flex-end">
                          {mine.length ? (
                            <Box flexDirection="row" gap={1} alignItems="center">
                              {draw(bar(finished, mine.filter(isRunning).length, mine.length), 'progress', 32, 6)}
                              <Text dimColor>{finished}/{mine.length}</Text>
                            </Box>
                          ) : null}
                          <Button key={`m-${m.name}`} plain label="Messages ›" onPress={set({ tab: 'board', member: m.name, page: 0 })} />
                        </Box>
                      </Box>
                    </Box>
                  )
                })}
              </Box>
            )
          })}
        </Box>
      )
    } else {
      const last = board.posts[upto - 1]
      const at = view.at === null ? null : upto
      // Fill the panel's width (a character cell is about 8 pixels), within sensible limits.
      const [, , frameW, frameH] = FRAME[view.graph]
      const width = Math.round(Math.min(640, Math.max(320, (e.props.bodyColumns || 80) * 8 - 24)))
      const height = Math.round((width * frameH) / frameW)
      body = (
        <Box flexDirection="column" gap={1}>
          <Box flexDirection="row" gap={1} flexWrap="wrap" justifyContent="space-between" alignItems="center">
            <Box flexDirection="row" gap={1} alignItems="center">
              {(['hive', 'mentions'] as const).map(graph => {
                const name = graph === 'hive' ? 'Tanks' : 'Mentions'
                return view.graph === graph
                  ? <Button key={graph} variant="secondary" label={name} onPress={set({ graph })} />
                  : <Button key={graph} plain label={name} onPress={set({ graph })} />
              })}
            </Box>
            <Box flexDirection="row" gap={1} alignItems="center">
              <Button key="first" plain label="⏮" onPress={set({ at: 1, playing: false })} />
              <Button key="prev" plain label="‹" onPress={set({ at: Math.max(1, upto - 1), playing: false })} />
              <Button key="play" plain label={view.playing ? '⏸' : '▶'} onPress={set({ playing: !view.playing, at: view.at === null || upto >= total ? 1 : upto })} />
              <Button key="next" plain label="›" onPress={set({ at: Math.min(total, upto + 1), playing: false })} />
              <Text dimColor>{upto} / {total}</Text>
              {view.at === null
                ? <Text color={isClosed ? undefined : tint.Done}>{isClosed ? 'Latest' : '● Live'}</Text>
                : <Button key="live" variant="secondary" label="Latest" onPress={set({ at: null, playing: false })} />}
            </Box>
          </Box>
          {'Svg' in ui ? (
            <ui.Svg source={view.graph === 'hive' ? hive(board, at) : mentions(board, at)} alt="Team graph" width={width} height={height} isInteractive />
          ) : (
            <Box flexDirection="column">
              {board.members.map(m => (
                <Text>
                  {m.state === 'active' ? '●' : '○'} {m.name}
                </Text>
              ))}
            </Box>
          )}
          {last ? postRow(last) : null}
        </Box>
      )
    }

    return (
      <Box flexDirection="column" gap={1}>
        <Box flexDirection="column">
          <Box flexDirection="row" justifyContent="space-between" gap={1}>
            <Text bold size="title">{board.title}{board.isForeign ? <Text dimColor size="caption">  from the folder, not this chat</Text> : null}</Text>
            {isClosed ? <Text dimColor>Finished</Text> : <Text bold color={tint.Done}>● Live</Text>}
          </Box>
          <Text dimColor>
            {doneCount}/{board.tasks.length} checked · {runningCount} running · {board.members.length} agents · {Math.floor(spent / 60)}m {spent % 60}s
          </Text>
        </Box>
        {draw(strip(wide, doneCount, runningCount, board.tasks.length), 'progress', wide, 6)}
        {tabs}
        {body}
      </Box>
    )
  })
}
