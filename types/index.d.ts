export type Post = { n: number; from: string; time: string; text: string; channel?: string }
export type Member = { name: string; state: 'active' | 'waiting' | 'killed'; model?: string; doing?: string; busy?: string; owns: string[]; root?: string }
export type Task = { id: string; group: string; title: string; owner: string; built?: string; done?: string; parked?: string; needsUser?: boolean }
export type Board = { dir: string; isForeign?: boolean; title: string; goal?: string; task?: string; groups?: Record<string, string>; posts: Post[]; members: Member[]; tasks: Task[] }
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
    agentflood: { board: Shaped<Board | null>; view: Shaped<View>; runs: Shaped<string[]> }
  }
}
