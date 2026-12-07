# Contributing

See the [README](README.md#quick-start) for local setup and commands.

## Choose the base branch

Any work involving the landing page starts from `landing` in `Owusu1946/mates`. Open those PRs against `landing`. This includes its design, copy, behaviour, assets, dependencies, build and deployment configuration, even when changes sit outside `apps/web`. Work unrelated to the landing page, including mobile and desktop UI changes, starts from and targets `main`.

If you work from a fork, `origin` is your fork and `upstream` is `Owusu1946/mates`:

```sh
git remote add upstream https://github.com/Owusu1946/mates.git # only if it is missing
git fetch upstream
git switch -c feat/landing-change upstream/landing
```

Make your changes, commit them, then push the feature branch to your fork:

```sh
git push -u origin feat/landing-change
```

Choose `Owusu1946/mates` and `landing` as the PR's base repository and branch. For work targeting `main`, use `upstream/main` when creating the feature branch and choose `main` as the PR base.

## Landing page deployments

The Vercel project uses `apps/web` as its root. Set its production branch to `landing` and enable preview deployments for PRs targeting `landing`. Merging a landing page change into that branch deploys the site.

Vercel may skip a deployment when `apps/web` and its dependencies are unchanged. Documentation-only changes may therefore have no preview.

## Keep PRs focused

Use conventional commit and PR titles, such as `fix(web): keep pricing visible on mobile`. Keep unrelated work in separate PRs, and review your diff against the chosen base branch before opening one.

Follow the [README's checks](README.md#checks) before opening a code PR. For landing page design, use the existing colour tokens and the mates' palette.
