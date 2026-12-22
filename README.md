<p align="center">
  <img src="assets/banner.png" alt="AgentFlood: one prompt becomes a team of Claude Code agents that build, talk and check each other's work" width="100%">
</p>

<p align="center">
  <b>Flood the job, not your chat. An agent swarm for Claude Code.</b><br>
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
- **It says what it didn't check.** Anything the verifier could not run is reported as "not independently checked".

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

**Already halfway through something?** Type `/flood` in the same chat. The coordinator works out what is done, keeps your decisions, and gives the team only what is left. `/agentflood:flood` does the same if another plugin uses the short name.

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

1. **Split.** The coordinator divides the job into pieces and gives each file one owner, so agents don't overwrite each other.
2. **Build.** Workers start together, agree on how their parts connect, and test their own work.
3. **Check.** The verifier judges the result against what *you* asked for. For web pages, it opens each one at desktop and phone size and takes screenshots.
4. **Fix.** Faults go straight back to the agent that owns the file.
5. **Report.** You get what was built, what was checked, and anything still open.

<details>
<summary><b>What happens when something goes wrong</b></summary>
<br>

| Problem | What AgentFlood does |
|---|---|
| An agent stops partway | The coordinator resumes it, or starts a new one that picks up its files |
| An agent hangs | It is noticed after about 5 minutes of silence while others wait |
| A command is not allowed | You are told the exact command and what would allow it. The rest of the team keeps working |
| You close the app | Reopen the chat and say "carry on". The board and the files are still there |

The agents are told never to change your permission settings or work around a block.

</details>

## When to use it

| Good fit | Better with plain Claude Code |
|---|---|
| Large jobs with several separate parts | Small jobs, or a single file |
| Speed matters more than usage | You are close to your usage limit |
| You want an independent check | Every step depends on the one before |

**A flood costs more.** Every agent uses its own tokens. In one side-by-side test on a mid-size web app, AgentFlood took 10 minutes against 15 for plain Claude Code, and used about four times the tokens.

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
Yes. Each run prints a local web address and a terminal command that show the same board.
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
```

| Folder | What is in it |
|---|---|
| `skills/` | The coordinator's instructions |
| `agents/` | The worker and verifier |
| `scripts/` | The board, stall monitor, page checker, and web and terminal views |
| `hooks/` | The panel beside the chat |
| `web/` | The browser view |

Changes are listed in the [changelog](CHANGELOG.md).

## Credits

Inspired by the `/swarm` command in Google Antigravity. The critters are original art. This is an independent project, not affiliated with or endorsed by Anthropic or Google.

Released under the [MIT License](LICENSE). If you build on this, a link back to [this page](https://github.com/erikdagoat/agentflood) is appreciated.
