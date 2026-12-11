-- 002: one row per model suggestion, so cost and fallback rate can be measured.
-- Stores no prompt text: the description may contain personal data, and AGENTS.md says
-- never to log a prompt with somebody's personal data in it.
CREATE TABLE model_calls (
  id          SERIAL PRIMARY KEY,
  user_id     INTEGER REFERENCES users(id) ON DELETE SET NULL,
  source      TEXT NOT NULL CHECK (source IN ('model', 'fallback')),
  reason      TEXT,                 -- why the fallback was used: no_key, timeout, rate_limited, error, invalid
  input_chars INTEGER NOT NULL,
  ms          INTEGER NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
