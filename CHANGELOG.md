# Changelog

Notable project changes are recorded here.

## Unreleased

- **Factory MAS.** The project is now Factory MAS, *Intelligent Multi-Agent Factory Simulation*,
  with an animated logo (`src/brand/`). The TwinGen and "digital twin" wording is gone from every
  page; the see-through view is now called **Holo**.
- **Pipeline only.** `/` opens the Station Builder. The old 3D app (Machine and Scene tabs, the
  drag-and-drop scene editor, model import) is removed; the new **Station viewer**
  (`station.html`) shows one built station and serves the automatic checks' test address.
- **Restructure.** `src/agent-ui/` → `src/station-builder/` (grouped by step), the 3D plumbing →
  `src/engine/`, the docs → `docs/architecture/`, `docs/planning/`, `docs/changes/`. Map:
  `docs/STRUCTURE.md`. Details: `docs/changes/2026-12-24-pipeline-only-and-restructure.md`.
- Initial changelog setup.
