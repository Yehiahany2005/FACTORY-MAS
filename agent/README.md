# agent/: the agents and the server that runs them

Each folder is one **agent role** (its prompt `*.md`, its code, its tests) or the machinery
around them. The prompts are read by the code at run time: keep their names and places.

| Folder | What it is |
|---|---|
| [server/](server/README.md) | the agent server (`npm run agent`): API, LangGraph orchestrator, pipeline, sandboxes |
| [clarifier/](clarifier/README.md) | Clarifier: description → brief |
| [spec-writer/](spec-writer/README.md) | Spec writer: brief → station spec / line spec |
| [pilot/](pilot/README.md) | Builder: writes the station in an offline Docker sandbox |
| [review/](review/README.md) | Visual reviewer and Fixer |
| `line-builder/` | plain code for a line's files and review criteria |
| `sim/` | simulation crew: Sim modeller, Sim fixer, Sim validator (plain code), Analyst |
| `editor/` | Part editor agent |
| [mock/](mock/README.md) | saved runs every role can replay (Mock) |
| `config/` | model prices; this machine's crew choice (git-ignored) |
| `builds/`, `edits/` | this machine's builds and edits (git-ignored) |

The whole repository: [docs/STRUCTURE.md](../docs/STRUCTURE.md).
