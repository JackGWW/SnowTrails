---
allowed-tools: Read, Edit, Write, Glob, Grep, Agent, Bash(git diff:*), Bash(git status:*), Bash(git log:*), Bash(cd website && npm run check:*), Bash(cd app && yarn check:*), Bash(ls:*)
description: Review changed code with sub-agents, fix real issues, and iterate until clean
argument-hint: "[max-iterations]"
---

# Iterative Review & Fix

Use sub-agents to review your recent changes, fix real issues found, and re-review — looping until only minor nitpicks remain.

**Arguments:** $ARGUMENTS
- Optional: max iterations (default: 6)

## Step 1: Determine Scope

Identify what changed. Use unstaged/staged diff for uncommitted work, or diff against the base branch for committed work:

```bash
git status
git diff HEAD --name-only
git diff --name-only
```

If there are no changes at all, tell the user and stop.

Categorize changed files:
- **Website files**: anything under `website/`
- **App files**: anything under `app/`
- **Supabase files**: anything under `supabase/`
- **Test files**: files matching `*.test.*`, `*.spec.*`, or under `tests/`/`__tests__/`
- **Type files**: files matching `*types*`, `*.d.ts`

Read the relevant module-level `CLAUDE.md` files so you can evaluate findings against project conventions:
- `website/CLAUDE.md` if website files changed
- `app/CLAUDE.md` if app files changed
- `supabase/CLAUDE.md` if supabase files changed

Note: Do NOT read the full diff into your own context. The sub-agents will read the diffs themselves using their tools. You only need the file list to decide which agents to launch and how to scope them.

## Step 2: Launch Review Agents (in parallel)

Launch the following agents **in parallel** using the Agent tool. Each agent should receive the full diff and the list of changed files.

### 2a. Standard review agents

Always launch:
- **code-reviewer** (subagent_type: `pr-review-toolkit:code-reviewer`) — general code quality, CLAUDE.md compliance, bugs

Conditionally launch based on changed files:
- **silent-failure-hunter** (subagent_type: `pr-review-toolkit:silent-failure-hunter`) — if any code files changed (not just docs/SQL)
- **type-design-analyzer** (subagent_type: `pr-review-toolkit:type-design-analyzer`) — if type files or files with new type definitions changed
- **comment-analyzer** (subagent_type: `pr-review-toolkit:comment-analyzer`) — if files with significant new comments or docstrings were added
- **pr-test-analyzer** (subagent_type: `pr-review-toolkit:pr-test-analyzer`) — if test files changed or new functionality was added without tests

### 2b. Ad-hoc review agents

After reading the diff, identify whether the changes involve concerns that the standard agents won't deeply cover. If so, spin up **additional general-purpose Agent sub-agents** (subagent_type: `general-purpose`) with a focused review brief. These are custom, one-off reviewers you define on the fly.

**When to create ad-hoc agents** — when the diff touches a domain that benefits from specialized scrutiny and none of the standard agents above would catch the nuance. Examples:

| Change involves | Ad-hoc agent focus |
|---|---|
| SQL migrations, RLS policies, triggers | **SQL correctness reviewer** — validate migration safety, RLS policy logic, index usage, backward compatibility, trigger edge cases |
| Supabase Edge Functions (Deno) | **Edge Function reviewer** — Deno API correctness, proper use of Supabase client, secrets handling, response format |
| Complex business logic / state machines | **Business logic reviewer** — state transition completeness, invariant preservation, race conditions |
| Auth / permissions / token handling | **Security reviewer** — auth bypass vectors, token leakage, privilege escalation, OWASP concerns |
| React Native screens / navigation | **Mobile UX reviewer** — navigation flow correctness, platform differences (iOS/Android), accessibility |
| Performance-sensitive code paths | **Performance reviewer** — unnecessary re-renders, N+1 queries, missing indexes, unbounded loops |
| Cron jobs / scheduled tasks | **Reliability reviewer** — idempotency, failure recovery, overlapping execution, timezone handling |
| Data model changes (new tables/columns) | **Data model reviewer** — normalization, naming consistency, migration rollback safety, seed data coverage |

You are not limited to the table above — use your judgment. If the changes have a clear specialty concern, create an ad-hoc agent for it. If the standard agents already cover everything, don't force extra agents.

**How to brief an ad-hoc agent:**
- Give it a clear, narrow mandate (e.g., "Review these SQL migrations for safety and correctness")
- Include the relevant changed file list (scoped to its domain — see below)
- Include relevant CLAUDE.md conventions
- Tell it to focus ONLY on its specialty — not general code quality (the code-reviewer handles that)
- Require the same severity categories (CRITICAL / IMPORTANT / SUGGESTION / NITPICK)

Launch ad-hoc agents **in parallel** alongside the standard agents.

### Agent prompt requirements

**Do NOT embed the full diff in agent prompts.** For large changes this bloats the prompt and wastes context the agent needs for reasoning. Instead, give each agent the tools and instructions to read what it needs.

Every agent prompt (standard and ad-hoc) must include:

