CREATE TABLE IF NOT EXISTS ooootd_member_traffic (
 user_id text PRIMARY KEY,
 window_started_at timestamptz NOT NULL,
 request_count integer NOT NULL CHECK (request_count > 0),
 blocked_at timestamptz
);

CREATE TABLE IF NOT EXISTS ooootd_member_traffic_events (
 id bigserial PRIMARY KEY,
 member_id text NOT NULL,
 action text NOT NULL CHECK (action IN ('blocked', 'unblocked')),
 request_count integer NOT NULL CHECK (request_count > 0),
 actor_id text,
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK ((action = 'unblocked') = (actor_id IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS ooootd_member_traffic_events_recent
 ON ooootd_member_traffic_events (created_at DESC, id DESC);
