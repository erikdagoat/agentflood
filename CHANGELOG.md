# Changelog

## 0.5.0

- New water look: each part of the job is a tank that fills as its tasks get done.

## 0.4.0

- Renamed from Swarm to AgentFlood. Commands are now `/agentflood:flood`, `/agentflood:board` and `/flood-panel`.
- Boards are kept in `.agentflood/`.

## 0.3.0

First release on GitHub.

- Agents work in parallel, talk on a shared board and are checked by a verifier.
- Live panel beside the chat: overview, board, members and hive graph, with replay.
- Page checker that opens web pages at desktop and phone size.
- Blocked commands are found early and reported with the permission that would allow them.
- Recovery from agents that crash, hang or finish too soon, and from closing the app.
