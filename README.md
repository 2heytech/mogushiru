# モグシル

料理を選んで組み合わせるだけで、1日のカロリーとPFCバランスがすぐ分かる栄養シミュレーター。
登録不要、ブラウザだけで使えます。設計は [docs/design.md](docs/design.md) を参照。

## 開発

```sh
npm install
npm run dev      # 開発サーバー
npm test         # 計算ロジック・データ変換のテスト
npm run build    # 本番ビルド（dist/）
```

### ページの URL

画面はふつうのパスで切り替えます（以前の `#ranking` などのリンクも開けます）。`npm run build` の最後に `scripts/prerender.tsx` が、ページごとの HTML と `sitemap.xml`・`404.html`、SNS などに貼ったときに出るページごとの画像（`dist/og/*.png`）、料理ごとのレシピ用の画像（`dist/recipe-images/*.png`）を `dist/` に書き出します。

| URL | 中身 |
|---|---|
| `/` `/balance/` `/ranking/` `/customize/` | アプリの画面。`/` は食品の名前でさがして栄養素を見る画面（はじめのページ）、`/balance/` は料理を選んで1日の栄養バランスを見る画面。HTML にはタイトル・説明文と、アプリが動きだすまでの字を入れておく（`/` には検索の欄も入れ、打った字はアプリが引きつぐ）。以前の `/foods/` は `/` へ 301 で送る。以前の `/#menu=…` `/#add=…` は `/balance/` を開く |
| `/about/` | このサイトについて（運営者・数値の確かめ方・使うときの注意・プライバシー・出典とライセンス・お問い合わせ）。アプリのプログラムを読まないページ |
| `/foods/` `/foods/<食品>/` | よく使う食品 約300品（納豆・卵・鶏むね肉・キャベツなど）のカロリー・栄養と、その一覧（`/foods/`）。食品は `src/foodSlugs.ts`、食品ごとの説明は `src/pages/foodCopy.ts`。その食品だけの値を、1食分と100gの26成分と、1日の目安に対する割合で出す。`/#food=<食品番号>` でアプリの栄養素の窓を開き（量を変えて計算できる）、`/balance/#add=food.<食品番号>` で1日の食事に入れる。アプリでその食品の栄養素の窓をひらいているあいだも、アドレスはこの URL になる |
| `/nutrients/` `/nutrients/<成分>/` | 成分が多い食品ランキング（26成分）。アプリのプログラムを読まない軽いページ。`/ranking/#n=<成分>` でアプリのランキングをその成分で開く。たんぱく質は「100円あたり」の一覧を先に出す |
| `/menus/` `/menus/<ジャンル>/` | 献立の例をジャンルごとに並べたページ。`/balance/#menu=<献立のid>` でアプリにその献立を呼び出す。料理の名前から、料理のページ（`/dishes/<料理>/`）へ行ける。料理の「×1.1」には量を書き添え（「ごはん×1.1（約165g）」「サーモン丼×1.2人前」）、献立の一覧の上に目次を置く。`/menus/store-bought/` の上には、コンビニの昼ごはんの組み合わせ（商品名・カロリー・たんぱく質・食塩）を出す |
| `/dishes/` `/dishes/<料理>/` | 料理のカロリー・栄養と作り方（作り方のある264品）。一覧（`/dishes/`）では、名前の検索・しぼりこみ（高たんぱく・低カロリー・食塩ひかえめ・すぐ作れる）・並べかえができる（`public/dish-index.js`。このページだけが読む小さなプログラム）。1人前の栄養（26成分と、1日の目安に対する割合）が主役で、その下に2人分の材料と作り方。`/balance/#add=<料理>` でアプリの1日の食事に入れ（どの食事かは、開いてから選ぶ）、`/customize/#dish=<料理>` で料理をアレンジの画面を「材料と量」で開く（`&tab=recipe` をつけると「つくり方」）。検索エンジン向けにレシピのデータ（Recipe）を入れ、画像は料理の絵から3つの形（1:1・4:3・16:9）で作る（写真は使わない） |

読みもののページからアプリを「この成分・この献立・この料理」で開くリンクは、指定を `#` のうしろに書きます（`/customize/#dish=<料理>` など）。`?` で書くと、検索エンジンが成分・献立・料理の数だけ別のページとして読みに来て、読んでほしいページに来る回数がへるためです（以前の `?` のリンクも開けます）。

