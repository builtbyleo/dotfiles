---
name: handoff
description: Write or update a handoff document so a fresh session can continue the current plan or work. Pair with resume-handoff.
argument-hint: "[what the next session should do]"
disable-model-invocation: true
---

# Handoff

Write a handoff document that lets a fresh agent, with none of this conversation, continue the work. Do not start or continue the work itself.

If the user passed arguments, they describe what the next session will focus on. Tailor the document to that.

## 1. Choose the file

Handoffs live in `.pi/handoffs/<topic>.md` under the git root (or the current directory outside a repo). `<topic>` is a short kebab-case name for the piece of work, not a date.

There is one living file per piece of work. If this session resumed from a handoff, or an active file already covers this work, read it and update it in place. Otherwise create a new one. If a file with the same name covers different work, choose another name.

## 2. Gather the facts

- Check `git status`, the current branch and the current commit. Do not rely on memory for repo state.
- If the `todo` tool is available, list its tasks. Todos do not carry over to a new session, so anything unfinished must go in the document.

## 3. Write it

```markdown
---
topic: <topic>
status: active
updated: <date and time with timezone>
branch: <branch>
commit: <short hash>
---

# <Title>

## Goal
What we are building and why, and what counts as done.

## Decisions
Each decision with its reason, and any rejected alternatives worth not revisiting.

## Plan
- [x] Phase 1: ...
- [ ] Phase 2: ...
  - Concrete steps, files to change, how to verify

## Current state
What is finished, half-finished or uncommitted. Which checks were run and their results.

## Learnings
Constraints, gotchas, root causes and dead ends that are not obvious from the code.

## Key files
`path/to/file.ts:42` - why it matters

## Open questions
Anything the user still needs to decide.

## Next step
The single next action, specific enough to start immediately.
```

Omit sections that would be empty, except Goal, Plan and Next step.

- Be concise, but keep every detail the next agent could not recover from the code or git history.
- Reference existing specs, issues, commits and diffs by path or URL instead of copying them.
- Mark something as done only if it was verified. Say so when it was not.
- Keep the user's requirements and constraints in their own terms. Do not present your assumptions as their decisions.
- Never include secrets, credentials or personal data.
- When updating, rewrite stale content rather than appending a log. The document should describe the present.
- Do not commit the file unless the user asks.

If all the work is verified complete, set `status: done` and move the file to `.pi/handoffs/done/`, adding a suffix if that name is taken.

## 4. Finish

Reread the document as someone who has not seen this conversation and fix any gaps. Then reply with the path, any open questions, and, unless the work is done, these commands with the real path filled in:

```text
/new
/skill:resume-handoff .pi/handoffs/<topic>.md
```
