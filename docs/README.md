# Factory MAS documentation

Start with the [repository README](../README.md) (what Factory MAS is, how to run it), then
[STRUCTURE.md](STRUCTURE.md) (where everything is).

The project against the course's criteria, line by line: [RUBRIC_CHECK.md](RUBRIC_CHECK.md). Everything measured:
[results/RESULTS.md](../results/RESULTS.md).

## Architecture: how it is designed

| Document | What it covers |
|---|---|
| [architecture/STATION_BUILDER_AGENT.md](architecture/STATION_BUILDER_AGENT.md) | The design record of the multi-agent pipeline: every agent role, the orchestrator, the sandbox, the checks, and the numbered decisions D1–D52 |
| [architecture/DECISIONS_AND_APPROVALS.md](architecture/DECISIONS_AND_APPROVALS.md) | One picture for each decision the agents make, the rule for the best run, and everything that waits for the engineer |
| [architecture/PROJECT_OVERVIEW.md](architecture/PROJECT_OVERVIEW.md) | The project at a glance |
| [architecture/STATIONS_TECHNICAL.md](architecture/STATIONS_TECHNICAL.md) | How the hand-written stations and lines are built |

## Planning

| Document | What it covers |
|---|---|
| [planning/SimPlan.md](planning/SimPlan.md) | The simulation plan, batch by batch (the simulation crew, KPIs, what-ifs, the theatre) |
| [planning/ROADMAP.md](planning/ROADMAP.md) | What comes next |

## Change records

Larger changes, one file each: [changes/](changes/).

- [2026-12-24 · Pipeline only, and a clearer repository](changes/2026-12-24-pipeline-only-and-restructure.md)

## Next to the code

Documentation about one part of the system lives in that part's folder:

| Where | What |
|---|---|
| [agent/README.md](../agent/README.md) | the agents, one folder per role, each with its own README |
| [agent/server/README.md](../agent/server/README.md) | the agent server, its API and the LangGraph orchestrator |
| [src/station/kit/HANDBOOK.md](../src/station/kit/HANDBOOK.md) | the station kit, as the Builder agent reads it |
| [sim/README.md](../sim/README.md) | the SimPy side: library, models, running and testing |
| [sim/FORMAT.md](../sim/FORMAT.md), [sim/KPIS.md](../sim/KPIS.md) | the event-log format; the KPIs and how they are computed |
| [sim/twinsim/HANDBOOK.md](../sim/twinsim/HANDBOOK.md) | the SimPy library, as the Sim modeller reads it |

Local-only notes (not on GitHub) sit in `planning/` and `archive/` too; `.gitignore` lists them.
