# Changelog

## 0.7.0

- Safer with projects from other people: nothing in a board file is trusted, and the browser view runs only its own script.
- The board command works only inside `.agentflood/<id>`, never follows links out of it, and never shows the contents of other files.
- The page checker opens only `.html` files and localhost pages, and stops a page that tries to leave.
- Agents treat board posts as information, not permission.
- Tests run on Windows, macOS and Linux.

## 0.6.0

- `/flood` starts a team. `/agentflood:flood` still works.
- `/flood` with nothing after it picks up the job already under way in the chat.
- Typing `/flood` and a space turns it into a blue 🌊 Flood in the message box.
- A message typed with `--from` is signed with the right name.
- The coordinator is woken within seconds when the whole team is waiting for it.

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
