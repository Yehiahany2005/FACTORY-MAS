# Factory MAS

**Intelligent Multi-Agent Factory Simulation.** Describe a production line in one sentence. Three
crews of AI agents, orchestrated by a LangGraph state machine, ask what matters, write the spec you
approve, build the line in 3D, check their own work, simulate whole shifts, and answer your what-if
questions.

<p align="center">
  <img src="docs/media/printer-line.gif" alt="A production line built by the agents, running in the factory hall" width="860">
</p>

## Why

A factory's 3D model and its simulation are usually built by hand. That takes weeks and
specialists, both have to be rebuilt whenever the line changes, and nobody checks that the two
describe the same line. One call to a language model can't fix that either: a whole line is too
much to get right in one go, and a model's numbers can't be trusted on their own.

Factory MAS splits the job between specialised agents. Each one does one thing and hands a checked
result to the next, and plain code verifies everything that can be verified. You approve the
decisions that matter.

## The crews

| Crew | Members | What it does |
|---|---|---|
| **Spec crew** | Clarifier, Spec writer · *your approval* | Asks only what matters, then writes a station spec (or a line spec plus one per station) that you approve. |
| **Scene crew** | Builder, Visual reviewer, Fixer, Part editor · *automatic checks* | Codes the station in 3D inside a Docker sandbox, tests every rule, judges screenshots like a customer would, and fixes what the review finds. The Part editor changes one clicked part from a sentence. |
| **Simulation crew** | Sim modeller, Sim fixer, Analyst · *Sim validator* | Writes the line's SimPy model and proves it matches the specs and the 3D line. The Analyst turns your questions into experiments and explains the results. |

Members in *italics* are plain code or you, not AI. The crews don't call each other: a **LangGraph
state machine** ([`agent/server/graph.mjs`](agent/server/graph.mjs)) decides which agent runs
next, passes the work along, and keeps a record of every call. The page only shows the work and
sends your decisions.

## Guardrails

- **Agents never invent numbers.** KPIs come from the simulation. The Analyst plans experiments and
  explains the results, and a number check rejects any figure in its report that the results don't
  contain.
- **Plain code checks every step.** The specs are validated against JSON schemas, and the automatic
  checks and the Sim validator run the built station and the model and test them against the spec.
- **Generated code runs in a sandbox.** The Builder, Reviewer and Fixer work in Docker containers,
  never on the host.
- **You stay in the loop.** Nothing is built before you approve the spec. Autopilot is opt-in.
- **Mock mode.** Every agent can replay a saved run for free, so the whole pipeline works without
  Docker or a Claude subscription.

## The pipeline

| Step | What happens |
|---|---|
| **1 · Crew** | Meet the three crews and choose what each agent runs on: a Claude model (Haiku, Sonnet, Opus), or Mock to replay a saved run. |
| **2 · Brief** | Describe the station or line in plain words. The Clarifier asks what's missing. |
| **3 · Documents** | Read the spec the Spec writer wrote, ask for changes, approve it. |
| **4 · Build** | Watch the station being built, checked and reviewed. Open it in the 3D viewer. |
| **5 · Simulation** | KPIs per shift, the bottleneck, breakdown costs, what-ifs paired on the same random seeds, the Analyst, and a 3D replay of a shift. |

## Getting started

You need **Node.js 22** and **Python 3** with SimPy. Docker and a Claude subscription are only
needed for live agents: choose **Mock** in step 1 to run without them.

```sh
npm ci
python3 -m venv sim/.venv && sim/.venv/bin/pip install -r sim/requirements.txt

npm run agent   # terminal 1: the agent server, http://127.0.0.1:5175/agent-api
npm run agent:restart   # instead, when an older agent server still has the port
npm run dev     # terminal 2: the web app (Vite prints the address, usually http://localhost:5173)
```

Open the printed address: it goes straight to the pipeline (`/agent.html#/crew`).

| Address | Page |
|---|---|
| `/agent.html#/crew` … `#/simulation` | the pipeline, step by step |
| `/station.html?scene=<id>` | the 3D viewer for one built station or line |
| `/station.html?station=<id>&t=12&cam=front` | the test address the checks and the reviewer's screenshots use (the clock is held) |

Live agents run Claude Code inside the sandbox on your own subscription. How to set up the sandbox
and its token is in [`agent/pilot/README.md`](agent/pilot/README.md). No key is kept in this repo.

## Checks

```sh
npm run lint            # ESLint
npm test                # Vitest
npm run test:sim        # pytest: the SimPy library and models
npm run build           # production build
npm run verify -- <id>  # open a station headless, screenshot it, run its checks
```

## Built with

Three.js (3D) · Vite · vanilla JavaScript · GSAP (page transitions) · LangGraph.js (orchestration) ·
Claude (the agents) · SimPy (the simulation) · Docker (the sandboxes) · Vitest and pytest.

## Where things are

```
agent.html  station.html  index.html   the pages (index only forwards to agent.html)
src/        the web app: the pipeline UI, the 3D viewer and engine, the stations, the checks
agent/      the agents (one folder per role) and the server that runs them
sim/        the SimPy library (twinsim) and each line's simulation model
scripts/    command-line tools behind the npm scripts
docs/       architecture, planning, change records, media
```

The full map, folder by folder, is in [docs/STRUCTURE.md](docs/STRUCTURE.md). All the
documentation is indexed in [docs/README.md](docs/README.md).

## About

Factory MAS is the final project for the **Intelligent Agents** course at MIU.

Contributing: [CONTRIBUTING.md](CONTRIBUTING.md) · Security: [SECURITY.md](SECURITY.md) ·
Changes: [CHANGELOG.md](CHANGELOG.md)
