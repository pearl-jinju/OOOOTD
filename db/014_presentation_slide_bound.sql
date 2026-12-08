-- Old API instances omit slide_total, so their runs and existing rows keep the four-slide layout.
ALTER TABLE public.ooootd_presentation_live
 DROP CONSTRAINT IF EXISTS ooootd_presentation_live_slide_index_check,
 ADD CONSTRAINT ooootd_presentation_live_slide_index_check CHECK (slide_index BETWEEN 0 AND 14),
 ADD COLUMN IF NOT EXISTS slide_total integer NOT NULL DEFAULT 4 CHECK (slide_total IN (4, 15));
