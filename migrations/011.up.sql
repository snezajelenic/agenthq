BEGIN;
CREATE TABLE webhook_state (
 scope text PRIMARY KEY, version bigint NOT NULL, snapshot text NOT NULL
);
CREATE TABLE webhook_delivery (
 scope text NOT NULL REFERENCES webhook_state(scope), delivery text NOT NULL,
 PRIMARY KEY(scope,delivery)
);
COMMIT;
