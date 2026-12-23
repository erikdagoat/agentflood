<p align="center">
  <img src="assets/banner.png" alt="AgentFlood: one prompt becomes a team of Claude Code agents that build, talk and check each other's work" width="100%">
</p>

<p align="center">
  <b>Flood the job. An agent swarm for Claude Code.</b><br>
  One prompt sends in a team of named agents. They split the work, talk on a shared board, and have it checked before you hear "done".<br>
  You watch it all happen beside your chat.
</p>

<p align="center">
  <a href="#install">Install</a> ·
  <a href="#use-it">Use it</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="#when-to-use-it">When to use it</a> ·
  <a href="#questions">Questions</a>
</p>

---

<p align="center">
  <img src="assets/demo.gif" alt="A team of 12 agents building a recipe app, from first message to finished" width="520">
</p>

<p align="center"><sub>A sample run, start to finish. Each tank is a part of the job, and it fills with water as the work gets done.</sub></p>

## Why flood it

- **It works in parallel.** Pieces that don't depend on each other are built at the same time.
- **The agents talk to each other.** They agree on how their parts fit, ask questions and hand work over, without you in the middle.
- **Someone else checks the work.** A separate verifier runs the tests, tries odd inputs, and sends faults back to be fixed.
- **It keeps going.** Stuck, crashed or blocked agents are noticed and dealt with.
- **Fresh eyes at the end.** On a big or risky job, new agents who never saw it being built try to break it before you hear "done".
- **It says what it didn't check.** Anything the verifier could not run is reported as "not independently checked".
- **It can go on for hours.** On a long job, a fresh coordinator takes over every hour or two, so nobody works from a head full of old messages.

## Install

