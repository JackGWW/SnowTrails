---
allowed-tools: Bash(git checkout --branch:*), Bash(git add:*), Bash(git status:*), Bash(git push:*), Bash(git commit:*), Bash(git diff:*), Bash(git log:*), Bash(git stash:*), Bash(git reset:*), Bash(git fetch:*), Bash(gh pr create:*), Bash(gh pr view:*), Bash(.claude/scripts/monitor-pr-checks.sh:*), Monitor, AskUserQuestion
description: Commit, push, and open a PR (fast path for developers)
disable-model-invocation: true
---

Follow the conventions in docs/standards/commits.md for commit messages and PR format.

## Output policy

Print only: new branch name (if created), excluded files (if any were filtered out), the PR URL from `gh pr create`, and the script's `DONE:` line. No step-by-step narration ("Stashing…", "Pushing…"), no restating of the PR title/body after creation, no trailing summary.

## Context

- Current git status: !`git status`
- Current git diff (staged and unstaged changes): !`git diff HEAD`
- Current branch: !`git branch --show-current`
- PR status for current branch: !`gh pr view --json number,title,state 2>/dev/null || echo "No PR found"`

## Your task

Based on the above changes:

1. **Determine whether to create a new branch.** Always create a new branch if:
   - You are on `main`, OR
   - The current branch already has an open PR (shown in context above), OR
   - The current branch's PR was already merged (shown in context above), OR
   - The changes are clearly unrelated to the current branch's scope (infer from branch name)

   When creating a new branch:
   - Always branch from **latest `origin/main`** (`git fetch origin main` first). Stash changes, `git checkout -b <new-branch> origin/main`, then pop the stash. This avoids carrying over commits from a previously merged branch.
   - Target `main` as the PR base by default.
   - Only stack on the current branch (branch off it + `--base <current-branch>`) if the changes clearly depend on un-merged work in the current branch (i.e. the branch has an open, **unmerged** PR).

2. **Filter changes to only what belongs in this PR.** Review every changed file in the diff and determine whether it is related to the work on this branch.
   - Only stage files that are clearly related to each other and form a coherent change.
   - If a changed file is clearly unrelated to the other changes (e.g. a seed data tweak alongside a production bug fix), **exclude it** from the commit.
   - If you are unsure whether a file belongs, **ask the user** before proceeding.

3. Create a single commit with an appropriate message (only staging the relevant files by name — never use `git add -A` or `git add .`)
4. Push the branch to origin
5. Create a pull request using `gh pr create`
6. After the PR is created, launch the background CI monitor — its single `DONE:` line is the only CI output you should produce:

   ```
   Monitor(description: "PR #<num> CI/CD checks", command: ".claude/scripts/monitor-pr-checks.sh <pr-number>", timeout_ms: 1800000, persistent: false)
   ```

7. Tool batching: steps 1–5 may be issued in a single message. Step 6 must run **after** `gh pr create` returns (Monitor needs the PR number).
