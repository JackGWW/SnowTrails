---
allowed-tools: Bash(git checkout --branch:*), Bash(git add:*), Bash(git status:*), Bash(git push:*), Bash(git commit:*), Bash(git diff:*), Bash(git log:*), Bash(git reset:*), Bash(git fetch:*), Bash(gh pr create:*), Bash(gh pr view:*), Bash(gh pr checks:*), Bash(yarn check:*), AskUserQuestion
description: Commit, push, and open a PR (fast path for developers)
disable-model-invocation: true
---

## Output policy

Print only: new branch name (if created), excluded files (if any were filtered out), the PR URL from `gh pr create`, and the final CI result. No step-by-step narration ("Stashing…", "Pushing…"), no restating of the PR title/body after creation, no trailing summary.

## Context

- Current git status: !`git status`
- Current git diff (staged and unstaged changes): !`git diff HEAD`
- Current branch: !`git branch --show-current`
- PR status for current branch: !`gh pr view --json number,title,state 2>/dev/null || echo "No PR found"`

## Your task

Based on the above changes:

1. **Determine whether to create a new branch.** Always create a new branch if:
   - You are on `master`, OR
   - The current branch already has an open PR (shown in context above), OR
   - The current branch's PR was already merged (shown in context above), OR
   - The changes are clearly unrelated to the current branch's scope (infer from branch name)

   When creating a new branch:
   - Always branch from **latest `origin/master`** (`git fetch origin master` first), so that commits from a previously merged branch aren't carried over. Run `git checkout -b <new-branch> origin/master`, which carries uncommitted changes across. If git refuses because they conflict, stop and tell the user. Never use a bare `git stash`: worktrees share the stash.
   - Target `master` as the PR base by default.
   - Only stack on the current branch (branch off it + `--base <current-branch>`) if the changes clearly depend on un-merged work in the current branch (i.e. the branch has an open, **unmerged** PR).

2. **Filter changes to only what belongs in this PR.** Review every changed file in the diff and determine whether it is related to the work on this branch.
   - Only stage files that are clearly related to each other and form a coherent change.
   - If a changed file is clearly unrelated to the other changes (e.g. a seed data tweak alongside a production bug fix), **exclude it** from the commit.
   - If you are unsure whether a file belongs, **ask the user** before proceeding.

3. Run `yarn check` and fix anything it reports. Then create a single commit with an appropriate message (only staging the relevant files by name — never use `git add -A` or `git add .`)
4. Push the branch to origin
5. Create a pull request using `gh pr create`
6. Run `gh pr checks <pr-number> --watch` in the background and report the result when it finishes.
