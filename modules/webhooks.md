# GitHub reconciliation (#11)

Use Node 24 with the coordinator's existing repository, project and installation
socket configuration. Set HQ_INSTALLATION_ID (decimal string) and supply
HQ_WEBHOOK_SECRET to the coordinator only. Omitting the secret disables the
route and polling. PostgreSQL deployments apply migrations/011.up.sql after
003. SQLite creates the same tables automatically. Stop reconciliation before
rollback. Migration 011.down.sql deletes snapshots and delivery history.

The trusted /authorize broker must validate and echo installationId in addition
to repo, id and project, reject suspended or removed installations and return
a short-lived single-repository token with read access to issues, pull requests,
checks and statuses. Forward only POST /webhooks/github through an HTTPS proxy
with the coordinator's loopback Host, unchanged JSON bytes and GitHub headers.
Subscribe to issues, PRs, reviews, checks, statuses and installation changes.

Startup, each completed poll plus 60 seconds, and new signed deliveries trigger
a scan of issue and PR URLs in saved runs for the selected mode and repository.
Each distinct item costs one GraphQL request. Large histories can exceed the
delivery timeout or API budget. Redelivery is safe. HTTP 204 indicates success
or duplicate, 401 invalid signature, 403 wrong scope and 503 unavailable or
contended. Failed remote reads invalidate the snapshot and allow retry.

Read webhook_state.snapshot as JSON keyed by GitHub number. Scope encodes the
history key and installation selection. Null means unavailable. Edits change
updatedAt. PR records include head, check rollup and current-head approval.
Missing review decisions or over 100 opinionated reviews fail closed.
This read-only projection leaves workflow history and manual edits intact.
It does not authorize merges or update dashboard job states.

Run `node --test webhooks.test.mjs` offline using SQLite and synthetic replies.
