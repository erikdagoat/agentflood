import { expect, test } from 'claude-code/testing'

const PANE = {
  plugin: 'agentflood',
  component: 'Pane',
  requestId: 'agentflood',
  props: { title: 'AgentFlood', isFocused: false, bodyColumns: 80, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
} as const

const names = ['coordinator', ...Array.from({ length: 20 }, (_, i) => `worker-${i + 1}`)]
const board = {
  dir: 'x',
  title: 'big team',
  posts: [
    { n: 1, from: 'coordinator', time: '2026-12-22T10:00:00Z', text: '@all TASK: build <things>' },
    { n: 2, from: 'worker-1', time: '2026-12-22T10:01:00Z', text: '@worker-2 [done] ready' },
  ],
  members: names.map(name => ({ name, state: 'active' })),
  tasks: names.slice(1).map((owner, i) => ({ id: `t${i}`, group: `g${i % 6}`, title: `task ${i}`, owner })),
}

for (const surface of ['desktop', 'terminal'] as const) {
  test(`every tab draws for a team of 21 on the ${surface}`, async ($, on) => {
    // Only the board is faked; the panel's own choices use real state, so presses redraw it.
    on('state.get', ($, e, next) =>
      e.key === 'board' ? { value: { value: { shape: 'board-2', value: board }, version: 1 } } : next(e),
    )

    const ui = await $.ui.mount({ ...PANE, surface })
    expect((await ui.find({ type: 'Text', text: /big team/ }))?.text).toBe('big team')
    const shows = async (text: RegExp) => (await ui.find({ type: 'Text', text })) !== undefined
    // It opens on the graph, then each tab has to put up something only it has.
    if (surface === 'desktop') {
      // An 80-column panel draws the graph at least 600 pixels wide.
      await ui.press({ key: 'mentions' })
      await ui.press({ key: 'hive' })
    }
    await ui.press({ key: 'overview' })
    expect(await shows(/The team/)).toBe(true)
    await ui.press({ key: 'thread-g0' })
    expect(await shows(/task 6/)).toBe(true)
    await ui.press({ key: 'board' })
    expect(await shows(/ready/)).toBe(true)
    await ui.press({ key: 'members' })
    expect(await shows(/Working · 21/)).toBe(true)
    await ui.unmount()
  })
}

test('the graph draws when the app gives no width', async ($, on) => {
  on('state.get', ($, e, next) =>
    e.key === 'board' ? { value: { value: { shape: 'board-2', value: board }, version: 1 } } : next(e),
  )
  const { bodyColumns: _, ...props } = PANE.props
  const ui = await $.ui.mount({ ...PANE, props, surface: 'desktop' } as never)
  expect((await ui.find({ type: 'Svg' })) !== undefined).toBe(true)
  await ui.unmount()
})
