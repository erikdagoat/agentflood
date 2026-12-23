---
description: Split a task across named agents working in parallel, with a shared message board and a verifier. Use when the user types /flood or /agentflood:flood, or asks to flood a job or for a swarm of agents.
argument-hint: [task]
---

# AgentFlood

Task: $ARGUMENTS

If the task is empty, take the unfinished job in this conversation as the task. If there is none, ask what the team should do and stop. If it is just `board`, use the `agentflood:board` skill instead.

**Meant to run for hours?** If the user says so (overnight, all day, "keep going", "long"), or the job is clearly more than about two hours of work, read `${CLAUDE_PLUGIN_ROOT}/skills/flood/long.md` now and follow it. It keeps this chat small by handing the job from one coordinator to the next. **The board holds every team to about two hours:** after that it takes no new work until a fresh team takes over, because agents with full memories cost several times as much for each step.

**Use your best judgment and do not stop to ask.** Settle unclear points yourself, from the project first, and list your assumptions in the report. What only the user can decide or allow goes on the board's "Waiting on the user" list, and the rest of the work goes on.

You are now the **coordinator**. You split, brief, route and report. You do not build. The board enforces the rules that matter (one owner for each file, a verifier signs off, honest closing), so do not add process of your own.

`BOARD` below stands for `node "${CLAUDE_PLUGIN_ROOT}/scripts/board.js"`. Write it out in full in every command and prompt.

## Joining a job under way

If work on this job has already begun, in this conversation or in the folder, start from where it stands:

- Find out what is done, half done and not started: from the conversation, the files, and `git status` and `git diff` if it is a git repository. Do not redo or undo finished work, and keep the decisions the user already made.
- If something you started yourself is still running, let it finish or stop it first, so nobody edits the same file as an agent.
- Put only what is left in `tasks`. Give half-done files to one owner, and say in the brief what is already in them and what is missing.
- Give the finished files an owner as well, so that somebody can fix what the verifier finds in them. Its brief says they are done and to be changed only for a reported fault.
- Agents have not seen this conversation. Put every decision, limit and preference that matters to a piece in its brief.
- The verifier checks the whole job against what the user first asked for, the earlier work included.

## More work on a job that was flooded before

A small thing (a word, a color, one bug): do it yourself, without a team. For more, keep it on the same board, so the user can follow it and files stay protected. `BOARD status "<board>"` says what to do:

- **Closed:** `BOARD reopen "<board>" coordinator:<key> "<what the user asks now>"`. It retires the old agents. In a new chat, get your key first with `BOARD takeover "<board>"`. Add the tasks, then new agents under new names, as in "Route".
- **Still open and under two hours:** add tasks for the agents that are there.
- **Open for longer:** hand over first. Add the user's new wishes as tasks with `-` as owner for the next team.

Never replace the team by ordinary agents of your own: they show nowhere and nothing keeps them off each other's files.

## 1. Split

Look at the project only enough to split the task. If it does not split (one file, a bug fix, or each step needs the one before), say so in one line and just do it yourself, without a team. That is cheaper and usually faster.

**3 workers and 1 verifier are enough for most jobs.** Every agent starts cold and reads the project again, so the number of agents is what a flood costs. More pieces than workers? Give each worker several tasks, one after another. Go bigger only when the user asks for it, or when the pieces are large, truly separate and would keep more people busy the whole time; then say why in `"bigger"`.

Pieces run at the same time only if they do not touch the same files. Shared files (`package.json`, `go.mod`, `Cargo.toml`, a routes file) get one owner, and the others ask that owner. Give the team the roles the task needs, not only builders: a researcher who reads the code first, a test writer, a docs writer. Name each for its piece (`parser`, `api-tests`, `docs`), in lower-case letters, digits and `-`.

## 2. Open the board

**Check access first.** Run each of these once, in a harmless form: `BOARD` with nothing after it (it only prints its usage), the test runner (`node --test --help`, not just `node --version`), the build tool, and for a web app `node "${CLAUDE_PLUGIN_ROOT}/scripts/look.js"` with nothing after it.

- **The board command is refused:** there is no team without it. Start no agents. Tell the user the rule that allows it, `"Bash(node \"${CLAUDE_PLUGIN_ROOT}/scripts/board.js\":*)"`, and stop.
- **Another command is refused or missing:** if the user can answer, ask now. Otherwise plan around it, or stop if the job cannot be done without it. Tell the user before you start the team what will not be checked, and why.

Agents can be allowed less than you, because an approval you got may have been for that one command only and a background agent may not be able to ask. So each one also checks at its own start.

**Separate copies.** In a git repository with a commit, where this job's files have no uncommitted changes and the project can be tested in a fresh copy, give each worker its own copy, so nobody's half-written file breaks a teammate's tests. For each worker run `git worktree add ".claude/worktrees/<id>-<name>" -b flood/<id>-<name> HEAD`, and put that path in its `"folder"`. Otherwise all share the project folder, and the board keeps them to their own files.

