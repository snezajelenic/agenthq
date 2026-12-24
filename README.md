# AgentHQ local pilot

Use Node 22+ from this folder. No dependency installation required.

    node server.mjs

Open http://127.0.0.1:4388 and press Start. Rehearsal streams a scripted 16-message PulseOps delivery over roughly 51 seconds. Select an avatar to filter chat. All agents clears the filter. Pause holds the next handoff. Stop requests cancellation of direct child processes. Closing the tab leaves the server running.

## Connected pilot

Use only a trusted, initialized GitHub repository with an existing default branch. Install and authenticate git, gh and Codex CLI. Verify git identity, gh auth status, HTTPS push credentials and codex login status. Stop the previous server or use another port.

    PORT=4389 HQ_REPO=owner/repository node server.mjs

Open http://127.0.0.1:4389 and enter a brief under 16 KB. Model calls consume your configured quota. The service clones from GitHub and saves staged changes under .runs/<timestamp>/lane0 through lane2. The coordinator does not publish in this mode.

For a disposable test repository with Issues enabled and branch push permission, explicitly enable external writes with

    PORT=4390 HQ_REPO=owner/repository HQ_PUBLISH=yes node server.mjs

Use port 4390. Each Start can create three new issues, push branches and open draft PRs. Check existing artifacts before retrying. There is no rollback or duplicate reconciliation. No automatic merge.

## Limits

Single user, single process, latest run per mode. Keep local and never expose via a tunnel. Checkpoints, prompts and worktrees may contain private material. Keep .runs out of source control. CLI sandboxes and separate clones are not hardened isolation. Use an isolated account without sensitive files or production access. QA uses read-only mode, so tests needing writes may block. Approvals rely on agent reports, not independent CI verification. The dashboard shows published task starts and final reports, not continuous tool output. Roles exchange handoffs via the coordinator. No persistent peer chat, automatic fixes, existing issue ingestion, GitHub Projects sync, budget enforcement or crash resume yet. See SPEC.md and ARCHITECTURE.md for target behavior.

## Live local meetings

    HQ_TEAM=yes PORT=4392 node server.mjs

Open http://127.0.0.1:4392 and select Start. Requires Node, authenticated Codex CLI and quota. Use only one Local team server. No repository or GitHub login is needed. This mode runs a bounded AgentHQ meeting-tools sprint. Each Start may make 31 Codex calls, with up to eight in flight. Start again only if you want a new batch. Download minutes before replacing the current dashboard history.

Each role gets its own directory under .runs/<start timestamp>/<speaker index>. Calls are ephemeral. They receive the previous rounds' published messages as context. Daily and planning run concurrently within each round. Refinement ends with the architect and PO resolving questions. The three developers then write independent modules, each paired QA worker receives a copy, and the architect summarizes results. Outputs stay in the run directory for review. The meeting rooms filter live messages and Timeline. Minutes downloads the selected room regardless of search or speaker selection.

The daily runs once per kickoff, not on a calendar. A working indicator means the coordinator dispatched a CLI call. Only completed messages are posted. Pause holds handoffs and delivery of pending responses. Stop does not undo edits or quota usage. Role sessions have no persistent memory across batches.
Run node modules.test.mjs to verify meeting utilities and node bundle.mjs after editing modules to refresh the inline browser bundle.

## AgentHQ Delivery sprint

This adapter is scoped to snezajelenic/agenthq, project 2, issues 1–3. It uses a signed-in GitHub CLI with project access, the existing GitHub SSH identity, and local Codex. Start the viewer from the repository root with

    HQ_DELIVERY=1 PORT=4393 node server.mjs

The Board tab reads the first 100 project items and shows AgentHQ issues with open prerequisites. Refresh runs every minute with a connected viewer. The team view uses the latest local sprint checkpoint. For a new checkout with no Delivery checkpoint, add HQ_KICKOFF=yes to start the three-ticket batch. This uses Codex quota, changes project status, publishes branches and opens draft PRs. It never merges or marks work Done. Do not delete the checkpoint to retry a partial publication. Inspect remote state first.

This bootstrap adapter is separate from the generic GitHub pilot. It requires a trusted checkout and local machine. It does not run the new code from unmerged branches as coordinator code. Roles exchange final reports and public progress updates. QA checks the staged files in read-only mode and may request one revision. GAP allows a draft with missing external verification. FAIL or a blocked architecture review prevents automatic publication. Run node board.test.mjs to check project scope and dependency filtering.

After a failed review, stop the viewer, inspect the unpublished lane and check for existing remote changes. A blocked checkpoint can be retried by setting HQ_RETRY to its numeric start timestamp alongside HQ_DELIVERY=1. This consumes quota. Published lanes are skipped. Retry requires matching branch identity, base revision, issue and In Progress board status, and no existing PR for the unpublished branch. It does not recover interrupted commits or pushes.

## Operator controls on the delivery branch

Run HQ_DELIVERY=1 PORT=4393 node server.mjs on the trusted operator Mac. Refresh the tab after upgrading. Direct messages make a separate read-only Codex call under the selected role using current status and the last 16 messages. The last five operator messages are also shared with all roles at the next handoff. They are visible in local history and consume Codex quota. Do not include secrets. Sending a message does not interrupt an active tool or grant publishing authority.

Pause, resume and stop control a running development batch. Hold delivery prevents starting the next batch. It is also checked by the supervised integration release script before remote changes. It cannot undo a request already sent. There is no unrestricted merge or shell endpoint. The monitored release for issues 1–3 was a one-time operation. Further PRs remain drafts for review.

Start next batch requires the previous three issues closed and PRs merged. It refreshes GitHub and picks up to three open Todo issues from the original 29, prioritizing P0 then issue number and excluding open blockers. It archives the prior checkpoint and checks out the fetched main revision separately in each lane. Keep one coordinator running. If a pause, stop or partial publication leaves work in progress, inspect the board and checkpoint before retrying.
