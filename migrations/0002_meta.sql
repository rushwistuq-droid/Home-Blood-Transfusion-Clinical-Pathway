-- 暗号化の設定（秘密ではない値だけ）。salt=鍵を作るときの塩、check=合言葉の確認用に暗号化した既知の文
CREATE TABLE IF NOT EXISTS meta (
  k TEXT PRIMARY KEY,
  v TEXT NOT NULL
);
