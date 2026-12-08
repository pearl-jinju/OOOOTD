
CREATE TABLE IF NOT EXISTS ooootd_weather_preferences (
 user_id text PRIMARY KEY,
 city text CHECK (city ~ '^[A-Za-z]{2,24}$'),
 day text CHECK (day IN ('today', 'tomorrow')),
 CHECK (city IS NOT NULL OR day IS NOT NULL)
);

GRANT SELECT, INSERT, UPDATE ON ooootd_weather_preferences TO ooootd_app;
ALTER TABLE ooootd_weather_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE ooootd_weather_preferences FORCE ROW LEVEL SECURITY;

DO $$ BEGIN
 IF NOT EXISTS (
  SELECT 1 FROM pg_policies
  WHERE schemaname='public' AND tablename='ooootd_weather_preferences' AND policyname='own_weather_preferences'
 ) THEN
  CREATE POLICY own_weather_preferences ON ooootd_weather_preferences TO ooootd_app
  USING (user_id = current_setting('app.user_id',true))
  WITH CHECK (user_id = current_setting('app.user_id',true));
 END IF;
END $$;
