---
allowed-tools: Read, Edit, Write, Glob, Grep, Bash(gh api:*), Bash(gh pr view:*), Bash(gh pr checks:*), Bash(gh run view:*), Bash(gh run watch:*), Bash(git diff:*), Bash(git log:*), Bash(git status:*), Bash(git branch:*), Bash(git fetch:*), Bash(git merge:*), Bash(git rev-parse:*), Bash(git add:*), Bash(git commit:*), Bash(git push:*), Bash(git rm:*), Bash(cd website && npm run check:*), Bash(cd app && yarn check:*), Bash(.claude/scripts/monitor-pr-checks.sh:*), Bash(ls:*), Bash(rm:*), Monitor
description: Monitor a PR until CI/CD passes and code reviews are addressed — fix issues in a loop
---

## Input

Arguments: $ARGUMENTS

If a PR number is provided, use it. Otherwise auto-detect from the current branch.

## Output policy

Per round, output exactly:

1. The script's `DONE:` line (or `TIMEOUT:` if the monitor times out).
2. A list of `[fix] path:line — what` or `[skip] path:line — reason` lines for review items processed this round.
3. The commit subject after `git push` (if a commit was made).

If the loop hits a state requiring user action, output a single `BLOCKED:` line that **always includes the PR URL** (and a follow-up line with details if needed) and stop. The first iteration may also print the PR number/URL once after Step 1.

No round headers ("Round N starting…"), no narration of file reads/edits, no re-pasting of review comment text, no PR URL re-prints after the first iteration unless `BLOCKED:`. Suppress local-check output unless it fails — then show only the failing block.

## Overview

You are babysitting a pull request to green. This is a loop:

1. Wait for CI/CD checks to finish
2. Collect Claude code review comments
3. Fix real issues from reviews and failing checks
4. Push fixes
5. Repeat until the PR is fully green with no outstanding review items

## Step 1: Identify the PR

Also get the repo owner/name for API calls:

```bash
gh pr view --json number,headRefName,baseRefName,url -q '{number, headRefName, baseRefName, url}'
gh repo view --json nameWithOwner -q .nameWithOwner
```

If no PR is found, tell the user and stop. Print the PR number and URL.

Record the head commit timestamp as the cutoff for reviews in the first iteration:

```bash
git log -1 --format=%aI
```

## Step 2: Resolve merge state and wait for CI/CD checks

### 2a. Pre-flight: ensure the PR is mergeable

Before launching the monitor, check merge state — a `CONFLICTING` PR can silently suppress workflow triggers, leaving the monitor to time out with no signal:

```bash
gh pr view <pr-number> --json mergeable,baseRefName -q '{mergeable, baseRefName}'
```

`mergeable` values: `MERGEABLE`, `CONFLICTING`, `UNKNOWN` (still computing — wait 10s and re-query).

