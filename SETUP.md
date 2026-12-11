# 共有版（Cloudflare）の設定手順

構成：**Cloudflare Access**（ログイン）→ **Cloudflare Pages**（画面と API）→ **D1**（共有データ）。
ログインできるのは `wakasaclinic.com` のメールを持つ職員だけです。無料枠（Access は 50 ユーザーまで）で動きます。

## 守りの考え方（なぜ安全か）

| 層 | 内容 |
|---|---|
| 1. 入口 | Access がログインを要求。許可は「メールが `@wakasaclinic.com` で終わる人」だけ。退職で Microsoft アカウントが止まれば、コードが届かず入れない |
| 2. API | Access が付ける署名付きトークンを API が毎回検証（署名・有効期限・アプリ・ドメイン）。Access の設定を誤っても、トークンが無ければデータは返らない。設定が足りないときも「閉じる」 |
| 3. 書き換え | 他サイトからの書き換えを拒否（独自ヘッダ＋Origin確認）。入力はサーバー側でも検証 |
| 4. 記録 | チェックした人・時刻はサーバーがログイン名で記録（画面から偽れない）。削除は印だけで、操作記録（誰が・いつ・何を）は追記のみ |
| 5. 最小化 | 患者は院内IDだけ。氏名・イニシャルはサーバーに置かない。操作記録にも患者情報は入れない |
| 6. ブラウザ | CSP・クリックジャック対策・キャッシュ禁止（`public/_headers`） |

## 1. D1（データベース）を作る

```bash
npm install -g wrangler
wrangler login
wrangler d1 create home-transfusion-pathway
```

表示された `database_id` を `wrangler.toml` の `database_id` に貼ります。続けて表を作ります。

```bash
wrangler d1 migrations apply home-transfusion-pathway --remote
```

（`migrations/` は wrangler の既定の場所です。）

## 2. Pages プロジェクトを作る

1. Cloudflare ダッシュボード → Workers & Pages → Create → Pages → GitHub のこのリポジトリを接続
2. ビルドコマンドは空、**出力ディレクトリは `public`**
3. 設定 → Bindings → D1 database：変数名 `DB` に、上で作ったデータベースを選ぶ
4. 設定 → Variables：`wrangler.toml` の `[vars]` と同じ3つ（`ACCESS_TEAM_DOMAIN` / `ACCESS_AUD` / `ALLOWED_EMAIL_DOMAIN`）を入れる（値は手順3のあとで分かります）

## 3. Access（ログイン）を設定する

Cloudflare Zero Trust → Access → Applications → Add → Self-hosted

1. **対象のURL**：独自ドメイン（例 `transfusion.wakasaclinic.com`）**に加えて、`プロジェクト名.pages.dev` と `*.プロジェクト名.pages.dev` も必ず入れる**（入れ忘れると Pages 標準のURLからログインなしで画面が開きます。データは API が守りますが、画面も閉じてください）
2. **ポリシー**：Action = Allow、Include = *Emails ending in* `@wakasaclinic.com`
3. **ログイン方法**（強い順）
   - **Microsoft Entra ID を連携し、MFA（Authenticator）を必須にする**（推奨。Entra ID の条件付きアクセスで、このアプリに MFA を要求）。これが本物の2段階認証です
   - 連携しない場合は *One-time PIN*（メールのコード）。この場合は職員のメールボックス自体に MFA が掛かっていることが前提です
4. **セッション**：12時間以内（退職・紛失時の影響を小さくするため）
5. 作成後に表示される **Application Audience (AUD) Tag** と、Zero Trust の **チーム名**（`○○.cloudflareaccess.com`）を、手順2の変数に入れて再デプロイ

## 4. 確認

- シークレットウィンドウで開く → ログイン画面になる
- `@wakasaclinic.com` 以外のメールでは入れない
- ログイン後、右上に自分の名前が出る。2台の端末で同じ症例を開き、片方のチェックがもう片方に（最大30秒で）出る
- `https://（あなたのURL）/api/cases` をログインせずに開く → `unauthorized`

## 5. 運用

- **退職・異動**：Microsoft アカウントを止める。すぐ追い出したいときは Zero Trust → Users → Revoke
- **バックアップ**：D1 は30日分さかのぼれます（Time Travel）。月1回の書き出しもおすすめ：
  `wrangler d1 export home-transfusion-pathway --remote --output=backup.sql`
- **操作記録を見る**：`wrangler d1 execute home-transfusion-pathway --remote --command "SELECT * FROM audit ORDER BY seq DESC LIMIT 100"`
- **GitHub Pages は止める**：旧版（ログインなし）が公開されたままにならないよう、リポジトリの Settings → Pages で無効にする
- **日数の設定**は各端末のブラウザ内の設定です（共有されません）。院内の標準を変えるときは `public/js/data.js` を直してください

## 注意（院内で確認してください）

- 患者IDは医療情報です。「医療情報システムの安全管理に関するガイドライン」（厚労省）などに沿うか、院長・情報管理担当の確認を得てから本番運用にしてください。Cloudflare は海外事業者です
- このツールは段取り管理用です。**正式な記録はモバカルに残してください**
- 患者の氏名・イニシャル、検査結果、病名は入れない運用にしてください

## 開発・テスト

```bash
npm test      # 認証・API のテスト（Node 22 以上）
```
