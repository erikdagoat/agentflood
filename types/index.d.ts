export type Post = { n: number; from: string; time: string; text: string; channel?: string }
export type Member = { name: string; state: 'active' | 'waiting' | 'killed'; model?: string; doing?: string }
export type Task = { id: string; group: string; title: string; owner: string; done?: string }
export type Board = { dir: string; title: string; goal?: string; task?: string; groups?: Record<string, string>; posts: Post[]; members: Member[]; tasks: Task[] }
export type View = {
  tab: 'overview' | 'board' | 'members' | 'graph'
  member: string
  query: string
  graph: 'hive' | 'mentions'
  at: number | null
  playing: boolean
  page: number
  open: number
  thread: string
}

declare module 'claude-code' {
  interface PluginState {
    agentflood: { board: Shaped<Board | null>; view: Shaped<View> }
  }
}
