---
name: resume-handoff
description: Continue work from a handoff document written by the handoff skill.
argument-hint: "[handoff path] [extra instructions]"
disable-model-invocation: true
---

# Resume handoff

Continue the work described in a handoff document. The user's arguments may contain its path, extra instructions, or both. Extra instructions take priority over the document.

## 1. Find the document

If no path was given, look in `.pi/handoffs/*.md` under the git root (or the current directory outside a repo). Ignore `done/`.

- One active handoff: use it and say which one.
- Several: ask the user which to resume, showing the most recently updated first.
- None: say so and stop.

## 2. Check it against reality

Read the whole document and the files it depends on for the next step. It was true when written but may be out of date, so compare its branch, commit and claimed state with `git status`, `git log` and the code.

- Small drift: trust the code, correct the document and mention it briefly.
- Drift that changes the plan, the wrong branch, or an open question that blocks the next step: ask the user before changing anything.

Do not switch branches or discard changes without asking.

## 3. Create todos

If the `todo` tool is available, create tasks for the current phase only. Later phases stay in the document. For a single small step, skip this.

## 4. Do the work

Give a short summary of where things stand and what you are about to do, then start. Do not wait for confirmation unless step 2 requires it.

Work on the phase the user asked for, or else the next unfinished one. Stop at the end of that phase unless told to continue.

## 5. Keep the document current

The document is the record across sessions; todos only track this one. When the phase ends, or if you have to stop early:

- Tick off a phase only after verifying it.
- Update Current state, Next step, and the `updated`, `branch` and `commit` fields.
- Record new decisions, learnings and any deviation from the plan.
- Rewrite stale content rather than appending a log.
- If every phase is verified complete, set `status: done` and move the file to `.pi/handoffs/done/`, adding a suffix if that name is taken.

Do not commit the document unless the user asks. Finish by telling the user what was completed and what comes next.
