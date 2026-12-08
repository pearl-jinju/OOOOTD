CREATE TABLE IF NOT EXISTS ooootd_report_reviews (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 run_id bigint NOT NULL REFERENCES agent_runs(id),
 proposed integer NOT NULL CHECK (proposed >= 0),
 actual integer NOT NULL CHECK (actual >= 0),
 reviewed_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ooootd_run_memos (
 run_id bigint PRIMARY KEY REFERENCES agent_runs(id),
 fact text NOT NULL,
 unknown text NOT NULL,
 next_check text NOT NULL,
 saved_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ooootd_check_cards (
 card_key text PRIMARY KEY,
 run_id bigint REFERENCES agent_runs(id),
 category text NOT NULL CHECK (category IN ('failed_run','new_records')),
 amount integer NOT NULL CHECK (amount > 0),
 opened_at timestamptz NOT NULL DEFAULT now(),
 resolution text,
 closed_at timestamptz,
 CHECK ((resolution IS NULL) = (closed_at IS NULL))
);

CREATE TABLE IF NOT EXISTS ooootd_check_state (
 singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
 checked_at timestamptz NOT NULL
);
