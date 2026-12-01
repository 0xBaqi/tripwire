# Apps

Scaffolded on Dec 1 with the official generators, not by hand:

- `apps/web` — `pnpm create next-app@latest web --ts --tailwind --app --eslint`
- `apps/sampler` — `pnpm create cloudflare@latest sampler` (Worker, cron trigger `* * * * *`)
- `apps/keeper` — plain Node + TypeScript, run by `.github/workflows/keeper.yml`
