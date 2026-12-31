# SYN-08.2 — Responsive council discussion and immediate comment publication

Apply after SYN-08.1. Stop the public API and customer frontend first. This
patch leaves all existing migration checksums and package manifests unchanged.

## Customer experience

- On laptop/desktop, the video is on the left and the discussion rail is on
  the right. Comments open by default, with Vote and Details beside them.
  The web discussion rail scrolls independently.
- On narrow screens the comments tab sits directly below the video; text-only
  councils use a compact card in place of the large poster.
- Comment composition expands on demand. Guests can add an optional display
  name, and replies live in one-level expandable threads. All public comments
  remain accessible via cursor paging. Refresh retrieves the latest comments.
- Registering is optional: voting, commenting, replying, suggesting topics
  and reading public councils remain available to guests. Save council and
  voting history remain account benefits.
- Vote shows one ballot at a time on the council detail page. Details preserves
  the summary, original question, participant arguments, moderator assessment
  and evidence caveats. Switching tabs preserves the draft while the viewport
  stays in the same layout.

## Publishing and moderation

Changeset 080 defaults require_comment_approval to false. New comments and
replies are visible immediately; existing pending comments are deliberately
left pending. Approved and hidden comments retain their existing status.
Topic suggestions still require approval.

Use the moderator account's existing /moderation page. Pending review handles
older submissions and topics; Published / hidden allows hiding or restoring
comments after publication. A hidden root hides its whole thread. A hidden
reply stays hidden when its parent is restored. The application cannot change
the approval policy; a database owner can restore pre-approval without a
deployment. For example, using the appropriate schema for your environment:

    SELECT synexadev.fn_set_comment_approval_required(true);
    SELECT synexadev.fn_set_comment_approval_required(false);

Changing that flag affects subsequent submissions only. It does not
automatically release pending submissions or retract visible comments.

Guest comment/reply limits stay at 5 per hour per signed browser and 20 per
hour per IP. Registered comments/replies stay limited to 10 per hour per
account. The existing cookie, origin, content validation, persistent DB caps
and read rate limits remain in place. Limits are not spam detection; immediate
posting increases the chance of visible abusive content. Monitor discussion
regularly, and restore pre-approval if needed. Reporting, automatic moderation,
comment edit/delete and multi-level nesting remain out of scope.

## Local verification

From the repository root in PowerShell, apply the DB upgrade first:

    .\gradlew.bat :DB:update -PdbEnvironment=local

Then in public-api:

    npm run typecheck
    npm test

In customer:

    npm run typecheck
    npm run build:web

Restart API and customer frontend as usual. Backend tests use mock email and
OTP. No Resend or Google credentials are needed for guest activity, provided
the existing guest signing secret is configured.

Verify laptop and mobile web layouts on a live published council. Post a guest
comment and a reply, open the council in another browser and confirm they are
visible without approval. Check an earlier pending comment stays pending.
Check moderator hide/restore and topic approval. Try submitting above the
existing guest limits; confirm rejection. On production, review moderation
coverage and privacy disclosures before inviting the public.
