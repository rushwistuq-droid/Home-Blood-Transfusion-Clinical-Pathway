-- 症例（患者IDと輸血予定日、チェック記録）。氏名・イニシャルは保存しない方針。
CREATE TABLE IF NOT EXISTS cases (
  id         TEXT PRIMARY KEY,
  data       TEXT NOT NULL,            -- JSON（patient, txDate, kind, units, checks）
  rev        INTEGER NOT NULL DEFAULT 1, -- 同時編集の検出用
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  deleted_at TEXT                      -- 削除は印を付けるだけ（誤操作から戻せる）
);

-- 操作記録（追記のみ。アプリからは INSERT しかしない）。患者情報は入れない。
CREATE TABLE IF NOT EXISTS audit (
  seq     INTEGER PRIMARY KEY AUTOINCREMENT,
  at      TEXT NOT NULL,
  who     TEXT NOT NULL,
  action  TEXT NOT NULL,   -- create / update / delete
  case_id TEXT NOT NULL
);
