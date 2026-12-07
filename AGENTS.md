# Mates

Mates is a really cool and currently open-source personal AI agent app (desktop, web and mobile) for devs and normies alike. I'd liken it to ChatGPT Dots or Grok Bot but we're trying to be like the T3 Code of 'personalised agents.' Here we refer to each 'agent' as a mate. You can use them individually or group them together.

## File-Folder Layout

We're past that, the codebase itself should serve as the source of truth. Anything that seems to not make sense in code should be questioned.

## Writing and Output

Write your outputs plainly. Use the project's `plain-writing` skill for all your writing: copy, responses, etc. You don't have to stick to it 1:1, just use it as a guide.

## Pull Requests

Use `landing` on upstream (`Owusu1946/mates`) as the base for any work involving the landing page. Create feature branches from `upstream/landing` and target `landing` when opening those PRs. This includes its design, copy, behaviour, assets, dependencies, build and deployment configuration, even when changes sit outside `apps/web`. Work unrelated to the landing page, including mobile and desktop UI changes, continues to target `main`. Vercel uses `landing` for the landing page, with preview deployments for PRs targeting it.

Avoid scope screep, keep pull request scopes isolated as best as you can. When asked to merge pull requests squash them if they have just one commit. Squash pull requests by user with GitHub username matching Owusu1946.

When asked to file a pull request, check whether the pull request already exists for the current branch, make sure to not create a duplicate.

Review the diff against the PR's target branch: `upstream/landing` for any work involving the landing page, or `upstream/main` for other work. Use the matching `origin` branch when no upstream remote is set. Confirm the diff matches the user's goal.

Use conventional commit syntax for pull request titles and commit titles. Assume the pull request title may become the commit message.

Write pull request descriptions by first explaining the problem from the user's prompt, then briefly explain the solution. Do not lead with implementation inventory.

Leave notes when relevant to repo owner and collaborators/maintainers.

If a pull request for a requested change already exists, report it (with URL) and only update when the user explictly requests you do

### Pull Request Writing Guidance

Prefer titles that describe the user-visible or operational impact.

- Avoid: `PF-server: negotiate permessage-deflate on websocket`
- Prefer: `PF-server: cut websocket frame size by 70% with gzipping`

Open descriptions with the user's problem in plain language (refer to `plain-writing` skill), followed by the solution. Keep implementation details secondary.

Use relevant tags for pull requests.
