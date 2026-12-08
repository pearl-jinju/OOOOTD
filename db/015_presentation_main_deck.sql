-- Keep existing four- and fifteen-slide runs valid while allowing new eleven-slide runs.
ALTER TABLE public.ooootd_presentation_live
 DROP CONSTRAINT IF EXISTS ooootd_presentation_live_slide_total_check,
 ADD CONSTRAINT ooootd_presentation_live_slide_total_check CHECK (slide_total IN (4, 11, 15));
