# Changelog

## 0.8.2

- An agent whose file was locked for a moment, as happens on Windows, was taken for a new one and got a new key, so its old key stopped working. The board now waits for the file.
- On a slow computer the page checker could open the next step before the browser had stored what the last one saved.

## 0.8.1

From looking back at two real jobs of 6 and 7 hours.

- **Lighter agents.** Workers and verifiers get only the tools they need. In our measurement they start with about 20,000 tokens instead of 57,000, and every step costs less. `connected-worker` is there for the piece that needs your skills or connected tools.
- **Fresh teams, held by the board.** After two hours a team takes no new work until it hands over to a fresh one. Before, this was only asked for, and long chats forgot it.
- **Attackers.** A big or risky job can't close until 2 or 3 fresh agents have tried to break it. What they find opens the tasks again.
- **More work stays on the board.** `reopen` starts a new round on a closed board with a fresh team.
- **Long runs no longer stand still.** A coordinator that was itself an agent waited for each worker to finish before it could do anything else, so the verifier came up to 20 minutes late. All team agents now run side by side.
- **A new chat can go on with a closed board at once,** instead of after 10 minutes.
- **A verifier under a name the board doesn't know is caught when it is added,** not when its verdicts are refused. Each board command shows its options when run alone.
- **Fewer false alarms.** Agents leave a sign of life while they work, "may be hung" waits 15 minutes, and it is said once.

## 0.8.0

Built on a detailed outside review.

**Work you can trust**
- A task is now "built" when its worker says so and "checked" only when a verifier passes it. A FAIL opens it again, and a run can't be closed with unchecked work unless it says so.
- Each file has one owner. Overlapping plans are refused, and so are edits to a teammate's file. In a git project workers can have their own copies.
- Every task names the test that proves it. After two failed checks it is set aside, and the rest goes on.
- The verifier can change nothing in the project. It writes its own test scripts in a folder of its own.
- An agent that was removed stays removed, and its files are free for the next one.
- The coordinator runs the final tests itself, and risky work gets one more look from a fresh reviewer.
- Agents sign with a key, so one can't post as another, and a line break can't fake a second message.
- Files are saved before a run and each time they pass.

**Lighter and longer**
- Three workers and a verifier are the normal size; a bigger team needs a reason. Verifiers start only when there is something to check. Reading the board shows only what is new, and waits are short enough to keep the prompt cache.
- Long runs: a fresh coordinator takes over for each batch, working from the board and a short handoff.
- "Waiting on you" lists what only you can do. Heavy tests take turns. Agents can say they will be quiet for a while, and quiet work that saves files raises no alarm.
- Agents can use your skills and connected tools when the job calls for it.
- `/agentflood:board clean` deletes finished boards.

**Page checker**
- `--do steps.js` clicks and types through a page and reports what it finds.
- Reports missing files, error pages and broken links, follows pages in folders, and lists every page it did not open.
- Fewer false alarms: shortened headings, carousels, canvas pages, the ordinary word "undefined", local servers.
- Blocks everything that isn't on your computer, and leaves no browser or temp folder behind.

**Fixes**
- `post` takes its options in any order and never drops one without saying so.
- Looking at someone else's messages no longer marks them as read.
- One damaged message no longer hides the ones after it, and a file that is locked for a moment no longer loses its details.
- A bad plan is refused as a whole, with everything that is wrong with it.
- `@verifier` no longer wakes `verifier-2`, and capitals don't matter.
- Boards on other computers are refused, the panel shows only boards from your own chat, and the browser view needs the code in its address.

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
