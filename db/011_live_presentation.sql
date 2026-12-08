CREATE TABLE IF NOT EXISTS ooootd_presentation_live (
 singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
 run_id uuid NOT NULL,
 active boolean NOT NULL DEFAULT true,
 slide_index integer NOT NULL CHECK (slide_index BETWEEN 0 AND 9),
 revision integer NOT NULL CHECK (revision > 0),
 expires_at timestamptz NOT NULL
);
