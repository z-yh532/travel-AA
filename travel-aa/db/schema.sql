CREATE TABLE app.aa_rooms (
 code text PRIMARY KEY,
 state jsonb NOT NULL,
 rev integer NOT NULL,
 updated_at bigint NOT NULL,
 sender_id text NOT NULL,
 members jsonb NOT NULL,
 created_at timestamptz NOT NULL
);