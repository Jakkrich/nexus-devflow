# Pause Safely Playbook

**A pause is a handoff to the next reader, not an exit. Stop at a clean boundary and leave the state on disk.**

**Exit predicate:** the resume note exists and a cold-start agent can name the first action from it alone — never relax it to declare done.

1. **Stop at a safe boundary.** Finish the atomic step in front of you or back out of it; do not start anything new. Half-applied edits across two units are what make a resume expensive.
2. **Do nothing irreversible to pause.** No push, no merge into `main`, no deploy, no data deletion. A pause is a local state you can walk away from.
3. **Commit what is in flight as one `wip:` commit on the current branch.** If the tree is knowingly broken, say so in the commit body so the next reader does not trust it. Never leave finished work uncommitted just because the run is stopping.
4. **Write the resume note.** Cover: the intent, what is done, what is verified (and how), the current state, the next step, the key files, and any gotcha that would waste the next reader's first hour.
5. **Put the note where the workflow already reads.** Write `AI_HANDOFF.md` §1 Current State and §2 Active Lock (claim or refresh your provider's row: `Provider / Agent`, `Branch / Worktree`, `Since`, `Task`, `Files touched`). Update `Next Action:` in `devflow/context/{slug}/stage.md` only when the current run already has that file (schema per `devflow/reference/running-id-contract.md:21`). Never create a new schema or storage system for the note.
6. **Pause only when the user asks to stop.** If the user says "continue" or "don't stop", do not pause — keep working.
7. **Do not treat the routing reference as a dependency.** `.agents/skills/devflow-mode/reference/routing.md` is not in `main` yet; read it as further reading when present, never as something the pause requires.

**Reply:** where you stopped, what is on disk versus only in your head (with paths), the `wip:` commit, and the first action on resume.