1. **The list of changed files relevant to that agent's focus.** Scope the file list:
   - code-reviewer: all changed files
   - silent-failure-hunter: code files only (not `.sql`, not docs)
   - type-design-analyzer: type files and files containing new type definitions
   - comment-analyzer: files with significant new comments
   - pr-test-analyzer: test files and the source files they cover
   - Ad-hoc agents: only the files matching their domain (e.g., SQL reviewer gets only `.sql` files)

2. **Instructions to read files and diffs using tools.** Tell each agent:
   - Use `git diff HEAD -- <file>` or `git diff -- <file>` to see what changed in specific files
   - Use the `Read` tool to see full file context around changes
   - Use `Grep`/`Glob` to find related code if needed (e.g., where a function is called)

3. **Instruction to focus ONLY on the changed code**, not pre-existing issues.

4. **Instruction to categorize every finding** as one of:
   - **CRITICAL** — bugs, security issues, data loss risks, broken functionality
   - **IMPORTANT** — logic errors, missing edge cases, poor error handling with real impact
   - **SUGGESTION** — improvements worth making but not blocking
   - **NITPICK** — style, naming, minor preferences with no functional impact

This approach scales to diffs of any size — each agent reads only what it needs and retains full context window for analysis.

## Step 3: Triage Findings

Collect all findings from the agents. Deduplicate — different agents often flag the same issue.

Present a summary to yourself (not to the user yet):

For each finding, evaluate:
1. **Is it real?** Read the referenced code. Does the issue actually exist?
2. **Is it in scope?** Is it in code that was actually changed, or pre-existing?
3. **Does it contradict project conventions?** Check against CLAUDE.md rules.
4. **Is it already handled?** Sometimes the reviewer misses context elsewhere in the code.

Classify each finding into one of:
- **FIX** — real issue, will fix now
- **SKIP (false positive)** — reviewer misread the code
- **SKIP (pre-existing)** — issue exists in unchanged code
- **SKIP (convention)** — contradicts project CLAUDE.md
- **SKIP (nitpick)** — purely cosmetic, no functional impact

## Step 4: Fix Real Issues

For each finding classified as **FIX**, apply a minimal targeted fix:
- Read the relevant file first
- Make the smallest change that resolves the issue
- Do not refactor surrounding code
- Do not add unrelated improvements

After all fixes are applied, run local checks:
- If website files were changed: `cd website && npm run check`
- If app files were changed: `cd app && yarn check`

If checks fail, fix the failures before proceeding.

## Step 5: Decide Whether to Iterate

Count the remaining findings from this round:
- **CRITICAL or IMPORTANT issues fixed**: The code has changed, so re-review is needed
- **Only SUGGESTIONS and NITPICKS found (none fixed)**: Review is clean enough — stop
- **No issues found at all**: Stop

**Stop conditions** (any one is sufficient):
1. No CRITICAL or IMPORTANT issues were found in this round
2. No fixes were applied in this round (everything was a nitpick or false positive)
3. Max iterations reached (default 6, or as specified in arguments)
4. The same issues keep being flagged after being fixed — indicates a judgment disagreement, not a real problem

If stopping, go to Step 6.

If iterating, go back to **Step 2**. On subsequent iterations:

**Agent selection**: Only launch agents whose domain is relevant to the files that were fixed. No need to re-run the comment-analyzer if only a type file was fixed.

**File scope**: Always give agents the **full original set of changed files** — not just the files touched in the fix round. A fix in one file can break or conflict with other files in the changeset, and agents need that broader context to catch cross-file issues. However, tell agents to **prioritize reviewing the files that were just modified** while using the rest for context.

**Additional prompt context for subsequent iterations**:
- What was fixed in the previous round (so agents don't re-flag resolved items)
- Which files were modified in the fix round (so agents know where to focus)
- Instruction to focus on whether the fixes introduced new problems or regressions in other changed files

## Step 6: Final Report

Print a summary:

```
## Review & Fix — Complete

**Iterations**: N
**Status**: Clean / Has remaining suggestions

### Issues Fixed (total across all iterations)
1. [CRITICAL] file.ts:42 — description of fix
2. [IMPORTANT] other.ts:15 — description of fix

### Issues Skipped
1. [NITPICK] file.ts:10 — reason (e.g., style preference)
2. [SUGGESTION] file.ts:55 — reason (e.g., would require architectural change)
3. [FALSE POSITIVE] file.ts:30 — why it's not actually an issue

### Review Agents Used
- code-reviewer: N findings (X fixed, Y skipped)
- silent-failure-hunter: N findings (X fixed, Y skipped)
- [ad-hoc] SQL correctness reviewer: N findings (X fixed, Y skipped)

### Remaining Suggestions (optional, nice-to-have)
- file.ts:10 — cosmetic naming suggestion
```

## Rules

- Never fix pre-existing issues — only fix problems in code that was actually changed
- Never make changes beyond what the review findings call for
- Always read the code before fixing — don't blindly trust the agent's characterization
- Always run local checks after fixes before declaring clean
- If a finding seems wrong, verify by reading the actual code — agents make mistakes
- Keep fixes minimal and targeted — this is a review pass, not a refactor
- Do not introduce new comments, docstrings, or type annotations unless a reviewer specifically flagged their absence as CRITICAL or IMPORTANT
- Trust project CLAUDE.md over agent opinions when they conflict
