# askorin.app

The Mates landing site (Astro).

- `pnpm dev` runs it locally; `pnpm build` builds it.
- Vercel deploys it from `main`, but skips commits that don't change `apps/web` or its dependencies ("Not affected"). A fix outside this folder that the site needs, such as a repaired `pnpm-lock.yaml`, only goes live with the next change here, or a manual redeploy of the newest commit.
