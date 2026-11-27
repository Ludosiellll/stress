-- 0.4.0: «Счёт и логика». Старые строки logic_items получают NULL в новых столбцах и остаются верными.
ALTER TABLE logic_items ADD COLUMN answer_text TEXT;
ALTER TABLE logic_items ADD COLUMN given_text TEXT;
ALTER TABLE logic_items ADD COLUMN d_eff REAL;
ALTER TABLE logic_items ADD COLUMN review_stage INTEGER;
CREATE INDEX idx_logic_items_family_at ON logic_items (family, at);

-- Кэш состояния упражнений «Счёт и логика»; полностью пересчитывается из истории (rebuildCaches).
CREATE TABLE exercise_state (
  exercise         TEXT PRIMARY KEY NOT NULL,
  rating           REAL NOT NULL,
  n                INTEGER NOT NULL,
  pace             INTEGER NOT NULL,
  pace_window_json TEXT NOT NULL,
  last_trained_at  TEXT,
  sets             INTEGER NOT NULL,
  updated_at       TEXT NOT NULL
);
