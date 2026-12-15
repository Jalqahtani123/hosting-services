# DriftPVP Hosting (Next.js 15, Prisma, Auth.js v5)

- After every code edit run `npm test`; if a test or build fails, fix and re-run until it exits 0 (max 5 attempts). Also run `npx tsc --noEmit`.
- Project rules live in `.claude/skills/driftpvp-rules/SKILL.md`; read it before touching auth, money, ports, DNS, provisioning or permissions.
- Never put model names in commit messages. Do not commit `.env` or secrets. Push only to the working branch and `main`; never force-push.
