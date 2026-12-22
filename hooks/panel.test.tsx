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
  members: names.map(name => ({ name, state: 'active', owns: [] })),
  tasks: names.slice(1).map((owner, i) => ({ id: `t${i}`, group: `g${i % 6}`, title: `task ${i}`, owner })),
}

for (const surface of ['desktop', 'terminal'] as const) {
  test(`every tab draws for a team of 21 on the ${surface}`, async ($, on) => {
    // Only the board is faked; the panel's own choices use real state, so presses redraw it.
    on('state.get', ($, e, next) =>
      e.key === 'board' ? { value: { value: { shape: 'board-3', value: board }, version: 1 } } : next(e),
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
    e.key === 'board' ? { value: { value: { shape: 'board-3', value: board }, version: 1 } } : next(e),
  )
  const { bodyColumns: _, ...props } = PANE.props
  const ui = await $.ui.mount({ ...PANE, props, surface: 'desktop' } as never)
  expect((await ui.find({ type: 'Svg' })) !== undefined).toBe(true)
  await ui.unmount()
})

test('a wave marks a /flood message and leaves other messages alone', async ($, on) => {
  // Stands in for the app's own drawing of a message.
  on('ui.render', { component: 'UserMessage' }, ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>{e.props.text}</Text>
  })
  const drawn = async (text: string) => {
    const ui = await $.ui.mount({ plugin: 'agentflood', component: 'UserMessage', surface: 'desktop', props: { text, origin: { kind: 'composer' }, isExpanded: true } } as never)
    const has = (await ui.find({ type: 'Text', text: /🌊/ })) !== undefined
    await ui.unmount()
    return has
  }
  expect(await drawn('/flood build a page')).toBe(true)
  expect(await drawn('a flood of emails')).toBe(false)
})

test('typing /flood and a space becomes the wave tag, and other commands stay', async ($, on) => {
  // Stands in for the app's own editing.
  on('prompt.edit', ($, e) => ({ text: e.text.slice(0, e.start) + e.inputText + e.text.slice(e.end), cursor: e.start + e.inputText.length }))
  // The test engine can raise this event, though the types list no such call.
  const { edit } = $.prompt as unknown as { edit: (input: unknown) => Promise<{ text: string; cursor: number }> }
  const type = (text: string, inputText: string) =>
    edit({ origin: { kind: 'composer' }, text, cursor: text.length, start: text.length, end: text.length, inputText })
  const flood = await type('/flood', ' ')
  expect(flood.text).toBe('🌊 Flood ')
  expect(flood.cursor).toBe('🌊 Flood '.length)
  expect((await type('/flood-panel', ' ')).text).toBe('/flood-panel ')
  expect((await type('/floo', 'd')).text).toBe('/flood')
})
