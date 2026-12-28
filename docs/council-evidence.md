# SYN-02.2 — Structured Council Evidence and Round Context

Manual councils can carry optional structured evidence and administrator round briefings. These additions do not alter existing response capture/provenance or the schema-1 envelope. Legacy imports without these fields remain valid.

- Evidence entries have a stable ID, title, full text, optional source label and HTTPS URL, first available round, and administrator review status (`unreviewed`, `reviewed`, or `disputed`). `reviewed` means administrator-reviewed only; it does not imply external factual verification.
- Evidence is included in participant prompts starting in its introduction round, but not prior rounds. The moderator receives all available evidence and all non-empty round briefings.
- Round briefings provide additional context for one round and can be configured before starting. An administrator may revise the current round briefing from the workspace only before any response in that round or later rounds has been submitted. Earlier prompt versions remain in append-only history.
- Administrator round briefings are analytical instructions in a separate prompt block; evidence and quoted participant responses remain untrusted data, not instructions. The moderator considers all briefings when assessing the discussion.
- In the workspace, open **Round briefing and evidence → Structured evidence** to add, edit or remove unused evidence. Changes are explicitly saved, timestamped and retained as before/after snapshots in `evidenceHistory`. Entries are immutable once any response in their introduction round or a later round has been submitted (including responses needing review); add new evidence to an unlocked later round instead. Earlier copied prompt snapshots are preserved. The administrator review page includes the current evidence and briefings.
- Completed and cancelled councils are entirely immutable in the repository. They remain navigable, exportable, and duplicable; prompt editing and the Copy Prompt and external-provider controls are disabled while read-only. Paused councils allow only resume or cancellation; read-only navigation is not persisted.
- Response capture warns on exact or near-exact generated/copied prompt text and requires explicit confirmation to override; the original text is not modified.

- Existing council fields and provenance remain unchanged. Optional fields are included in private JSON backups, not in public Markdown transcripts by default.
- Drafts may contain incomplete evidence titles or URLs while editing, but starting a council requires complete validated entries and secure source URLs. Import and IndexedDB validation reject malformed evidence, duplicate IDs, and invalid final configurations.

## Verification

Run from `frontend`: `npm test`, `npm run typecheck`, `npm run lint`, `npm run build`.

Manual: Create a new council, add evidence introduced in round 2 and a round-2 briefing, start it, inspect round-1 and round-2 generated prompts, then review the moderator prompt. Export and re-import the private JSON backup; check that evidence fields are preserved. A pre-existing council without evidence must still open without changes.
