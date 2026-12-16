# DriftPVP Hosting (Next.js 15, Prisma, Auth.js v5)

- After every code edit run `npm test`; if a test or build fails, fix and re-run until it exits 0 (max 5 attempts). Also run `npx tsc --noEmit`.
- Project rules live in `.claude/skills/driftpvp-rules/SKILL.md`; read it before touching auth, money, ports, DNS, provisioning or permissions.
- Never put model names in commit messages. Do not commit `.env` or secrets. Push only to the working branch and `main`; never force-push.

# Permanent Model, Cost-Saving & Subagent Rules

## 1. Default & `Save usage` Mode (Active Automatically & Whenever User Types `Save usage`)
Unless the user explicitly includes **`No agents`** (or `/no-agents`) in their prompt, follow this exact low-usage, high-rigor workflow on every single task across every repository:
- **Never Escalate to Opus:** Keep the main session on **Sonnet** (`sonnet`). Never spawn Opus subagents unless the user explicitly asks for Opus by name.
- **Cheapest-Model Search & Database Exploration (`Explore` on `haiku`):** Always delegate codebase searches, file discovery, log inspection, and database/schema/query exploration to the `Explore` subagent (`model: haiku`) first instead of reading large numbers of files in the main context.
- **Mandatory 3-Agent Sonnet Pipeline for Any Code, Config, or Database Change:**
  1. **Agent 1 — `builder` (`sonnet`):** Implements the requested changes cleanly.
  2. **Agent 2 — `tester` (`sonnet`):** Writes/updates tests and runs typecheck, test suite, and build checks until exit code 0.
  3. **Agent 3 — `strict-reviewer` (`sonnet`, read-only):** Audits `git diff` and all modified files. If `strict-reviewer` flags any defect, send it back to `builder` and re-run `tester` + `strict-reviewer` until approved with zero defects.
- **Token Discipline:** Pass concise file paths, line numbers, and diffs between agents rather than pasting entire files.

## 2. `No agents` Mode (Whenever User Types `No agents` or `/no-agents`)
- When the user's message contains **`No agents`** (case-insensitive) or `/no-agents`, do **NOT** spawn any subagents (`Explore`, `builder`, `tester`, `strict-reviewer`, or any `Agent` tool call are strictly prohibited for that turn).
- Perform all searching, editing, test verification, and self-review directly in the single active conversation thread on the current model.