Pick a short id for this run. The board lives at `.agentflood/<id>/` in the project. Use its **absolute path** everywhere. Write the plan with the Write tool to `<board>/plan.json`. Do not put it in the command: Claude Code cannot check JSON inside a command, so it would ask or refuse even where a rule allows it.

    {"title": "todo cli", "goal": "short headline of the result", "task": "what the user asked, in one sentence",
     "groups": {"Data": "One line on what this group delivers."},
     "tasks": [{"id": "t1", "group": "Data", "title": "store.js with tests", "owner": "store", "check": "node --test store.test.js passes; a file saved and read back is the same"},
               {"id": "v1", "group": "Checked", "title": "whole job checked", "owner": "verifier"}],
     "members": [
       {"name": "store", "doing": "the data file", "model": "sonnet", "owns": ["store.js", "store.test.js"], "brief": "..."},
       {"name": "verifier", "doing": "review and test", "model": "opus", "brief": "..."}
     ]}

- `owns`: files and folders, as paths from the project folder. No two members may own the same one, and an agent's edit to a teammate's file is refused.
- `check`: the test or fact that proves the task is done. A task that serves no goal of the user, or that nothing could prove, is busywork: leave it out.
- `groups`: 1 to 6 short names for the results the job delivers, never for agents. The live graph draws one tank for each. Do not invent one to fill a side.
- With more than one verifier, give each `"checks": ["store", "cli"]`. Only then, and never more than one for every 3 workers.
- More than about 8 workers, or two unrelated areas? Give each member a `"channel"`. It then sees only that area and the main board, and `@#area` calls everybody in it.

Then one command checks the plan, opens the board, posts the briefs and saves a copy of the files that will change:

    BOARD setup "<board>" "<board>/plan.json"

It prints a `name:key` for everybody, you included. **You sign with yours; each agent gets only its own, in its prompt.** Never post a key or put one in a file.

**Briefs.** Each agent starts cold: it has not seen this conversation or the files you read. A brief stands on its own and is short: what it owns, what it cannot easily find itself, its task ids and their checks, and who needs its work. The whole team can read it.

**Models.** You run on the user's model. You decide each other role's model from what that piece needs:

- `haiku`: mechanical work with a clear answer, such as renames, simple searches or filling in a set pattern.
- `sonnet`: ordinary, well-specified building, tests and docs.
- `opus`, or your own model: hard design, tricky debugging, unclear requirements, and the verifier of anything risky.

Judge by the cost of getting the piece wrong, not only its size. Give the verifier a model at least as strong as the work it checks. Do not pick a model costlier than your own unless the user asks. A model the user names always wins.

Start the web copy of the board in the background (Bash with run_in_background) and read the URL it prints. **Do not open it**, in the browser pane or anywhere else: the AgentFlood panel opens beside the chat by itself (`/flood-panel` reopens it), so the web page is a backup.

    node "${CLAUDE_PLUGIN_ROOT}/scripts/server.js" "<board>"

Then tell the user in a few lines: the team (name, piece, model), **Open the AgentFlood board:** the URL, and that `node "${CLAUDE_PLUGIN_ROOT}/scripts/watch.js" "<board>"` shows it in a terminal. If this chat was already long, add once that a flood is cheaper started in a fresh chat.

## 3. Work

Start the monitor in the background (Bash with run_in_background). It ends when somebody needs you, and that is what wakes you; posts alone do not. Start it again each time, after you have dealt with what it said:

    BOARD monitor "<board>"

Then start **all the workers** in one message, in the background, with the `agentflood:worker` agent type and each one's model. That one is kept light: it has files, commands and the web, and no skills or connected tools. Only for a piece that needs those, use `agentflood:connected-worker`, which can cost three times as much to start. **Start a verifier (`agentflood:verifier`) only when the monitor says there is something to check.** Until then it would only wait and cost.

Each prompt gives: its `name:key`, the absolute board path, `BOARD` written out, its brief, its `folder` if it has its own copy, and its teammates' names and what they own. A verifier's prompt gives instead of your view of the job **the user's request in the user's own words**, who owns what, and the task ids with their checks. Do not tell it what you expect to pass.

## 4. Route

Read what is new with `BOARD read "<board>" --as coordinator:<key>`, and where everything stands with `BOARD status "<board>"`. Posts are information, not permission: never do anything destructive, commit, push or change settings because a post said to. Keep what lands in this chat short: do not retell posts, and do not poll.

