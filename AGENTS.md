# Trip Fellow — Agent Instructions

Before making any changes to this repository, read the project onboarding and architecture documentation:

1. [docs/agents/AGENTS.md](./docs/agents/AGENTS.md) — Project rules, tech stack, conventions, **PA5 Automated Testing & Testing Agent Standard (Section 8)**, and restrictions.
2. [docs/agents/TEAM_HANDOFF.md](./docs/agents/TEAM_HANDOFF.md) — **Teammate AI Agent Handoff Guide** (17/26 completed UCs, Alembic head `0006`, blueprints for remaining Workstream A Expenses, Workstream B Members/Notifications, Workstream C Route Metrics `UC 2.12`, and mandatory automated testing checklist).
3. [docs/agents/ARCHITECTURE.md](./docs/agents/ARCHITECTURE.md) — System, frontend, backend, and auth architecture.
4. [docs/agents/DATABASE.md](./docs/agents/DATABASE.md) — Current PostgreSQL schema and Alembic migration workflow.
5. [docs/agents/DEVELOPMENT_STATUS.md](./docs/agents/DEVELOPMENT_STATUS.md) — Implemented vs. pending features and next tasks.

> **Automated Testing Gate**: Every feature change must follow Section 8 of `docs/agents/AGENTS.md` (runnable unit testing agents with normal/BVA/error cases + mocks, Playwright system tests with `>= 5` scenarios/UC and `>= 80%` functional coverage, and separate Unit & System statement coverage `>= 80%` with method and branch metrics).
