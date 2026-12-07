# askorin.app

The Mates landing site (Astro).

- `pnpm dev` runs it locally; `pnpm build` builds it.
- Branch from upstream's `landing` for any work involving the landing page, and open PRs against `landing`. See [Contributing](../../CONTRIBUTING.md).
- Set Vercel's production branch to `landing`, with preview deployments enabled for PRs targeting it. Vercel skips commits that don't change `apps/web` or its dependencies ("Not affected"). A fix outside this folder that the site needs, such as a repaired `pnpm-lock.yaml`, only goes live with the next change here, or a manual redeploy of the newest commit.