If `CONFLICTING`, try to auto-resolve:
1. `git fetch origin <baseRefName> && git merge origin/<baseRefName>` from the worktree root.
2. If merge succeeds with no conflicts → push the merge commit and continue to 2b.
3. If conflicts arise, only auto-resolve when **all** conflicts are trivially obvious (e.g. duplicate `.gitignore` entries differing only in form, formatting-only diffs, version bumps that don't overlap your changes). For each such file, pick the side that matches surrounding style or — if the changes are the same intent — keep your branch's version. Then commit the merge and push.
4. If any conflict requires human judgment (overlapping logic, schema, copy changes), abort: `git merge --abort`, then **stop the loop** with this exact one-line surface:

   ```
   BLOCKED: PR #<n> needs manual merge — <pr-url>
   Conflicts: <comma-list of paths>
   ```

   Do not proceed to 2b. The user resolves and re-runs the command.

### 2b. Wait for CI/CD checks to complete

Launch the background CI monitor:

```
Monitor(description: "PR #<num> CI/CD checks (round <n>)", command: ".claude/scripts/monitor-pr-checks.sh <pr-number>", timeout_ms: 1800000, persistent: false)
```

The script emits a single `DONE: PR #<n> — ...` line when all checks reach a terminal state (or `TIMEOUT:` on stderr — re-run the monitor once if so). That line names the failed checks; trust it and pass them straight to Step 4a. Don't re-query `gh pr checks` for an overview — for failures, query it once with `--json name,state,link` to extract run IDs (per Step 4a), then call `gh run view --log-failed` only for the specific failures you need to inspect. Duplicate check names (e.g. `unit-integration` from old + new runs) are de-duped by the script.

**Stuck-CI fallback**: if the monitor returns `DONE:` but the resulting check count is suspiciously low (e.g. only Vercel checks landed and `claude-review` is missing despite no path filter excluding the diff), verify expected workflows actually ran for the new HEAD SHA:

```bash
gh api "repos/{owner}/{repo}/actions/runs?head_sha=$(git rev-parse HEAD)" --jq '.workflow_runs | length'
```

If `0` and Actions is healthy on other PRs (check `gh api "repos/{owner}/{repo}/actions/runs?per_page=3"`), the `synchronize` webhook is likely stuck for this PR — usually a side-effect of a `CONFLICTING` state that has since been resolved but not yet recomputed. Re-run 2a; if still healthy after that, surface:

```
BLOCKED: PR #<n> CI did not trigger for <short-sha> — <pr-url>
```

and stop.

## Step 3: Collect Claude code review comments

Fetch all Claude bot review comments on the PR:

```bash
gh api "repos/{owner}/{repo}/issues/{pr_number}/comments" \
  --jq '[.[] | select(.user.login == "claude[bot]" or .user.login == "claude-code[bot]")]'
```

Also fetch inline review comments from bots:

```bash
gh api "repos/{owner}/{repo}/pulls/{pr_number}/comments" \
  --jq '[.[] | select(.user.type == "Bot")]'
```

Only process reviews posted **after** the most recent fix commit you've pushed in this session (or after the head commit if this is the first iteration). Track which reviews you've already processed by their `id` to avoid re-fixing the same items.

Parse each review for actionable items. Claude reviews typically use:
- Numbered lists with severity labels (HIGH, MEDIUM, LOW)
- File/line references and GitHub code links
- "Fix this" links with descriptions
- Tables showing previous findings and their resolution status
- "Minor observations (no action required)" sections — skip these

Extract for each actionable item:
1. Description of the issue
2. File and line references
3. Severity (HIGH/MEDIUM/LOW)

**Deduplication**: Claude typically posts two reviews per push (Code Review + Security Review). Issues flagged in both should be deduplicated — fix once.

## Step 4: Evaluate and fix issues

You have two categories of issues to fix:

### 4a. Failing CI/CD checks

For each failing check:
1. Get the run ID from `gh pr checks <pr-number> --json name,state,link` — the link contains the run ID
2. Get the failure logs: `gh run view <run-id> --log-failed`
3. Identify what failed (type error, lint error, test failure, build error, migration error)
4. Read the relevant files and fix the issue
5. Keep fixes minimal and targeted — only fix what the error points to

**Common CI failures in this project:**
- Missing columns in `website/src/types/database.ts` — update the generated types
- Missing fields in `website/tests/fixtures/` — add defaults for new columns
- `let` instead of `const` — ESLint `prefer-const` rule
- pg_cron unavailable in CI — wrap `cron.schedule()` in `IF EXISTS` check

### 4b. Code review findings

For each review item:
1. Read the referenced file to understand the current code
2. Evaluate whether the issue is real:
   - **Real and fixable**: Apply a minimal, targeted fix
   - **Already fixed**: Skip (may have been fixed in a previous iteration)
   - **False positive**: Skip — the reviewer misread the code, or it's a stylistic nitpick
   - **Pre-existing**: Skip — the issue exists in code this PR did not modify
   - **Acknowledged risk**: Skip — the review itself acknowledges low practical risk (e.g., "In production, the gateway handles this")
3. Do NOT fix items that are purely stylistic with no functional impact
4. Do NOT fix items that contradict CLAUDE.md conventions (check relevant CLAUDE.md files if uncertain)
5. Do NOT fix LOW-severity items that would require architectural changes or are admin-only concerns
6. Prioritize HIGH > MEDIUM > LOW. If reviews keep surfacing the same MEDIUM/LOW items after you've evaluated and skipped them, continue to skip — the reviewers will always re-flag unaddressed items

## Step 5: Run local checks

After applying all fixes, run the relevant check suites:

- If website files were changed: `cd website && npm run check`
- If app files were changed: `cd app && yarn check`

If checks fail, fix the new failures before proceeding. Repeat until local checks pass.

**Always run local checks before pushing** — this catches type errors, lint issues, and test failures before waiting for CI.

## Step 6: Commit and push

If any fixes were applied:

1. Stage only files you changed: `git add <specific files>` (use absolute paths or run from repo root)
2. Commit with a descriptive message:

```bash
git commit -m "$(cat <<'EOF'
fix: address CI failures and review feedback

- description of fix 1
- description of fix 2
EOF
)"
```

3. Push:

```bash
git push
```

If no fixes were applied (all items skipped or already passing), skip this step.

## Step 7: Loop

After pushing, go back to **Step 2** and wait for the new CI/CD run to complete. Process any new review comments that arrive after your push.

Continue looping until:
- All CI/CD checks pass, AND
- No new unprocessed review comments with real, actionable bugs remain (MEDIUM/LOW items that you've already evaluated and skipped do not count)

Maximum iterations: 5. If you hit the limit, report what's still failing and stop.

Stay quiet between rounds — the per-round output (Step 2 `DONE:` line, fix/skip lines, commit subject) is enough.

## Step 8: Final summary

One line:

```
PR #<n>: <green | still failing>. Rounds: <N>. Fixes: <M>. Skipped: <K> (H<n>/M<n>/L<n>). Outstanding: <comma list, or none>.
```

If the run hit max iterations or stopped on infrastructure failure, append a second line naming the blocker.

## Rules

- Never amend existing commits — always create new ones
- Never force-push
- Never modify files unrelated to the failing checks or review feedback
- If a CI failure is in infrastructure (e.g., GitHub Actions config, external service timeout) rather than code, report it and stop — don't try to fix CI configuration
- If the same check keeps failing after 2 fix attempts, report it and move on
- Always run `git status` from the repo root or use absolute paths — running from a subdirectory (e.g., `website/`) causes `git add` with relative paths to fail
