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

## Local and generic pilot limits

Single user, single process, latest run per mode. Keep local and never expose via a tunnel. Checkpoints, prompts and worktrees may contain private material. Keep .runs out of source control. CLI sandboxes and separate clones are not hardened isolation. Use an isolated account without sensitive files or production access. QA uses read-only mode, so tests needing writes may block. Approvals rely on agent reports, not independent CI verification. The dashboard shows published task starts and final reports, not continuous tool output. Roles exchange handoffs via the coordinator. No persistent peer chat, automatic fixes, existing issue ingestion, GitHub Projects sync, budget enforcement or crash resume yet. See SPEC.md and ARCHITECTURE.md for target behavior.

## Live local meetings

    HQ_TEAM=yes PORT=4392 node server.mjs

Open http://127.0.0.1:4392 and select Start. Requires Node, authenticated Codex CLI and quota. Use only one Local team server. No repository or GitHub login is needed. This mode runs a bounded AgentHQ meeting-tools sprint. Each Start may make 31 Codex calls, with up to eight in flight. Start again only if you want a new batch. Download minutes before replacing the current dashboard history.

Each role gets its own directory under .runs/<start timestamp>/<speaker index>. Calls are ephemeral. They receive the previous rounds' published messages as context. Daily and planning run concurrently within each round. Refinement ends with the architect and PO resolving questions. The three developers then write independent modules, each paired QA worker receives a copy, and the architect summarizes results. Outputs stay in the run directory for review. The meeting rooms filter live messages and Timeline. Minutes downloads the selected room regardless of search or speaker selection.

The daily runs once per kickoff, not on a calendar. A working indicator means the coordinator dispatched a CLI call. Only completed messages are posted. Pause holds handoffs and delivery of pending responses. Stop does not undo edits or quota usage. Role sessions have no persistent memory across batches.
Run node modules.test.mjs to verify meeting utilities and node bundle.mjs after editing modules to refresh the inline browser bundle.

## AgentHQ Delivery and Autopilot

The operator dashboard lives on the agenthq/live-delivery branch. It manages the original 29 issues on snezajelenic/agenthq project 2. It runs separately from code being reviewed. Run a single trusted instance with Node 24, GitHub CLI project and repository access, GitHub SSH and Codex authentication.

    HQ_DELIVERY=1 PORT=4393 node server.mjs

Open http://127.0.0.1:4393 and refresh after an upgrade. The server continues while the browser is closed. Keep the machine awake. Restart the command after shutdown. The checkpoint at .runs/Delivery.json retains the operator switches, queue, current batch and review evidence. Existing enabled settings take effect when the port is bound. No login service is installed. Keep the entire workspace including the private .runs directory when restarting. Do not expose this single-operator loopback service through a proxy.

### Controls
- Enable scheduling to poll GitHub every 30 seconds when idle. The project reader lists the first 100 cards. The scheduler considers open, unblocked Todo issues among #1–29 with the original priority and story ID title format. It picks up to three by priority and issue number, including a short final batch. It excludes tracked issues. When no eligible work remains it waits for changes.
- Enable auto-merge separately. Off leaves passing PRs for manual review. Disable scheduling suspends automated queue work, including merging. Hold delivery prevents new scheduler operations. Pause and resume control an active development batch at handoffs. Stop all disables both switches and requests cancellation. Restart resumes scheduling and restores the prior merge setting. A request already sent to GitHub can still complete.
- Check now requests a cycle after any current work. Release queue & retries shows outstanding PRs, reasons and retry controls. A retry resets the revision counter and retains the checkout. A changed external branch, uncertain publication or missing checkout can need manual reconciliation. Never delete the checkpoint to retry.
- Send opens a separate read-only role call using recent messages. The latest five operator messages are shared across roles at future handoffs. Sending does not interrupt a tool call. Messages and snapshots are plaintext. Never include credentials.
- Codex quota and GitHub Actions usage apply. There is no monetary spending cap. Stop all before shutting down if automation should stay off on restart.

### Release policy
Each automatic batch has a standup, planning and refinement, parallel implementation and QA, then architecture review and draft publication. Unpublished blocked lanes enter the repair queue. Repairs in separate checkouts share three developers and three QA reviewers. The first available qualified agent picks up waiting work. Each developer is released before QA begins, so another repair can start while tests run. Architecture and product reviews each have one seat. Only one merge can run at a time. A new batch waits for the current review cycle to drain. The coordinator retries up to three revisions per issue before parking it. It can incorporate a newer main, request conflict repair and run a fresh review. Parked issues stay open. Unrelated eligible work can proceed.

Auto-merge is limited to recorded AgentHQ branches owned by the configured account. It checks current branch identity, issue scope, open blockers, base revision, successful GitHub checks including two distinct verify runs, and separate QA, architecture and product acceptance. Stale branches require updating and retesting. The merge command specifies the reviewed head SHA without administrator override. The resulting tree is compared to the approved tree before closing the issue and updating the board. For strict protection from concurrent changes to main, configure GitHub branch protection requiring up-to-date checks. The coordinator cannot atomically reserve main across an external writer and a GitHub API call.

Run node --test *.test.mjs and node test.mjs. The scheduler test uses isolated command fixtures for the approval, merge, closure and next-batch sequence. It does not change GitHub.