`sitemap.xml` の更新日（`lastmod`）と、読みもののページに出す「最終更新」は、ビルドした日ではなく、ページの中身（タイトル・説明文・本文）が実際に変わった日です。ページごとの日付は `data/sitemap-lastmod.json` に持っています。**ページの中身を変えたら `npm run sitemap:lastmod` を動かし、変わった `data/sitemap-lastmod.json` もコミットします**（忘れるとテストが落ちます）。アプリの画面（`/` など）は最初の HTML の字しか見ていないので、画面の中身を大きく変えたときは `npm run sitemap:lastmod -- --touch /customize/` のようにパスを書きます。しくみは `scripts/lib/pageLastmod.ts`。

URL の決まりは `src/routes.ts`、ページの中身は `src/pages/` にあります。ページごとの画像は `src/pages/` が決めた中身（`OgCard`）を、`scripts/lib/ogImage.tsx` が satori と resvg で PNG にします（書体はアプリと同じ `@fontsource` のもの）。レシピ用の画像も同じファイルで、料理の絵（SVG）から作ります。`data/sitemap-lastmod.json` には、ページをはじめて公開した日（`published`）も持ち、レシピのデータの `datePublished` に使います（`npm run sitemap:lastmod` が、新しいページに入れます）。

## データの生成

配信用データ（`public/data/*.json`）は、元データからスクリプトで生成します。

| データ | 手順 |
|---|---|
| 食品（文部科学省 日本食品標準成分表） | [公式配布ページ](https://www.mext.go.jp/a_menu/syokuhinseibun/mext_00001.html)から本表と脂肪酸成分表（第1表）のExcelを `data/raw/` に置き、`npm run data:mext -- data/raw/<本表>.xlsx data/raw/<脂肪酸成分表>.xlsx`。表示名・検索語は `data/food-names.json` で調整 |
| 市販品（Open Food Facts） | `npm run data:off:fetch` で一括データ（約1.3GB）を読み流して日本販売分を取得（数分）→ `npm run data:off` で変換 |
| 料理 | `data/recipes/*.yaml` を編集し、`npm run data:dishes` で検証・栄養計算（食品データの生成後に実行） |

## 公開（Cloudflare Workers）

Cloudflare Workers の静的ファイル配信（Static Assets）で公開します。設定は `wrangler.jsonc` にあります。プログラム（`worker/index.ts`）が動くのは `/ranking/`・`/customize/`・`/foods/` だけで、以前の `?` つきの URL を読みもののページへ、以前の `/foods/` をはじめのページ（`/`）へ、301 で送ります。ほかのページは、ビルドしたファイルをそのまま配ります。

Cloudflare のダッシュボードで「Workers & Pages」→「アプリケーションを作成」から GitHub のこのリポジトリをつなぎ、次の設定にします。

- プロジェクト名: `mogushiru`（`wrangler.jsonc` の `name` と同じにする。違うとビルドが失敗する）
- ビルドコマンド: `npm run build`
- デプロイコマンド: `npx wrangler deploy`
- プレビュービルド: オン（main 以外のブランチや PR ごとに確認用の URL ができる）

main にマージすると自動で公開に反映されます。正式な URL は https://mogushiru.app/ （ドメインは Cloudflare のダッシュボードで Worker に追加。`wrangler.jsonc` には書かない）。Node のバージョンは `.node-version` で指定しています。

手元で確かめるときは `npm run build` のあと `npx wrangler dev`（公開はしない）。

## 出典・ライセンス

- 文部科学省「日本食品標準成分表（八訂）増補2023年」（2026年3月27日訂正反映）を加工して作成
- 市販品データ：Open Food Facts（[ODbL](https://opendatacommons.org/licenses/odbl/1-0/)）。`public/data/products.json` は ODbL で提供します
- 目標値：厚生労働省「日本人の食事摂取基準（2025年版）」、「健康に配慮した飲酒に関するガイドライン」、「健康づくりのための身体活動・運動ガイド2023」、農林水産省「カフェインの過剰摂取について」
- 価格：総務省統計局「小売物価統計調査（動向編）」2025年平均
- 郷土料理：農林水産省「うちの郷土料理」
- 出典の一覧は「このサイトについて」（`/about/`、`src/pages/aboutPage.tsx`）
- SNS 用の画像（`public/og-image.png`）とアイコンは、ロゴのちゃわんモグと料理の絵から作成
- 書体：Zen Maru Gothic・Mochiy Pop One（SIL Open Font License 1.1、`@fontsource` で同梱して配信）
- ソースコード：MIT License