You need [Claude Code](https://claude.com/claude-code) and [Node.js](https://nodejs.org). In Claude Code, run these one at a time:

```
/plugin marketplace add erikdagoat/agentflood
```

```
/plugin install agentflood@agentflood
```

Then restart Claude Code, or run `/reload-plugins`.

## Use it

Describe the job in one message:

```
/flood Build an offline recipe box with recipes, a week planner, a merged shopping list and search
```

The AgentFlood panel opens by itself. You can keep chatting while the team works, and the coordinator passes anything new to the right agent.

| Command | What it does |
|---|---|
| `/flood <job>` | Starts a team on a job. It turns into 🌊 Flood as you type |
| `/flood` | Sends a team at the job already under way in this chat |
| `/flood-panel` | Reopens the live panel |
| `/agentflood:board` | Shows the messages from the latest run |
| `/agentflood:board clean` | Deletes the boards of finished runs |

**Already halfway through something?** Type `/flood` in the same chat. The coordinator works out what is done, keeps your decisions, and gives the team only what is left. `/agentflood:flood` does the same if another plugin uses the short name.

**Want more later?** Just ask in the same chat. A small change is made directly; for more, the same board opens again with a fresh team.

To pick a model for a role, just say so: *"use Opus for the verifier"*. Otherwise the coordinator runs on your model and chooses one for each agent, by how hard its part is.

## The panel

<table>
  <tr>
    <td width="33%"><img src="assets/overview.png" alt="Overview tab"></td>
    <td width="33%"><img src="assets/board.png" alt="Board tab"></td>
    <td width="33%"><img src="assets/members.png" alt="Members tab"></td>
  </tr>
  <tr>
    <td valign="top"><b>Overview</b><br>The goal, what is running now, and how far along each part is.</td>
    <td valign="top"><b>Board</b><br>Every message between the agents. Search it, or follow one agent.</td>
    <td valign="top"><b>Members</b><br>Who is on the team, their model, their job and their progress.</td>
  </tr>
</table>

The **Graph** tab is the tanks shown at the top. Press play to replay the run message by message.

## How it works

```mermaid
flowchart LR
    You([Your prompt]) --> C[Coordinator]
    C -->|splits the job| W1[Worker]
    C --> W2[Worker]
    C --> W3[Worker]
    W1 <--> B[(Shared board)]
    W2 <--> B
    W3 <--> B
    B <-->|checks and faults| V[Verifier]
    V -->|verdict| R([Report])
```

1. **Split.** The coordinator divides the job into tasks. Each has one owner, a list of files only that owner may change, and a test that proves it is done.
2. **Build.** Workers start together, agree on how their parts connect, and test their own work. In a git project each can work in its own copy.
3. **Check.** The verifier starts when there is something to check, and judges it against what *you* asked for. For web pages, it opens each one at desktop and phone size and takes screenshots.
4. **Fix.** Faults go straight back to the agent that owns the file. A task that fails twice is set aside, so one hard part can't hold up the rest.
5. **Attack.** On a big or risky job, two or three fresh agents try to break the result. What they find is fixed and checked again.
6. **Report.** The coordinator runs the final tests itself. Then you get what was built, what was checked, and what is still open or waiting on you.

### What is enforced, and what is only asked

Agents follow instructions well, but not perfectly. So the rules that matter most are held by code:

| Held by code | Only asked of the agents |
|---|---|
| A plan where two agents own the same file is refused | Splitting the job sensibly |
| An agent's edit to a teammate's file is refused | Not changing such a file through the command line |
| Each agent signs with its own key, so none can post as another by accident or by a simple trick | Keeping that key to itself |
| Only a verifier can mark work as checked, and a FAIL opens it again | Checking it thoroughly |
| A team takes no new work after two hours, until a fresh one takes over | Splitting long work into sensible batches |
| A big or risky job can't be closed before somebody new tried to break it, or without saying so | Finding every fault |
| A run can't be closed with unchecked work without saying so | The truth of the final report |
| The page checker can't reach the internet (a page can still call servers on your own computer) | Not sending, buying or deleting anything outside the project |

"Checked" means another agent tested it and found nothing wrong. That is useful, but it is not proof. Look over anything important yourself.

## Long runs

Say how long it may go on:

```
/flood Rebuild the reports section. Keep going overnight
```

Your chat becomes a manager that stays small. It starts one coordinator at a time, each with a fresh team and a clean memory. After an hour or two that coordinator writes a short handoff and stops, and the next one goes on from the board.

- The work happens on a separate branch in a separate folder, saved after every batch that passes the tests.
- The manager runs the tests itself, and restarts a batch when no real progress is made, however much the agents talk.
- What only you can do goes on a **Waiting on you** list in the panel, and the rest carries on.
- Every third batch, a fresh reviewer checks that the open tasks still serve what you asked for.

The computer has to stay awake with the app open, and a long run can reach your plan's usage limit. If it stops, say "carry on". **This is new:** short multi-batch runs have been tested, a full night has not.

<details>
<summary><b>What happens when something goes wrong</b></summary>
<br>

| Problem | What AgentFlood does |
|---|---|
| An agent stops partway | The coordinator resumes it, or starts a new one that picks up its files |
| An agent hangs | It is noticed after about 15 minutes without a sign of life while others wait |
| A task keeps failing | After two tries it is set aside with the reason, and gets one last try on a stronger model |
| Good files get broken | The board keeps a copy from before the run and from each time they passed |
| A command is not allowed | You are told the exact command and what would allow it. The rest of the team keeps working |
| You close the app | Reopen the chat and say "carry on". The board and the files are still there |

The agents are told never to change your permission settings or work around a block.

</details>

## When to use it

| Good fit | Better with plain Claude Code |
|---|---|
| Large jobs with several separate parts | Small jobs, or a single file |
| Work that goes on for hours | You are close to your usage limit |
| You want an independent check | Every step depends on the one before |

**A flood costs more, and on a small job it buys nothing.** We tested that: one small three-part web app, built twice each way from the same prompt and model (Opus), and scored against a list of 61 checks written beforehand.

| | Time | Cost at API prices | Checks passed |
|---|---|---|---|
| Plain Claude Code | 3.8 and 5.6 min | $1.54 and $1.81 | 61 and 61 |
| Plain, told to use 3 subagents and a reviewer | 9.4 and 11.9 min | $4.75 and $4.52 | 61 and 61 |
| AgentFlood | 6.9 and 7.9 min | $4.85 and $4.85 | 61 and 61 |

So for a job this size, just ask Claude. AgentFlood was faster than ordinary subagents at about the same cost, but plain Claude beat both. A flood starts to make sense when a job is too big for one head: many separate parts, hours of work, or work that needs a check by somebody who didn't write it. In a longer trial, six small tools built in two batches, the verifier sent back faults in four of the six before they counted as done. Two runs each is a small test, so take the numbers as a rough guide.

## Questions

<details>
<summary><b>Does it send my code anywhere?</b></summary>
<br>
The plugin adds no accounts, tracking or outside services. The agents are ordinary Claude Code agents, so your code goes where it already goes when you use Claude Code. The board is a folder named <code>.agentflood</code> inside your project, and its web view is served only on your own computer.
</details>

<details>
<summary><b>Why does it ask for permission?</b></summary>
<br>
The agents use the same permissions as the rest of Claude Code. Agents working in the background may not be able to stop and ask, so allow the commands your job needs, such as your test command, before a long run.
</details>

<details>
<summary><b>Can I watch it in a terminal or browser?</b></summary>
<br>
Yes. Each run prints a local web address and a terminal command that show the same board. The address has a code in it, so use all of it.
</details>

<details>
<summary><b>How do I use it safely?</b></summary>
<br>
<ul>
<li>Keep Claude Code's permission prompts on, and allow only the commands a job needs.</li>
<li>Be careful with a project you downloaded. If it came with a <code>.agentflood</code> folder, delete that folder first. AgentFlood shows only boards opened in your own chat, and treats everything in them as untrusted.</li>
<li>Leave automatic updates off for plugins if you want to read changes before they run.</li>
<li>An agent that is allowed to run any command can do anything you can, including editing the board's files. The keys and file owners guard against mistakes and mix-ups, not against a hostile program.</li>
</ul>
To report a security problem privately, use <a href="https://github.com/erikdagoat/agentflood/security/advisories/new">this form</a>.
</details>

<details>
<summary><b>How do I clean up?</b></summary>
<br>
Each run is a folder in <code>.agentflood</code>. <code>/agentflood:board clean</code> deletes the finished ones, and finished ones older than 30 days go by themselves the next time you start a run. They never end up in git.
</details>

<details>
<summary><b>What does the page checker need?</b></summary>
<br>
Node.js 22 or newer, and Chrome or Edge.
</details>

<details>
<summary><b>Which systems does it run on?</b></summary>
<br>
Windows, macOS and Linux. The automatic tests run on all three. Full team runs have only been done on Windows 11 so far, so if something looks off on a Mac or Linux, please <a href="https://github.com/erikdagoat/agentflood/issues">open an issue</a>.
</details>

## For developers

```
claude --plugin-dir /path/to/agentflood    # try a local copy
claude plugin test .                       # panel tests
node --test tests/board.check.js           # board tests
node --test tests/look.check.js            # page checker tests, need Chrome or Edge
```

| Folder | What is in it |
|---|---|
| `skills/` | The coordinator's instructions |
| `agents/` | The workers, the verifier, the attacker, and the coordinator of a long run |
| `scripts/` | The board, stall monitor, page checker, and web and terminal views |
| `hooks/` | The panel beside the chat, and the guard on file owners |
| `web/` | The browser view |

Changes are listed in the [changelog](CHANGELOG.md).

## Credits

Inspired by the `/swarm` command in Google Antigravity. The critters are original art. This is an independent project, not affiliated with or endorsed by Anthropic or Google.

Released under the [MIT License](LICENSE). If you build on this, a link back to [this page](https://github.com/erikdagoat/agentflood) is appreciated.