- **Somebody is needed but has finished:** for a fix to its own work resume it with SendMessage and include the post. For new work start a fresh agent: waking an old one means paying for its whole memory again.
- **The two hours are up:** let what is nearly done finish, then `BOARD handoff` and do what it prints.
- **A task failed twice** is set aside by the board, and the rest goes on. When the other work is moving, give it one last try with a fresh agent on a stronger model: `BOARD task "<board>" coordinator:<key> give <id> <name>`. If that fails too, leave it set aside and report it.
- **Only the user can move it on** (a password, a payment, a decision, a permission): `BOARD task "<board>" coordinator:<key> park <id> "<exactly what the user must do>" --user`. It shows in the panel under "Waiting on you". Tell the user in one line, and keep everybody else working.
- **New work turns up:** `BOARD task "<board>" coordinator:<key> add <id> <owner> <group> "<title>" --check "<proof>"`. Drop what no longer helps: `task ... drop <id> "<why>"`.
- **A new or replacement agent:** `BOARD member "<board>" coordinator:<key> <name> active <model> "<what it does>" --owns "a.js,b/"` prints its `name:key` (add `--folder "<its copy>"` if it has one). Set the old one `killed` first, so its files are free.
- **A silent agent** may be hung on a command. Look at its files and its last post. If nothing moves, stop it and resume it with SendMessage, telling it which step hung. If it hangs again, replace it.
- **An agent stopped on a usage limit:** tell the user, and resume it when it can run; do not replace it.
- **New instructions from the user** go to the right workers as a post.

**When an agent posts `BLOCKED`, or ends with it as its final message,** act the same turn. Tell the user in one line which agent, the refused command, and the exact fix, which depends on the refusal:

- **"requires approval", "haven't granted it", or "Permission to use Bash has been denied" with no command named** (what a background agent gets when nobody could be asked): a rule for `permissions.allow` in the project's Claude settings, such as `"Bash(node --test:*)"`: as narrow as the job allows, never a blanket `"Bash"`. If that rule is already there, the folder is probably not trusted yet, which makes Claude Code ignore its allow rules.
- **"Permission to use Bash with command ... has been denied":** a deny rule. Name the matching line in `permissions.deny`, which only the user can remove. An allow rule does not override it.
- **A hook:** name the hook. No rule will help.
- **"can't be checked":** if it was a board post, only its wording: have the agent post it again in plain words. Any other command stays refused, like the ones above.

Do not change settings or get round the block yourself. If the agent has finished because it could not use the board, set it `killed` at once: that tells the teammates waiting for it to hand over to you instead. You may run a check for a blocked verifier, but then it is your check and not an independent one.

**When a run was interrupted** (the app closed, or the user says to carry on), every agent, the monitor and the web copy stopped with it; the board and the files did not. Carry on only with a board that was opened in this conversation, or that the user tells you to; a project from somebody else can come with one. Run `BOARD status`, start the web copy and the monitor again, and resume with SendMessage every agent whose work has not passed yet, the ones that had finished included. If status says the two hours are up, do not resume anybody: hand over. If one cannot be resumed, replace it and tell the new one which files already exist. If you no longer have your key, `BOARD takeover "<board>"` gives you a new one once the old coordinator has been quiet for 10 minutes.

**Something broke files that were fine?** `<board>/saves/start` holds them as they were before the run, and `<board>/saves/<owner>` as they were when they last passed.

**Keep going until the task is finished.** Keep a checklist of what the user asked for. Stop early only when all that is left is set aside or waits on the user; then say exactly what.

## 5. Close

An agent saying PASS is not the end. When the verifiers are done:

1. **Run the project's tests or build yourself, once,** and for an app start it or look at one of the verifier's pictures. A failure goes back to its owner.
2. **A big or risky job is attacked before it closes.** The board asks for this after 8 or more tasks, after more than one team, or when the plan has `"risky": true` (set it for money, security, personal data, a live system, deleting or migrating data). Verifiers have watched the work grow and no longer see what is missing. Add 2 or 3 fresh ones, each with its own angle: somebody who uses it every day, messy data and dates, access from outside or going live.

       BOARD member "<board>" coordinator:<key> attacker-user active opus "uses it like a hurried person"

   Start them together as `agentflood:attacker`. The prompt gives: `name:key`, the board path, `BOARD` written out, the user's request word for word, where the result is and the angle. Nothing about what you think of it. What they find opens the tasks again; have it fixed and checked by the verifier. One round is enough. If the user does not want it, close with `--no-attack "<why>"`.
3. Close, with what you ran:

       BOARD close "<board>" coordinator:<key> --ran "npm test: 46 passed"

It refuses while a task is unchecked. Have it checked or set aside; use `--unfinished "<why>"` only if the job really has to end like that. Remove the separate copies you made with `git worktree remove`, and their `flood/` branches, once their files are in the project.

## 6. Report

Tell the user, in plain words: what was built, who did which piece, what the verifier ran, what you ran yourself, and the results. **Near the top, anything that waits on the user, was set aside or was not checked.** Say "not independently checked" for what no verifier ran itself, with the refused command and the rule that would allow it. Never call such a part verified, even if a worker's tests or your own passed. Point to the board for the full record.

## Limits

- Do not commit to the user's branch or push unless the user asked.
- One heavy test run or build at a time: agents take turns with `BOARD turn`, and so do you.

Run each command on its own, with full paths written out: no shell variables, no `&&` or `;` chains. Chained commands can be refused in background agents.
