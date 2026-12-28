# SYNEXA

Where Intelligence Connects. · One Question. Many Minds.

SYNEXA is a browser-local prototype by Mynika Tech. **Manual Council** prepares prompts for an administrator to use in external AI chat interfaces; it makes no AI calls and generates no AI responses. **Simulation** retains the scripted SYN-01 discussion. Both modes are clearly labelled and stored separately in the current browser.

Requires Node.js 20.19 or newer and npm.

```sh
cd frontend
npm install
npm run dev
```

Open http://localhost:3000. Choose **Start a Council** for manual councils, or **New Simulation** on that screen for the existing simulation. Existing simulated history remains available through **My Councils**. An interrupted simulation is marked cancelled when reopened; restart it to run again.

## Running a manual council

1. Choose **Load Olympic template** for the optional example, or **New Manual Council** for a blank draft. Configure the question, participants, rounds, word targets and moderator. The workload estimate shows how many external interactions are needed. Draft configuration saves locally.
2. Start the council. For each participant, review or edit the generated prompt, copy it, then use **Open [provider]** to open the provider in a new tab. Paste the prompt there yourself. Synexa does not send the prompt or interact with the provider.
3. Paste the external answer into Synexa. Drafts save locally as you type. Submit or use **Save and Next**. Complete all participants in a round before proceeding. Later prompts include completed earlier responses, using aliases; current-round drafts and answers are excluded.
4. After the final round, copy the moderator prompt to a separate external conversation and paste the assessment back into Synexa. Review the discussion and mark it completed. Completion does not publish anything.
5. Pause and resume from the workspace. Prompt history records generated, edited and successful clipboard versions; submitting associates the administrator-confirmed prompt with the captured response. If the editor differs from the last copied text, choose the prompt that was used. External use cannot be verified by Synexa. For a submitted response choose a corrected capture, a new AI response or a separate editorial variant and give a reason. Changing the authoritative capture marks downstream submissions and moderation for review; editorial variants do not change discussion input. Duplicate or restart as a new draft to change locked configuration without altering the original.

Use **Provider catalogue** to adjust HTTPS chat URLs or add custom providers for new councils. Existing councils retain their provider snapshots. Reference URLs are included in prompts but are never fetched by Synexa. The optional Olympic template starts without fabricated answers or statistics.

## Backup and privacy

From the review screen, export a **private JSON backup** containing prompts, responses, revisions, source conversation links and internal notes. Import it from the manual council list; an existing identifier can be imported as a separate copy. Markdown export omits prompt snapshots, revisions and private notes. Select blind preview first to omit provider identities from the transcript. Review the response text itself for identifying information and confidential content before sharing; the app does not rewrite it.

Manual data is stored in IndexedDB, separate from the original simulation localStorage key. On first use, the legacy `synexa-manual-v1` entry is validated and copied transactionally; the original entry is left untouched. If migration or storage fails, SYNEXA offers a read-only recovery view when possible and recovery downloads. Clearing site data, changing browser/profile/device, or exceeding browser storage quota can remove or prevent saving data. Export private backups regularly. A failed save is displayed and changes remain only in the current tab until saved or exported. Concurrent changes are checked transactionally; if a conflict occurs, export unsaved work and reload. Local data and JSON exports are not encrypted by Synexa and may contain sensitive discussion material. Do not enter passwords or API keys. Sending prompts to third-party chats is a separate user action governed by those services' terms and privacy practices. See [the storage schema and recovery guide](docs/manual-storage-schema.md).

## Video Studio

A fully completed manual council can open **Create video** from its review screen.
Prepare and review an edited recap with moderator/participant narration, then
export a video script and render it locally to MP4 with FFmpeg. Video drafts
are separate from council storage; no video is published automatically.
To enable GUI video generation locally, use `npm run dev:video` from the frontend directory (loopback only). See [the video production guide](docs/video-production.md) for setup, voice
options, sample script and rendering commands.

## Checks

Run `npm test`, `npm run lint`, `npm run typecheck`, `npm run build`, and `npm audit` from `frontend`. The simulation remains intentionally scripted; manual mode relies entirely on the administrator to obtain and verify external responses. Browser storage is limited and is not a substitute for a backup. Blind preview detects possible provider-name mentions but cannot guarantee anonymity or factual accuracy.
