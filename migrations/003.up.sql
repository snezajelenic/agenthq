BEGIN;
CREATE TABLE runs (
 project text NOT NULL, run_id text NOT NULL, sequence bigint NOT NULL CHECK(sequence > 0),
 state jsonb NOT NULL, PRIMARY KEY(project,run_id)
);
CREATE TABLE stories (
 project text, run_id text, story_id text, data jsonb NOT NULL,
 PRIMARY KEY(project,run_id,story_id),
 FOREIGN KEY(project,run_id) REFERENCES runs ON DELETE CASCADE
);
CREATE TABLE dependencies (
 project text, run_id text, story_id text, requires_id text,
 PRIMARY KEY(project,run_id,story_id,requires_id),
 CHECK(story_id <> requires_id),
 FOREIGN KEY(project,run_id,story_id) REFERENCES stories ON DELETE CASCADE,
 FOREIGN KEY(project,run_id,requires_id) REFERENCES stories ON DELETE CASCADE
);
CREATE TABLE attempts (
 project text, run_id text, story_id text, attempt_id text, data jsonb NOT NULL,
 PRIMARY KEY(project,run_id,story_id,attempt_id),
 FOREIGN KEY(project,run_id,story_id) REFERENCES stories ON DELETE CASCADE
);
CREATE TABLE messages (
 project text, run_id text, message_id text, data jsonb NOT NULL,
 PRIMARY KEY(project,run_id,message_id),
 FOREIGN KEY(project,run_id) REFERENCES runs ON DELETE CASCADE
);
CREATE TABLE artifacts (
 project text, run_id text, artifact_id text, data jsonb NOT NULL,
 PRIMARY KEY(project,run_id,artifact_id),
 FOREIGN KEY(project,run_id) REFERENCES runs ON DELETE CASCADE
);
CREATE TABLE outbox (
 project text, run_id text, sequence bigint CHECK(sequence > 0), state jsonb NOT NULL,
 sent boolean NOT NULL DEFAULT false, PRIMARY KEY(project,run_id,sequence),
 FOREIGN KEY(project,run_id) REFERENCES runs ON DELETE CASCADE
);
CREATE INDEX outbox_pending ON outbox(project,run_id,sequence) WHERE NOT sent;
COMMIT;
