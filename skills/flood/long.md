# Long runs

**Sent here by `handoff`, in the middle of a job?** The board exists and the old team is gone. You are the manager from now on. Do step 1 to 3 under "When a coordinator finishes" below, then start the next batch. If the work is in the project folder itself and not in a separate copy, go on there, and commit only if the user allowed commits; tell them in one line if a lot of work is not committed yet.

For jobs of many hours. One coordinator cannot do that: its memory fills up with old messages and it gets worse. So the work goes in **batches**. Each batch has a fresh coordinator that runs a team for an hour or two, writes a short handoff and finishes. Everything that has to last is on the board and in the files, never in anybody's head.

You, in this chat, are the **manager**. You start one coordinator after another, watch for real progress, and run the final checks. You never read the agents' posts or start workers yourself. That keeps this chat small for days.

`BOARD` stands for `node "${CLAUDE_PLUGIN_ROOT}/scripts/board.js"`, written out in full each time.

## Start

1. Check access as in "Open the board" of `SKILL.md`, once, now. A long run with nobody at the keyboard stops at the first permission nobody can give. Tell the user before you start: which rules it needs, that the computer must stay awake with the app open, and that a run this long can reach the plan's usage limit (it carries on when they say "carry on").
2. **Work in a separate copy,** so nothing live is touched: in a git repository `git worktree add ".claude/worktrees/flood-<id>" -b flood/<id> HEAD`. The user's branch stays as it is, and commits on `flood/<id>` are allowed: they are the saves to go back to. Files that git ignores, such as `.env` with live passwords, do not come along; do not copy them. Without git, tell the user that a long run is much safer with it and offer to start one; if they do not answer, work in the folder and rely on the board's own saves.
3. Write down in `plan.json` the **whole job as you see it now**: the first batch in detail, the rest as larger tasks without an `owner`, which later batches split and give out. List only the first batch's agents as members. Set `"task"` to the user's request in their own words. The board stays in the project's own `.agentflood/<id>/`; Every member gets the copy as its `folder`: the team shares it, and nothing is written in the project itself.
4. `BOARD setup "<board>" "<board>/plan.json"`, then the web copy of the board as in `SKILL.md`.

## Each batch

Start one `agentflood:coordinator` agent in the background, on your own model, with: the absolute board path, `BOARD` written out, `coordinator:<key>`, the user's request word for word, the folder to work in, the batch number, whether it is the last batch, and for the first batch the other `name:key` pairs. Nothing else: it reads the rest from the board.

Start the manager's watch in the background:

    BOARD monitor "<board>" --manager

It stays quiet while files are saved and tasks are built or checked, and ends when nothing real has happened for 45 minutes, however much was posted. Then stop that coordinator and its agents, look at `BOARD status "<board>"` and `git status` in the copy, go back to the last good commit if files are broken (or to `<board>/saves/`), and start a fresh coordinator that is told what hung.

When a coordinator finishes, do only this:

1. `BOARD status "<board>"`. It shows every task, the last handoff and what waits on the user.
2. **Run the tests yourself in the copy.** A PASS on the board does not count here. If they fail, that is the first task of the next batch.
3. If they pass, commit in the copy: `flood <id>: batch <n>`.
4. **Every third batch**, start one fresh `general-purpose` agent with only the user's request and the output of `status`. It answers: which open tasks do not serve the request, what is missing, what is being overdone. Add and drop tasks accordingly (`BOARD task ... add`, `drop`).
5. Tell the user in one or two lines where it stands, and anything new under "Waiting on the user". Do not stop for it.
6. If anything is left that is not set aside or waiting on the user, start the next batch.

If the user gives new instructions, turn them into tasks on the board. The next coordinator sees them; for the running one, send it a message.

## End

When only checked, set-aside and waiting tasks are left, run one last batch: the set-aside tasks on the strongest model you may use, and then the attackers (see "Close" in `SKILL.md`). Then follow "Close" and "Report" in `SKILL.md`: your own test run, `BOARD close`. Leave the result on `flood/<id>` and tell the user how to look at it and how to merge it. Do not merge or push yourself.
