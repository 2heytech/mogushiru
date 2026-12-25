import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { mergeProducts, withNullNutrients } from '../data/products'
import { itemTotals, type Catalog } from '../domain/nutrition'
import { NUTRIENT_GROUPS, RANKING_NUTRIENTS, type PriceTable } from '../domain/ranking'
import { servingFor } from '../domain/serving'
import type { Dish, Food, Product } from '../domain/types'
import { FOOD_PAGE_IDS, foodIdFromPath, foodPagePath, nutrientPagePath, STAPLE_FOOD_IDS } from '../routes'
import { FOOD_COPY } from './foodCopy'
import { CUISINE_DISH_IDS } from './dishCuisine'
import { INDEX_FILTERS } from './dishPages'
import { renderToStaticMarkup } from 'react-dom/server'
import { AD_NOTICE } from '../components/RakutenShelf'
import { gaEnabled } from '../analytics'
import { RAKUTEN_AFFILIATE_ID } from '../site'
import { AboutPage } from './aboutPage'
import { NutrientPage, nutrientPageData } from './nutrientPages'
import {
  ITEM_IMAGE_SIZE,
  pickedItems,
  RAKUTEN_CREDIT,
  RAKUTEN_PICKS,
  RAKUTEN_PICKS_DATE,
  RAKUTEN_SHELF_KEYS,
  RAKUTEN_SHOP_SCRIPT,
  rakutenApi,
  rakutenItemLink,
  rakutenMeasure,
  rakutenProducts,
  SHOP_ROWS,
  shopSection,
  type RakutenApi,
} from './rakuten'
import { buildSitePages, NOT_FOUND_PAGE, renderDocument, sitemapXml, withUpdatedDate, type SitePage } from './sitePages'
import { REDIRECT_HEADERS } from '../../worker/index'

// ビルドで書き出すページを、配信用のデータ（public/data）から作ってたしかめる
const readData = <T,>(file: string) => JSON.parse(readFileSync(new URL(`../../public/data/${file}`, import.meta.url), 'utf8')) as T
const catalog: Catalog = {
  dishes: new Map(readData<{ dishes: Dish[] }>('dishes.json').dishes.map((d) => [d.id, d])),
  foods: new Map(readData<{ foods: Food[] }>('foods.json').foods.map((f) => [f.id, f])),
  products: mergeProducts(readData<{ products: Product[] }>('store-products.json').products.map(withNullNutrients), readData<{ products: Product[] }>('products.json').products),
  myDishes: new Map(),
}
const prices: PriceTable = new Map(
  readData<{ prices: { foodId: string; yenPer100g: number; item: string }[] }>('prices.json').prices.map((p) => [p.foodId, { yenPer100g: p.yenPer100g, item: p.item }]),
)
const pages = buildSitePages({ catalog, prices })
const page = (path: string) => pages.find((p) => p.path === path)!

// vite build が書き出す index.html と同じ形のひな形
const TEMPLATE = `<!doctype html>
<html lang="ja">
  <head>
    <title>モグシル</title>
    <meta name="description" content="もとの説明" />
    <link rel="canonical" href="https://mogushiru.app/" />
    <meta property="og:title" content="もとのタイトル" />
    <meta property="og:description" content="もとの説明" />
    <meta property="og:url" content="https://mogushiru.app/" />
    <meta property="og:image" content="https://mogushiru.app/og-image.png" />
    <meta property="og:image:alt" content="もとの画像の説明" />
    <script type="module" crossorigin src="/assets/index-abc.js"></script>
    <link rel="modulepreload" crossorigin href="/assets/vendor-abc.js">
    <link rel="stylesheet" crossorigin href="/assets/index-abc.css">
  </head>
  <body>
    <div id="root"></div>
  </body>
</html>`

describe('書き出すページ', () => {
  it('アプリの4画面・このサイトについて・成分26ページ・献立の例のページがあり、URL は重ならない', () => {
    const paths = pages.map((p) => p.path)
    expect(new Set(paths).size).toBe(paths.length)
    // /foods/ は、食品の一覧（読みもの。2026-12-05〜25 は、はじめのページへ送っていた）
    for (const p of ['/', '/balance/', '/ranking/', '/customize/', '/about/', '/nutrients/', '/menus/', '/foods/']) expect(paths).toContain(p)
    expect(paths.filter((p) => /^\/nutrients\/[a-z0-9-]+\/$/.test(p))).toHaveLength(26)
    expect(paths.filter((p) => /^\/menus\/[a-z-]+\/$/.test(p)).length).toBeGreaterThanOrEqual(6)
  })

  it('タイトルと説明文はページごとにちがう', () => {
    expect(new Set(pages.map((p) => p.title)).size).toBe(pages.length)
    expect(new Set(pages.map((p) => p.description)).size).toBe(pages.length)
  })

  it('成分のページには、1回の量と100gあたりのランキングと1日の目安がある', () => {
    const iron = page('/nutrients/iron/')
    expect(iron.body).toContain('ふだん1回に食べる量で鉄分が多い食品')
    expect(iron.body).toContain('100gあたりで鉄分が多い食品')
    expect(iron.body).toContain('鉄分の1日の摂取量の目安')
    expect(iron.body).toContain('/ranking/#n=iron')
    // とりすぎに気をつけたい成分は、カロリーあたり・価格あたりでは並べない
    expect(page('/nutrients/salt/').body).not.toContain('100円あたり）')
  })

  it('成分のページのタイトルは「〜が多い食べ物ランキング｜1食分・100gあたりで比較」（要点を最初の区切りに入れ、見出しとそろえる）', () => {
    const nutrientPages = pages.filter((p) => /^\/nutrients\/[a-z0-9-]+\/$/.test(p.path))
    for (const p of nutrientPages) {
      const heading = /<h1[^>]*>(.+?)<\/h1>/.exec(p.body)?.[1].replace(/<[^>]+>/g, '')
      expect(heading, p.path).toMatch(/(食べ物|飲み物)ランキング$/)
      expect(p.title.startsWith(`${heading}｜`), p.path).toBe(true)
      expect(p.title, p.path).toMatch(/｜1食分・100(g|円)あたりで比較$/)
    }
    expect(page('/nutrients/vitamin-c/').title).toBe('ビタミンCが多い食べ物ランキング｜1食分・100gあたりで比較')
    expect(page('/nutrients/calories/').title).toContain('カロリーが高い食べ物ランキング')
    expect(page('/nutrients/salt/').title).toContain('塩分が多い食べ物ランキング')
    expect(page('/nutrients/caffeine/').title).toContain('カフェインが多い飲み物ランキング')
    expect(page('/nutrients/omega-6/').title).toContain('オメガ6脂肪酸（n-6系）が多い食べ物ランキング')
    // 「食品」「食材」でさがす人のための言葉は、本文に入れる
    expect(page('/nutrients/vitamin-b6/').body).toContain('ビタミンB6が多い食べ物・食材を')
    expect(page('/nutrients/vitamin-b6/').body).toContain('ビタミンB6が多い食品')
  })

  it('成分・献立のページのタイトルは短い（検索結果で後ろが落ちても、要点が残るように）', () => {
    const targets = pages.filter((p) => /^\/(nutrients|menus)\//.test(p.path))
    expect(targets.length).toBeGreaterThanOrEqual(34)
    // いちばん長いのは、名前の長い成分（オメガ3脂肪酸（n-3系）など）
    for (const p of targets) expect(p.title.length, `${p.path} ${p.title}`).toBeLessThanOrEqual(40)
    const lengths = targets.map((p) => p.title.length).sort((a, b) => a - b)
    expect(lengths[Math.floor(lengths.length / 2)]).toBeLessThanOrEqual(32)
    expect(page('/nutrients/').title).toBe('食品成分ランキング｜成分別に多い食べ物（26成分）｜モグシル')
    expect(page('/menus/washoku/').title).toMatch(/^和食の1日の献立の例（\d+種）｜カロリー・PFCつき｜モグシル$/)
    expect(page('/menus/').title).toMatch(/^栄養バランスの整う1日の献立の例（\d+種）｜モグシル$/)
    // 見出し（h1）は、タイトルの最初の区切りと同じ言葉ではじまる
    for (const path of ['/nutrients/', '/menus/', '/menus/washoku/', '/menus/every-meal/']) {
      const heading = /<h1[^>]*>(.+?)<\/h1>/.exec(page(path).body)?.[1].replace(/<[^>]+>/g, '') ?? ''
      const first = page(path).title.split('｜')[0].replace(/（[^）]*）$/, '')
      expect(heading.startsWith(first), `${path} ${heading}`).toBe(true)
    }
  })

  it('成分のページの説明文は、上位3つの名前と量からはじめる（検索結果で、はじめの数十字しか出なくても中身が分かるように）', () => {
    const c = page('/nutrients/vitamin-c/')
    expect(c.description).toMatch(/^ビタミンCが多い食べ物ランキング。ふだん1回に食べる量では、1位 .+ [\d.,]+mg、2位 .+ [\d.,]+mg、3位 .+ [\d.,]+mg。/)
    expect(c.description).toContain('野菜・果物')
    expect(c.description).toContain('1日の摂取量の目安')
    // 説明文の1位は、ページの一覧の1位と同じ食品
    const first = /^[^。]+。ふだん1回に食べる量では、1位 (.+?) [\d.,]+mg、/.exec(c.description)?.[1]
    const list = c.body.slice(c.body.indexOf('id="list-serving"'))
    // 食品のページがある食品は、名前がリンク
    expect(list.slice(0, list.indexOf('</li>'))).toMatch(new RegExp(`>${first!.replace(/[（）]/g, '\\$&')}(</a>)?</p>`))
  })

  it('成分のページの一覧には、成分表のままの名前（空白で区切った長い名前）を出さない', () => {
    // 落ちたときは、data/food-names.json の displayNames にふだんの呼び名を足して、foods.json を作り直す（scripts/import-mext.ts）
    const raw = new Set<string>()
    for (const key of NUTRIENT_GROUPS.flatMap((g) => g.keys)) {
      const data = nutrientPageData(key, catalog, prices)
      if (!data) continue
      const rows = [...data.lists.flatMap((l) => l.rows), ...data.groups.flatMap((g) => g.rows)]
      for (const r of rows) if (/\s/.test(r.food.displayName)) raw.add(`${r.food.id} ${r.food.displayName}`)
    }
    expect([...raw]).toEqual([])
  })

  it('成分のページの上位に、めずらしい食品でなく、身近な食品が並ぶ', () => {
    const top = (path: string) => /1位 (.+?) [\d.,]+/.exec(page(path).description)?.[1]
    expect(page('/nutrients/calcium/').description).not.toMatch(/どじょう|ほんもろこ/)
    expect(page('/nutrients/fat/').description).not.toContain('くじら')
    expect(top('/nutrients/omega-3/')).toBe('えごま油')
    expect(page('/nutrients/iron/').description).toContain('豚レバー')
    expect(page('/nutrients/iron/').description).not.toContain('副生物')
  })

  it('成分のページは、ランキングを1日の目安の表より上に出す', () => {
    for (const path of ['/nutrients/iron/', '/nutrients/protein/', '/nutrients/caffeine/', '/nutrients/monounsaturated-fat/']) {
      const body = page(path).body
      const firstList = body.indexOf('id="list-')
      expect(firstList, path).toBeGreaterThan(-1)
      expect(firstList, path).toBeLessThan(body.indexOf('id="reference"'))
    }
  })

  it('成分のページには、食品の種類べつの上位がある（1回の量の一覧のすぐあと）', () => {
    const c = page('/nutrients/vitamin-c/').body
    expect(c).toContain('食品の種類べつに見る、ビタミンCが多い食べ物')
    expect(c).toContain('ビタミンCが多い野菜</h3>')
    expect(c).toContain('ビタミンCが多い果物</h3>')
    expect(c.indexOf('id="list-serving"')).toBeLessThan(c.indexOf('id="by-group"'))
    expect(c.indexOf('id="by-group"')).toBeLessThan(c.indexOf('id="list-per100g"'))
    expect(c).toContain('href="#by-group"')
    expect(page('/nutrients/calcium/').body).toContain('カルシウムが多い牛乳・乳製品</h3>')
    expect(page('/nutrients/calories/').body).toContain('カロリーが高い肉</h3>')
    // 種類は6つまで、それぞれ5品まで
    for (const p of pages.filter((x) => /^\/nutrients\/[a-z0-9-]+\/$/.test(x.path))) {
      const start = p.body.indexOf('id="by-group"')
      if (start < 0) continue
      const section = p.body.slice(start, p.body.indexOf('</section>', start))
      const groups = section.split('<h3').slice(1)
      expect(groups.length, p.path).toBeGreaterThanOrEqual(2)
      expect(groups.length, p.path).toBeLessThanOrEqual(6)
      for (const g of groups) expect(g.split('<li').length - 1, p.path).toBeLessThanOrEqual(5)
    }
    // 飲み物にしか入っていないカフェインには出さない
    expect(page('/nutrients/caffeine/').body).not.toContain('id="by-group"')
  })

  it('成分のページには、その成分が多い料理があり、作り方のページへ行ける', () => {
    const c = page('/nutrients/vitamin-c/').body
    const start = c.indexOf('id="dishes"')
    expect(start).toBeGreaterThan(-1)
    const section = c.slice(start, c.indexOf('</section>', start))
    expect(section).toContain('ビタミンCが多い料理')
    const links = [...section.matchAll(/href="(\/dishes\/[a-z0-9-]+\/)"/g)].map((m) => m[1])
    expect(links).toHaveLength(10)
    for (const path of links) expect(pages.some((p) => p.path === path), path).toBe(true)
    // 量の多い順
    const amounts = [...section.matchAll(/<strong>([\d.,]+)<\/strong>/g)].map((m) => Number(m[1].replace(/,/g, '')))
    expect(amounts).toEqual([...amounts].sort((a, b) => b - a))
    expect(page('/nutrients/salt/').body).toContain('塩分が多い料理')
    // 料理が5品に満たない成分（カフェイン）には出さない
    expect(page('/nutrients/caffeine/').body).not.toContain('id="dishes"')
  })

  it('献立の例のページには、アプリで開くリンクがある', () => {
    const washoku = page('/menus/washoku/')
    expect(washoku.body).toContain('href="/balance/#menu=')
    expect(washoku.body).toContain('kcal')
  })

  it('はじめのページ（食品の検索）のタイトルは、さがされる言葉（食品・栄養素）からはじめる。名前の読み（もぐしる）は説明文とデータで伝える', () => {
    const top = page('/')
    expect(top.title).toBe('食品の栄養素を検索｜カロリー・たんぱく質・ビタミンがすぐわかる｜モグシル')
    expect(top.description).toContain('モグシル（もぐしる）')
    expect(top.jsonLd?.[0]).toMatchObject({ '@type': 'WebSite', name: 'モグシル', alternateName: expect.arrayContaining(['もぐしる', 'もぐシル', 'mogushiru']) })
    // 栄養バランス（/balance/）は、栄養計算でさがされる言葉から
    expect(page('/balance/').title).toBe('栄養計算・栄養バランスチェック（無料）｜料理を選ぶだけ｜モグシル')
    // ほかのページには入れない（サイトの名前は、はじめのページで伝える）
    expect(page('/balance/').jsonLd).toBeUndefined()
  })

  it('運営者の名前から、運営者のサイトに行ける（新しいタブでひらく）', () => {
    // 読みもののページの下の欄
    for (const path of ['/nutrients/', '/menus/washoku/', '/dishes/nikujaga/']) {
      expect(page(path).body).toContain('運営：<a href="https://heyteku.com/" target="_blank" rel="noopener"')
    }
    // 検索エンジン向けのデータにも、運営者のサイトを入れる
    expect(page('/').jsonLd?.[0]).toMatchObject({ publisher: { name: 'へいてく', url: 'https://heyteku.com/' } })
    expect(page('/dishes/nikujaga/').jsonLd?.[0]).toMatchObject({ author: { name: 'へいてく', url: 'https://heyteku.com/' } })
  })

  it('たんぱく質のページは、100円あたりの一覧を先に出し、身近な食品の1回分の値段を書く', () => {
    const protein = page('/nutrients/protein/')
    expect(protein.title).toBe('たんぱく質が多い食べ物ランキング｜1食分・100円あたりで比較')
    const yen = protein.body.indexOf('値段のわりにたんぱく質が多い食品（100円あたり）')
    expect(yen).toBeGreaterThan(-1)
    expect(yen).toBeLessThan(protein.body.indexOf('id="reference"'))
    expect(yen).toBeLessThan(protein.body.indexOf('ふだん1回に食べる量でたんぱく質が多い食品'))
    // 卵1個・納豆1パックの値段とたんぱく質（本文と説明文の両方）
    expect(protein.body).toMatch(/卵（生）1個（50g）は約\d+円で[\d.]+g/)
    expect(protein.description).toMatch(/納豆1パック（45g）は約\d+円で[\d.]+g/)
    expect(protein.body).toContain('小売物価統計調査')
    // 一覧の行にも1回分の値段
    expect(protein.body).toMatch(/・約<!-- -->\d+<!-- -->円（100gで約<!-- -->\d+<!-- -->円）|・約\d+円（100gで約\d+円）/)
    // ほかの成分は、これまでどおり1回の量から
    const iron = page('/nutrients/iron/')
    expect(iron.title).toBe('鉄分が多い食べ物ランキング｜1食分・100gあたりで比較')
    expect(iron.body.indexOf('ふだん1回に食べる量で鉄分が多い食品')).toBeLessThan(iron.body.indexOf('id="reference"'))
    expect(iron.body.indexOf('ふだん1回に食べる量で鉄分が多い食品')).toBeLessThan(iron.body.indexOf('値段のわりに鉄分が多い食品'))
  })

  it('市販品のページは、タイトル・見出し・説明文を「コンビニ昼ごはんの組み合わせ3例」でそろえ、見出しのすぐ下に比較表を置く', () => {
    const store = page('/menus/store-bought/')
    expect(store.title).toBe('コンビニ昼ごはんの組み合わせ3例｜セブン・ファミマ・ローソン｜モグシル')
    expect(store.description).toMatch(/^セブン・ファミマ・ローソンの昼ごはんをカロリー・たんぱく質・食塩で比較。商品や量を変えて、朝・晩を含む1日の栄養も試せます。/)
    const body = store.body
    expect(/<h1[^>]*>(.+?)<\/h1>/.exec(body)?.[1].replace(/<[^>]+>/g, '')).toBe('コンビニ昼ごはんの組み合わせ3例と1日の献立')
    // 比較表は、見出しのあと・くわしい説明や内訳より前
    const table = body.indexOf('id="konbini-compare"')
    expect(table).toBeGreaterThan(body.indexOf('</h1>'))
    expect(table).toBeLessThan(body.indexOf('id="konbini-lunch"'))
    expect(table).toBeLessThan(body.indexOf('買ってきたものを取り入れた'))
    const compare = body.slice(table, body.indexOf('</section>', table))
    // 3つの組み合わせの合計（カロリー・たんぱく質・食塩相当量）と、内訳へのリンク
    const rows = [...compare.matchAll(/<a href="#(lunch-[a-z-]+)"[^>]*>(.+?)<\/a><\/th><td[^>]*>(\d+)<span[^>]*> kcal<\/span><\/td><td[^>]*>([\d.]+)<span[^>]*> g<\/span><\/td><td[^>]*>([\d.]+)<span/g)]
    expect(rows.map((r) => r[1])).toEqual(['lunch-konbini', 'lunch-konbini-famima', 'lunch-konbini-lawson'])
    expect(rows.map((r) => r[2].replace(/<[^>]+>/g, ''))).toEqual(['セブン-イレブンのおにぎりとサラダ', 'ファミリーマートのおにぎりとサラダ', 'ローソンのサンドイッチとサラダ'])
    for (const r of rows) {
      expect(body).toContain(`id="${r[1]}"`)
      // 表の合計は、内訳の「昼ごはんの合計」と同じ数字
      const card = body.slice(body.indexOf(`id="${r[1]}"`))
      const total = card.slice(card.indexOf('昼ごはんの合計'), card.indexOf('</tfoot>'))
      expect(total.replace(/<!-- -->/g, '')).toContain(`>${r[3]} kcal<`)
      expect(total.replace(/<!-- -->/g, '')).toContain(`>${r[4]} g<`)
    }
    // 1例の合計であること（平均や優劣ではない）と、値を取った日を、表のそばに書く
    expect(compare).toContain('各社の商品で組んだ1例の合計です（各社の平均や優劣ではありません）')
    expect(compare.replace(/<!-- -->/g, '')).toMatch(/各社公式サイトの栄養成分表示（\d{4}-\d{2}-\d{2} 時点）/)
    expect(body).not.toContain('目安に合いように')
    expect(body).toContain('食塩が目安に合うように量を決めています')
    expect(page('/menus/washoku/').body).toContain('食塩が目安に合い、ビタミンやミネラルもほぼ目安に届くように量を決めています')
  })

  it('市販品のページには、コンビニ3社の昼ごはんの組み合わせが、商品名・カロリー・たんぱく質・食塩つきである', () => {
    const store = page('/menus/store-bought/')
    expect(store.body).toContain('組み合わせごとの商品と内訳')
    for (const name of ['セブン-イレブン', 'ファミリーマート', 'ローソン']) expect(store.body).toContain(`${name}の`)
    for (const id of ['konbini', 'konbini-famima', 'konbini-lawson']) {
      expect(store.body).toContain(`href="/balance/#menu=${id}"`)
      expect(store.body).toContain(`href="#${id}"`)
      expect(store.body).toContain(`id="${id}"`)
    }
    expect(store.body).toContain('昼ごはんの合計')
    // 商品名から各社の商品ページ（出典）に行ける
    expect(store.body).toMatch(/href="https:\/\/www\.sej\.co\.jp\/products\/[^"]+" rel="noopener"/)
    // ほかのジャンルのページには出さない
    expect(page('/menus/washoku/').body).not.toContain('コンビニ昼ごはん')
    expect(page('/menus/washoku/').body).not.toContain('id="konbini-compare"')
  })

  it('読みもののページとはじめのページには、ページごとの共有の画像がある', () => {
    const withOg = pages.filter((p) => p.og)
    expect(withOg.map((p) => p.path).sort()).toEqual(pages.filter((p) => p.kind === 'static' || p.path === '/').map((p) => p.path).sort())
    expect(new Set(withOg.map((p) => p.og!.path)).size).toBe(withOg.length)
    for (const p of withOg) {
      expect(p.og!.path).toMatch(/^\/og\/[a-z0-9-]+\.png$/)
      expect(p.og!.alt.length).toBeGreaterThan(10)
      expect(p.og!.card.title.length).toBeLessThanOrEqual(24)
      // 絵は public にあるもの
      for (const src of [...(p.og!.card.icons ?? []), ...(p.og!.card.rows ?? []).map((r) => r.image), ...(p.og!.card.hero ? [p.og!.card.hero] : [])]) expect(existsSync(new URL(`../../public${src}`, import.meta.url)), src).toBe(true)
    }
    const protein = page('/nutrients/protein/').og!.card
    expect(protein.rows).toHaveLength(3)
    expect(protein.sub).toContain('100円あたり')
  })
})

describe('HTML のひな形への差しこみ', () => {
  it('アプリの画面は、プログラムを読んだうえで最初の字を入れる', () => {
    const out = renderDocument(TEMPLATE, page('/balance/'))
    expect(out).toContain('<link rel="canonical" href="https://mogushiru.app/balance/" />')
    expect(out).toContain('<meta property="og:url" content="https://mogushiru.app/balance/" />')
    expect(out).toContain('src="/assets/index-abc.js"')
    expect(out).toMatch(/<div id="root">.+<\/div>/s)
  })

  it('アプリの画面の最初の HTML には、その画面の見出し（h1）が1つあり、ロゴは見出しにしない', () => {
    const headings: Record<string, string> = {
      '/': '食品の栄養素を検索',
      '/balance/': '料理を選ぶだけで、1日の栄養バランスがわかる',
      '/ranking/': 'ランキングを並べ替え',
      '/customize/': '料理をアレンジ',
    }
    for (const [path, heading] of Object.entries(headings)) {
      const h1 = [...page(path).body.matchAll(/<h1[^>]*>(.*?)<\/h1>/g)].map((m) => m[1])
      expect(h1, path).toEqual([heading])
    }
  })

  it('はじめのページの最初の HTML に、コンビニ昼ごはんと、100円あたりのたんぱく質のページへのリンクがある', () => {
    const top = page('/').body
    expect(top).toMatch(/<a href="\/menus\/store-bought\/"[^>]*>コンビニ昼ごはん[^<]*<\/a>/)
    expect(top).toMatch(/<a href="\/nutrients\/protein\/"[^>]*>100円あたりのたんぱく質[^<]*<\/a>/)
    for (const path of ['/nutrients/', '/menus/', '/dishes/']) expect(top).toContain(`href="${path}"`)
  })

  it('ランキングを並べ替える画面（/ranking/）は検索に載せない：最初の HTML に noindex、canonical は自分のまま、サイトマップに入れない', () => {
    const out = renderDocument(TEMPLATE, page('/ranking/'))
    expect(out).toContain('<meta name="robots" content="noindex" />')
    expect(out).toContain('<link rel="canonical" href="https://mogushiru.app/ranking/" />')
    // head の中に、プログラムより前に書く
    expect(out.indexOf('name="robots"')).toBeLessThan(out.indexOf('</head>'))
    const xml = sitemapXml(pages)
    expect(xml).not.toContain('/ranking/')
    // ほかの画面・読みもののページには付けない（同じアプリなので、1ページずつ確かめる）
    const noindex = pages.filter((p) => renderDocument(TEMPLATE, p).includes('noindex')).map((p) => p.path)
    expect(noindex).toEqual(['/ranking/'])
    expect(xml.match(/<loc>/g)).toHaveLength(pages.length - 1)
    for (const path of ['/', '/balance/', '/customize/', '/about/', '/nutrients/']) expect(xml).toContain(`<loc>https://mogushiru.app${path}</loc>`)
    expect(xml).toContain('<loc>https://mogushiru.app/foods/</loc>')
    // サイトの中のリンクは残す：成分のページの「くらべ方や種類を変えて見る」と、一覧の「条件を変えて並べ替える」
    expect(page('/nutrients/iron/').body).toContain('href="/ranking/#n=iron"')
    expect(page('/nutrients/').body).toMatch(/<a href="\/ranking\/"[^>]*>条件を変えて並べ替える<\/a>/)
  })

  it('本文の書体の CSS は、読みもののページは HTML から読み、アプリの画面はプログラムがあとで読む（src/fonts.ts）', () => {
    const fonts = '/assets/fonts-abc.css'
    for (const p of [page('/nutrients/iron/'), page('/foods/natto/'), NOT_FOUND_PAGE()]) {
      const out = renderDocument(TEMPLATE, p, fonts)
      expect(out, p.path).toContain(`<link rel="stylesheet" crossorigin href="${fonts}">`)
      // 見た目の CSS のあと
      expect(out.indexOf('index-abc.css'), p.path).toBeLessThan(out.indexOf(fonts))
    }
    for (const p of pages.filter((x) => x.kind === 'app')) expect(renderDocument(TEMPLATE, p, fonts), p.path).not.toContain(fonts)
  })

  it('はじめのページ（食品の検索）は、食材のデータをプログラムを待たずに読みはじめる', () => {
    expect(renderDocument(TEMPLATE, page('/'))).toContain('<link rel="preload" href="/data/foods.json" as="fetch" crossorigin />')
    for (const path of ['/balance/', '/ranking/', '/nutrients/iron/']) expect(renderDocument(TEMPLATE, page(path)), path).not.toContain('rel="preload" href="/data/')
  })

  it('読みもののページは、アプリのプログラムを読まず、パンくずを入れる', () => {
    const out = renderDocument(TEMPLATE, page('/nutrients/iron/'))
    expect(out).not.toContain('index-abc.js')
    expect(out).not.toContain('vendor-abc.js')
    expect(out).toContain('index-abc.css')
    expect(out).toContain('"@type":"BreadcrumbList"')
    expect(out).not.toContain('<div id="root">')
  })

  it('共有の画像と、はじめのページのサイト名のデータを入れる', () => {
    const iron = renderDocument(TEMPLATE, page('/nutrients/iron/'))
    expect(iron).toContain('<meta property="og:image" content="https://mogushiru.app/og/nutrients-iron.png" />')
    expect(iron).not.toContain('もとの画像の説明')
    // はじめのページ（食品の検索）は、その画像。ほかのアプリの画面は、サイト共通の画像のまま
    const top = renderDocument(TEMPLATE, page('/'))
    expect(top).toContain('<meta property="og:image" content="https://mogushiru.app/og/top.png" />')
    expect(renderDocument(TEMPLATE, page('/balance/'))).toContain('<meta property="og:image" content="https://mogushiru.app/og-image.png" />')
    expect(top).toContain('"@type":"WebSite"')
    expect(top).toContain('"alternateName":["もぐしる","もぐシル","mogushiru"]')
  })

  it('404 は検索に載せない', () => {
    const out = renderDocument(TEMPLATE, NOT_FOUND_PAGE())
    expect(out).toContain('<meta name="robots" content="noindex" />')
    expect(out).not.toContain('rel="canonical"')
  })

  it('タイトルの記号はエスケープする', () => {
    const p: SitePage = { path: '/x/', title: 'A & B <C>', description: '"引用"', kind: 'static', body: '<p>x</p>' }
    const out = renderDocument(TEMPLATE, p)
    expect(out).toContain('<title>A &amp; B &lt;C&gt;</title>')
    expect(out).toContain('content="&quot;引用&quot;"')
  })

  it('ひな形の目印がなくなっていたら、書き出しを止める', () => {
    expect(() => renderDocument('<html></html>', page('/'))).toThrow()
  })

  it('サイトマップには 404 を入れない', () => {
    const xml = sitemapXml([...pages, NOT_FOUND_PAGE()])
    expect(xml).toContain('<loc>https://mogushiru.app/nutrients/iron/</loc>')
    expect(xml).not.toContain('404')
  })

  it('サイトマップの更新日は、渡された日付だけを書く（日付のないページには書かない）', () => {
    const xml = sitemapXml(pages, { '/nutrients/iron/': '2026-11-13' })
    expect(xml).toContain('<loc>https://mogushiru.app/nutrients/iron/</loc>\n    <lastmod>2026-11-13</lastmod>')
    expect(xml.match(/<lastmod>/g)).toHaveLength(1)
    expect(sitemapXml(pages)).not.toContain('<lastmod>')
  })

  it('読みもののページからアプリを開くリンクは、? を使わない（検索エンジンが別のページとして読みに来ないように）', () => {
    for (const p of pages) expect(p.body, p.path).not.toMatch(/href="\/[^"#]*\?/)
  })

  it('献立の例の料理の名前から、作り方のページへ行ける', () => {
    const washoku = page('/menus/washoku/')
    const links = [...washoku.body.matchAll(/href="(\/dishes\/[a-z0-9-]+\/)"/g)].map((m) => m[1])
    expect(links.length).toBeGreaterThan(10)
    for (const path of links) expect(pages.some((p) => p.path === path), path).toBe(true)
    expect(washoku.body).toContain('下線のある料理は、名前からカロリー・栄養と作り方のページを開けます。')
  })

  it('献立の例の料理の「×1.1」には、重さか「人前」を書き添える（ごはん×1.1（約165g）・サーモン丼×1.2人前）', () => {
    const body = page('/menus/washoku/').body.replace(/<!-- -->/g, '').replace(/<[^>]+>/g, '')
    expect(body).toMatch(/ごはん×\d\.\d（約\d+g）/)
    expect(body).toMatch(/サーモン丼×\d\.\d人前/)
    // 献立の中に、「×1.1」だけで終わるものはない（上の説明の「×1.2」は別）
    expect(body.replace('料理の「×1.2」は', '')).not.toMatch(/×\d(\.\d)?(?!\.?\d|（約|人前)/)
    expect(body).toContain('料理の「×1.2」は、1人前の1.2倍の量です。')
  })

  it('献立の例のページの上に目次があり、名前からその献立のところへ移れる', () => {
    for (const p of pages.filter((p) => /^\/menus\/[a-z0-9-]+\/$/.test(p.path))) {
      // スマホ用（たたんである）と広い画面用（いつも出ている）の2つ。中身は同じ
      const tocs = [...p.body.matchAll(/<nav aria-label="このページの献立"[^>]*>(.+?)<\/nav>/g)].map((m) => [...m[1].matchAll(/href="#([a-z0-9-]+)"/g)].map((l) => l[1]))
      expect(tocs.length, p.path).toBe(2)
      expect(tocs[1], p.path).toEqual(tocs[0])
      const links = tocs[0]
      const cards = [...p.body.matchAll(/<li id="([a-z0-9-]+)"/g)].map((m) => m[1])
      expect(links.length, p.path).toBeGreaterThan(2)
      // 目次の行き先は、どれもページの中の献立で、並びも同じ
      expect(cards.filter((id) => links.includes(id)), p.path).toEqual(links)
      expect(p.body, p.path).toContain(`目次：このページの献立（${links.length}種）`)
      expect(p.body, p.path).toMatch(/<details class="[^"]*sm:hidden">\s*<summary[^>]*>目次/)
      expect(p.body, p.path).toMatch(/<nav aria-label="このページの献立" class="[^"]*hidden [^"]*sm:block">/)
    }
  })
})

describe('料理のカロリー・栄養と作り方のページ', () => {
  const dishPages = pages.filter((p) => /^\/dishes\/[a-z0-9-]+\/$/.test(p.path))
  const h1 = (p: SitePage) => /<h1[^>]*>(.+?)<\/h1>/.exec(p.body)?.[1].replace(/<[^>]+>/g, '') ?? ''
  // 1人前の成分の表の行（成分の名前 → 量と割合の字）
  const tableRows = (p: SitePage) => {
    const table = /<table[\s\S]*?<\/table>/.exec(p.body)?.[0] ?? ''
    return [...table.matchAll(/<tr[^>]*><th scope="row"[^>]*>(.*?)<\/th><td[^>]*>(.*?)<\/td><td[^>]*>(.*?)<\/td><\/tr>/g)].map((m) => ({
      name: m[1].replace(/<[^>]+>/g, ''),
      amount: m[2].replace(/<[^>]+>/g, ''),
      percent: m[3].replace(/<[^>]+>/g, ''),
    }))
  }

  it('作り方のある料理（郷土料理をのぞく）ごとにページがあり、一覧からすべてにリンクする', () => {
    const withRecipe = [...catalog.dishes.values()].filter((d) => d.recipe && !d.source && !['drink', 'alcohol'].includes(d.category))
    expect(dishPages.length).toBe(withRecipe.length)
    expect(dishPages.length).toBeGreaterThanOrEqual(250)
    const index = page('/dishes/')
    for (const p of dishPages) expect(index.body).toContain(`href="${p.path}"`)
  })

  it('タイトル・見出し・説明文は、カロリーと栄養からはじめる（どの料理も同じ型）', () => {
    const saba = page('/dishes/saba-misoni/')
    expect(saba.title).toMatch(/^さばの味噌煮のカロリー・栄養（1人前\d+kcal）と作り方｜モグシル$/)
    expect(h1(saba)).toBe('さばの味噌煮のカロリー・栄養と作り方')
    expect(saba.description).toMatch(/^さばの味噌煮は1人前\d+kcal、たんぱく質[\d.]+g、脂質[\d.]+g、食塩[\d.]+g。ビタミン・ミネラルなど26成分と、2人分の作り方（約\d+分）も載せています。$/)
    for (const p of dishPages) {
      const name = catalog.dishes.get(p.path.split('/')[2])!.name
      expect(p.title, p.path).toMatch(/のカロリー・栄養（1人前\d+kcal）と作り方｜モグシル$/)
      expect(p.title.startsWith(`${name}のカロリー・栄養（1人前`), p.path).toBe(true)
      expect(h1(p), p.path).toBe(`${name}のカロリー・栄養と作り方`)
      expect(p.description.startsWith(`${name}は1人前`), p.path).toBe(true)
      // 共有の画像の見出しも、カロリー・栄養
      expect(p.og!.card.title, p.path).toBe(`${name}のカロリー・栄養`)
      expect(p.og!.card.badge, p.path).toMatch(/^1人前 \d+ kcal$/)
    }
    // 一覧・パンくず・フッターでの呼び名は「料理のカロリー・栄養」
    const index = page('/dishes/')
    expect(index.title).toBe(`料理のカロリー・栄養と作り方（${dishPages.length}品）｜モグシル`)
    expect(h1(index)).toBe(`料理のカロリー・栄養と作り方（${dishPages.length}品）`)
    expect(index.crumbs?.at(-1)?.name).toBe('料理のカロリー・栄養')
    expect(saba.crumbs?.[1]).toEqual({ name: '料理のカロリー・栄養', path: '/dishes/' })
    expect(saba.body).toContain('<a href="/dishes/" class="underline decoration-ink-soft/40 underline-offset-2">料理のカロリー・栄養</a>')
    for (const p of [saba, index]) expect(p.body).not.toContain('料理の作り方')
  })

  it('1人前の栄養 → 材料（2人分） → つくり方 の順に並び、アプリで開くリンクがある', () => {
    const p = page('/dishes/nikujaga/')
    const at = (text: string) => p.body.indexOf(text)
    expect(at('id="nutrition"')).toBeGreaterThan(0)
    expect(at('id="nutrition"')).toBeLessThan(at('id="ingredients"'))
    expect(at('id="ingredients"')).toBeLessThan(at('id="steps"'))
    expect(p.body).toContain('肉じゃが 1人前の栄養')
    expect(p.body).toContain('材料（2人分）')
    expect(p.body).toContain('つくり方')
    // ページの上から、それぞれの場所へとべる
    for (const id of ['nutrition', 'ingredients', 'steps']) expect(p.body).toContain(`href="#${id}"`)
    expect(p.body).toContain('href="/customize/#dish=nikujaga"')
    // 同じカテゴリのほかの料理へのリンク
    expect(p.body).toContain('ほかの主菜のカロリー・栄養')
  })

  it('どの料理にも、26成分の量と1日の目安に対する割合の表がある', () => {
    for (const p of dishPages) {
      const rows = tableRows(p)
      expect(rows.length, p.path).toBe(26)
      expect(new Set(rows.map((r) => r.name.replace('※', ''))).size, p.path).toBe(26)
      for (const r of rows) {
        expect(r.amount, `${p.path} ${r.name}`).toMatch(/^[\d,.]+ (kcal|g|mg|µg|mgNE)$/)
        expect(r.percent, `${p.path} ${r.name}`).toMatch(/^(—|(目安|上限)の[\d,.]+%)$/)
      }
      // 目安の条件と出典を添える
      expect(p.body, p.path).toContain('30〜49歳・女性')
      expect(p.body, p.path).toContain('日本人の食事摂取基準（2025年版）')
      expect(p.body, p.path).toContain('日本食品標準成分表（八訂）増補2023年')
    }
    const rows = tableRows(page('/dishes/saba-misoni/'))
    expect(rows.map((r) => r.name.replace('※', ''))).toEqual([
      ...['エネルギー', 'たんぱく質', '脂質', '炭水化物', '食物繊維'],
      ...['カルシウム', '鉄', 'カリウム', 'マグネシウム', '亜鉛'],
      ...['ビタミンA', 'ビタミンD', 'ビタミンE', 'ビタミンB1', 'ビタミンB2', 'ナイアシン', 'ビタミンB6', '葉酸', 'ビタミンC'],
      ...['n-3系脂肪酸', 'n-6系脂肪酸', '一価不飽和脂肪酸', '多価不飽和脂肪酸'],
      ...['食塩相当量', '飽和脂肪酸', 'カフェイン'],
    ])
    // とりたい成分は目安、とりすぎに気をつけたい成分は上限に対する割合。1日の量の目安がない成分は「—」
    const by = Object.fromEntries(rows.map((r) => [r.name.replace('※', ''), r]))
    expect(by['エネルギー'].percent).toMatch(/^目安の/)
    expect(by['食塩相当量'].percent).toMatch(/^上限の/)
    expect(by['脂質'].percent).toBe('—')
    // 表の量は、ページの上の数字・説明文と同じ
    const saba = page('/dishes/saba-misoni/')
    const kcal = /1人前(\d+)kcal/.exec(saba.description)![1]
    expect(by['エネルギー'].amount).toBe(`${kcal} kcal`)
    expect(saba.description).toContain(`たんぱく質${by['たんぱく質'].amount.replace(' g', '')}g`)
    expect(saba.description).toContain(`食塩${by['食塩相当量'].amount.replace(' g', '')}g`)
  })

  it('レシピのデータ（Recipe）に、材料・手順・時間・1人前の栄養と画像がある', () => {
    const ld = page('/dishes/nikujaga/').jsonLd?.[0] as Record<string, unknown>
    expect(ld).toMatchObject({ '@type': 'Recipe', name: '肉じゃが', recipeYield: '2人分', url: 'https://mogushiru.app/dishes/nikujaga/', inLanguage: 'ja' })
    expect((ld.recipeIngredient as string[]).length).toBeGreaterThan(3)
    expect((ld.recipeInstructions as { text: string }[])[0].text).toMatch(/。$/)
    expect(ld.totalTime).toMatch(/^PT\d+M$/)
    expect(ld.nutrition).toMatchObject({ servingSize: '1人前', calories: expect.stringMatching(/^\d+ kcal$/) })
  })

  it('レシピのデータに、料理の種類・キーワード・手順の名前とリンクがある', () => {
    const p = page('/dishes/nikujaga/')
    const ld = p.jsonLd?.[0] as Record<string, unknown>
    expect(ld.recipeCuisine).toBe('和食')
    // キーワードは、おもな材料（調味料はのぞく）とかかる時間。種類（主菜・和食）とは重ねない
    expect(ld.keywords).toBe('じゃがいも, たまねぎ, 牛もも肉, 30分以内, 200kcal以下')
    const steps = ld.recipeInstructions as { name: string; text: string; url: string }[]
    steps.forEach((step, i) => {
      // 名前は手順のはじめの1文。リンク先は、ページの中のその手順
      expect(step.text.startsWith(step.name)).toBe(true)
      expect(step.name).not.toContain('。')
      expect(step.url).toBe(`https://mogushiru.app/dishes/nikujaga/#step-${i + 1}`)
      expect(p.body).toContain(`id="step-${i + 1}"`)
    })
    // 画面にも料理の種類を出す（データだけに書かない）
    expect(p.body).toContain('>和食・主菜</p>')
    expect(page('/dishes/mapo-tofu/').body).toContain('>中華料理・主菜</p>')
  })

  it('どの料理にも料理の種類があり、キーワードが2つ以上ある', () => {
    const ids = dishPages.map((p) => p.path.split('/')[2])
    // 一覧（dishCuisine.ts）と作り方のページが、ちょうど合っている
    expect([...CUISINE_DISH_IDS].sort()).toEqual([...ids].sort())
    for (const p of dishPages) {
      const ld = p.jsonLd?.[0] as { recipeCuisine?: string; recipeCategory: string; keywords: string }
      expect(ld.recipeCuisine, p.path).toBeTruthy()
      const words = ld.keywords.split(', ')
      expect(words.length, p.path).toBeGreaterThanOrEqual(2)
      expect(new Set(words).size, p.path).toBe(words.length)
      expect(words, p.path).not.toContain(ld.recipeCategory)
      expect(words, p.path).not.toContain(ld.recipeCuisine)
    }
  })

  it('レシピ用の画像は、料理の絵を大きく置いた3つの形（1:1・4:3・16:9）。写真は使わない', () => {
    for (const p of dishPages) {
      const id = p.path.split('/')[2]
      const ld = p.jsonLd?.[0] as { image: string[] }
      expect(ld.image, p.path).toEqual(['1x1', '4x3', '16x9'].map((n) => `https://mogushiru.app/recipe-images/${id}-${n}.png`))
      expect(p.images?.map((i) => `https://mogushiru.app${i.path}`), p.path).toEqual(ld.image)
      expect(p.images?.map((i) => i.width / i.height), p.path).toEqual([1, 4 / 3, 16 / 9])
      for (const i of p.images!) {
        expect(i.width, p.path).toBeGreaterThanOrEqual(1200)
        expect(existsSync(new URL(`../../public${i.illustration}`, import.meta.url)), i.illustration).toBe(true)
      }
      // 共有の画像（og:image）は、字の入った別の画像
      expect(ld.image).not.toContain(`https://mogushiru.app${p.og!.path}`)
    }
    expect(pages.filter((p) => p.images).length).toBe(dishPages.length)
  })

  it('レシピのデータに、公開した日と中身が最後に変わった日を書く（日付は data/sitemap-lastmod.json から）', () => {
    const p = { ...page('/dishes/nikujaga/'), dates: { published: '2026-11-14', modified: '2026-11-21' } }
    const out = renderDocument(TEMPLATE, p)
    const recipe = [...out.matchAll(/<script type="application\/ld\+json">(.+?)<\/script>/g)].map((m) => JSON.parse(m[1]) as Record<string, unknown>).find((d) => d['@type'] === 'Recipe')!
    expect(recipe).toMatchObject({ datePublished: '2026-11-14', dateModified: '2026-11-21' })
    // パンくずなど、ほかのデータには書かない。日付のないとき（テストなど）は、レシピにも書かない
    expect(out.match(/datePublished/g)).toHaveLength(1)
    expect(renderDocument(TEMPLATE, page('/dishes/nikujaga/'))).not.toContain('datePublished')
  })

  it('一覧のページに、料理のページの並び（ItemList）がある', () => {
    const ld = page('/dishes/').jsonLd?.[0] as { '@type': string; numberOfItems: number; itemListElement: { position: number; url: string; name: string }[] }
    expect(ld['@type']).toBe('ItemList')
    expect(ld.numberOfItems).toBe(dishPages.length)
    expect(ld.itemListElement.map((i) => i.url).sort()).toEqual(dishPages.map((p) => `https://mogushiru.app${p.path}`).sort())
    expect(ld.itemListElement.map((i) => i.position)).toEqual(dishPages.map((_, i) => i + 1))
    // 並びは、ページに出ている順
    const index = page('/dishes/').body
    const shown = [...index.matchAll(/href="(\/dishes\/[a-z0-9-]+\/)"/g)].map((m) => `https://mogushiru.app${m[1]}`)
    expect(ld.itemListElement.map((i) => i.url)).toEqual(shown)
  })

  // 一覧のページの、料理の行に書いた値（public/dish-index.js が読む）
  const indexRows = [...page('/dishes/').body.matchAll(/<li data-key="([^"]*)" data-kcal="(\d+)" data-protein="([\d.]+)" data-salt="([\d.]+)" data-min="(\d+)"/g)].map((m) => ({
    key: m[1],
    kcal: Number(m[2]),
    protein: Number(m[3]),
    salt: Number(m[4]),
    min: Number(m[5]),
  }))

  it('一覧のページの料理の行に、さがす・しぼりこむ・並べかえるための値がある（名前と読み・カロリー・たんぱく質・食塩・時間）', () => {
    const index = page('/dishes/')
    expect(indexRows.length).toBe(dishPages.length)
    // 名前でも読みでも見つかる。カタカナはひらがなにそろえ、区切りの「・」は入れない
    expect(indexRows.map((r) => r.key)).toContain('鶏の唐揚げ からあげ とりのからあげ')
    expect(indexRows.map((r) => r.key)).toContain('かれーらいす かれーらいす')
    expect(indexRows.map((r) => r.key)).toContain('焼き鳥(ねぎまたれ) やきとり ねぎま たれ')
    for (const r of indexRows) expect(r.key).not.toMatch(/[ァ-ヶA-Z・]/)
    // 行には、カロリーとたんぱく質をいつも出す。食塩・時間は、それでしぼりこむ・並べかえる間だけ（ふだんはかくす）
    const karaage = /<li data-key="鶏の唐揚げ[^>]*>(.+?)<\/li>/.exec(index.body)![1].replace(/<!-- -->/g, '')
    expect(karaage.replace(/<\/span>/g, '|').replace(/<[^>]+>/g, '')).toMatch(/^鶏の唐揚げ\d+ kcal\|たんぱく質 \d+\.\d g\|食塩 \d+\.\d g\|\d+分\|/)
    expect(karaage).toMatch(/<span class="hidden [^"]*">食塩 /)
    expect(karaage).toMatch(/<span class="hidden [^"]*">\d+分/)
  })

  it('一覧のページに、名前の検索・しぼりこみ・並べかえのフォームがある。どの条件でも、料理が10品より多く残る', () => {
    const index = page('/dishes/')
    const form = /<form data-dish-filter=""[^>]*>(.+?)<\/form>/.exec(index.body)![1]
    expect(form).toMatch(/<input type="search"[^>]* name="q"/)
    // しぼりこみの数字は、フォームに書いてプログラムへ渡す
    const boxes = [...form.matchAll(/<input type="checkbox"([^>]*)>/g)].map((m) => Object.fromEntries([...m[1].matchAll(/ (data-key|data-min|data-max|value)="([^"]*)"/g)].map((a) => [a[1], a[2]])))
    expect(boxes).toEqual(INDEX_FILTERS.map((f) => ({ value: f.id, 'data-key': f.key, ...(f.min === undefined ? {} : { 'data-min': String(f.min) }), ...(f.max === undefined ? {} : { 'data-max': String(f.max) }) })))
    for (const f of INDEX_FILTERS) {
      const left = indexRows.filter((r) => (f.min === undefined || r[f.key] >= f.min) && (f.max === undefined || r[f.key] <= f.max))
      expect(left.length, f.label).toBeGreaterThan(10)
      expect(left.length, f.label).toBeLessThan(indexRows.length)
    }
    expect([...form.matchAll(/<option value="([^"]*)"/g)].map((m) => m[1])).toEqual(['', 'kcal:asc', 'protein:desc', 'salt:asc', 'min:asc'])
    // プログラムを動かさない設定のブラウザでは、使えないフォームを出さない
    expect(index.body).toMatch(/<form data-dish-filter=""[^>]*class="[^"]*noscript:hidden/)
  })

  it('一覧のページは、アプリのプログラムは読まず、検索・しぼりこみの小さなプログラムだけを読む', () => {
    const out = renderDocument(TEMPLATE, page('/dishes/'))
    expect(out).not.toContain('type="module"')
    expect(out.match(/<script src="[^"]+"[^>]*>/g)).toEqual(['<script src="/dish-index.js" defer>'])
    expect(existsSync(new URL('../../public/dish-index.js', import.meta.url))).toBe(true)
    expect(renderDocument(TEMPLATE, page('/dishes/karaage/'))).not.toMatch(/<script src=/)
  })

  it('動画・評価など、ページにないものはレシピのデータに書かない', () => {
    for (const p of dishPages) {
      const ld = p.jsonLd?.[0] as Record<string, unknown>
      expect(ld).not.toHaveProperty('video')
      expect(ld).not.toHaveProperty('aggregateRating')
    }
  })

  it('style 属性を使わない（CSP で止められるため）', () => {
    for (const p of [...dishPages, page('/dishes/')]) expect(p.body).not.toContain('style=')
  })

  it('この料理に多い栄養素から、その成分のランキングのページへ行ける（3つまで、1日の目安に対する割合の大きい順）', () => {
    const p = page('/dishes/goya-champuru/')
    expect(p.body).toContain('この料理に多い栄養素')
    const rich = [...p.body.matchAll(/href="(\/nutrients\/[a-z0-9-]+\/)"[^>]*>([^<]+)<\/a><span[^>]*>[^<]*<span[^>]*>（目安の(?:<!-- -->)?(\d+)(?:<!-- -->)?%）/g)].map((m) => ({ path: m[1], name: m[2], percent: Number(m[3]) }))
    expect(rich.length).toBeGreaterThanOrEqual(1)
    expect(rich.length).toBeLessThanOrEqual(3)
    expect(rich.map((r) => r.percent)).toEqual([...rich.map((r) => r.percent)].sort((a, b) => b - a))
    for (const r of rich) {
      expect(r.percent).toBeGreaterThanOrEqual(20)
      expect(pages.some((x) => x.path === r.path), r.path).toBe(true)
    }
    // どの成分のページにも、料理のページのどれかからリンクがある…とは限らないが、主な成分には届く
    const linked = new Set(dishPages.flatMap((d) => [...d.body.matchAll(/href="(\/nutrients\/[a-z0-9-]+\/)"/g)].map((m) => m[1])))
    for (const path of ['/nutrients/protein/', '/nutrients/vitamin-c/', '/nutrients/iron/', '/nutrients/calcium/']) expect(linked, path).toContain(path)
  })
})

describe('このサイトについて（/about/）', () => {
  const about = page('/about/')
  const text = (html: string) => html.replace(/<!-- -->/g, '').replace(/<[^>]+>/g, '')
  const main = /<main>[\s\S]*<\/main>/.exec(about.body)![0]

  it('読みもののページ：プログラムを動かさなくても、本文が最初の HTML で読める', () => {
    expect(about.kind).toBe('static')
    expect(about.title).toBe('このサイトについて｜モグシル')
    const out = renderDocument(TEMPLATE, about)
    expect(out).not.toContain('type="module"')
    expect(out).not.toContain('読み込み中')
    expect([...about.body.matchAll(/<h1[^>]*>(.*?)<\/h1>/g)].map((m) => m[1])).toEqual(['このサイトについて'])
    expect([...main.matchAll(/<h2[^>]*>(.*?)<\/h2>/g)].map((m) => m[1])).toEqual(['モグシルとは', '運営者', '数値の確かめ方', '使うときの注意', 'プライバシー', '広告', '出典とライセンス', 'お問い合わせ'])
    expect(sitemapXml(pages)).toContain('<loc>https://mogushiru.app/about/</loc>')
  })

  it('運営者がだれかを書き、運営者のサイトとお問い合わせへ行ける', () => {
    const body = text(main)
    expect(body).toContain('モグシルは、へいてくが運営しています。へいてくは、スマートフォンアプリとWebサイトをつくる個人の開発スタジオです。')
    expect(main).toMatch(/<a href="https:\/\/heyteku\.com\/" target="_blank" rel="noopener"[^>]*>へいてく<\/a>/)
    expect(main).toMatch(/<a href="https:\/\/docs\.google\.com\/forms\/[^"]+" target="_blank" rel="noopener noreferrer"[^>]*>お問い合わせフォーム<\/a>/)
  })

  it('数値をどう作り、どう確かめているかと、読む人が自分で確かめる方法を書く', () => {
    const body = text(main)
    for (const word of ['食材', '料理', '市販品', '1日の目安', '自動のテスト', '自分で確かめるには']) expect(body, word).toContain(word)
    expect(body).toContain('成分表で測られていない成分は、0 にせず「値なし」として扱います。')
    expect(body).toContain('エネルギー・たんぱく質・脂質・炭水化物・食塩相当量の5つがそろわない商品は入れていません。')
    expect(main).toMatch(/<a href="https:\/\/fooddb\.mext\.go\.jp\/"[^>]*>食品成分データベース<\/a>/)
    expect(main).toMatch(/<a href="https:\/\/github\.com\/2heytech\/mogushiru"[^>]*>GitHub<\/a>/)
  })

  it('上の目次から、ページの中の見出しへ行ける', () => {
    const ids = [...main.matchAll(/<h2 id="([^"]+)"/g)].map((m) => m[1])
    const jumps = [...main.matchAll(/<a href="#([^"]+)"/g)].map((m) => m[1])
    expect(ids).toHaveLength(8)
    for (const id of ids) expect(jumps, id).toContain(id)
    for (const id of jumps) expect(ids, id).toContain(id)
  })

  it('どのページのフッターからも、ふつうのリンクで行ける（アプリの画面からも）', () => {
    for (const p of pages.filter((x) => x.kind === 'static')) expect(p.body, p.path).toMatch(/<footer[\s\S]*<a href="\/about\/"[^>]*>このサイトについて/)
  })

  it('プライバシー：Google アナリティクスを使っているときは、Cookie・Google に送るもの・送らないもの・止め方を書く', () => {
    const privacyOf = (html: string) => {
      const start = html.indexOf('<section aria-labelledby="about-privacy"')
      return html.slice(start, html.indexOf('</section>', start))
    }
    const html = privacyOf(renderToStaticMarkup(<AboutPage ads products="picks" analytics />))
    const on = text(html)
    expect(on).not.toContain('Cookie は使っていません。')
    expect(on).toContain('このサイトが Cookie を使うのは、下の Google アナリティクス（アクセス解析）のためだけです。')
    expect(on).toContain('Google アナリティクスは Cookie を使って、同じブラウザからの訪問を見分けます。')
    expect(on).toContain('Google に送られるのは、開いたページのアドレスと題名、参照元、見ていた時間、ページを最後まで読んだこと、ほかのサイトへのリンク（楽天市場など）を押したこと、ブラウザや端末の種類、画面の大きさ、言語、おおよその国・地域です。')
    expect(on).toContain('入力した内容（年齢・体重・食事など）や、名前・メールアドレスなど個人を特定する情報は送りません。')
    expect(on).toContain('広告のための機能（Google シグナル・広告のパーソナライズ）は使っていません。')
    expect(on).toContain('EU（欧州経済領域）・英国・スイスからの訪問では、Cookie を使わない設定にしています。')
    expect(on).toContain('止めても、このサイトはそのまま使えます。')
    for (const [href, name] of [
      ['https://marketingplatform.google.com/intl/ja/about/analytics/', 'Google アナリティクス'],
      ['https://policies.google.com/privacy?hl=ja', 'Google のプライバシーポリシー'],
      ['https://policies.google.com/technologies/partner-sites?hl=ja', 'Google のサービスを使用するサイトやアプリから収集した情報の Google による使用'],
      ['https://tools.google.com/dlpage/gaoptout?hl=ja', 'Google アナリティクス オプトアウト アドオン'],
    ]) {
      expect(html, name).toContain(`<a href="${href}" target="_blank" rel="noopener noreferrer"`)
      expect(on, name).toContain(name)
    }
    // 入力した内容は端末の中だけ、という約束と、Cloudflare の解析の説明は、そのまま
    expect(on).toContain('運営者を含め、だれにも送られません。')
    expect(on).toContain('個人を特定する情報や Cookie は使いません。')
    // 広告を出していないときは、楽天の名前を出さない
    const noAds = text(privacyOf(renderToStaticMarkup(<AboutPage ads={false} analytics />)))
    expect(noAds).toContain('ほかのサイトへのリンクを押したこと、')
    expect(noAds).not.toContain('楽天')
    // 使っていないとき（測定 ID が空）：Google のことは書かず、「Cookie は使っていません」のまま
    const off = text(privacyOf(renderToStaticMarkup(<AboutPage analytics={false} />)))
    expect(off).toContain('Cookie は使っていません。')
    expect(off).not.toContain('Google アナリティクス')
    expect(off).not.toContain('オプトアウト')
    // 本番のページは、いまの設定のほう
    expect(text(privacyOf(about.body)).includes('Google アナリティクス')).toBe(gaEnabled())
  })
})

describe('楽天市場でさがす欄（広告。楽天アフィリエイト）', () => {
  const nutrientPages = pages.filter((p) => /^\/nutrients\/[a-z0-9-]+\/$/.test(p.path))
  // 欄を出さないページ：サプリメントなどでおぎなうことの少ない成分（カロリー・脂質・炭水化物・オメガ6脂肪酸・一価不飽和脂肪酸）と、
  // とりすぎに気をつけたい成分（塩分・飽和脂肪酸・カフェイン）
  const NO_ADS = ['/nutrients/calories/', '/nutrients/fat/', '/nutrients/carbohydrate/', '/nutrients/omega-6/', '/nutrients/monounsaturated-fat/', '/nutrients/salt/', '/nutrients/saturated-fat/', '/nutrients/caffeine/']
  const withAds = nutrientPages.filter((p) => !NO_ADS.includes(p.path))
  const ALL_KEYS = NUTRIENT_GROUPS.flatMap((g) => g.keys)
  // そのページの成分の、欄の中身（rakuten.ts の表）
  const sectionOf = (path: string) => shopSection(RAKUTEN_SHELF_KEYS.find((k) => nutrientPagePath(k) === path)!)!
  const shopOf = (body: string) => {
    const start = body.indexOf('<section aria-labelledby="shop"')
    return start < 0 ? '' : body.slice(start, body.indexOf('</section>', start))
  }
  const allLinksOf = (html: string) => [...html.matchAll(/<a href="(https:\/\/hb\.afl\.rakuten\.co\.jp\/[^"]+)"([^>]*)>/g)].map((m) => ({ href: m[1].replace(/&amp;/g, '&'), attrs: m[2] }))
  // 商品の種類の名前のリンク（行き先は、楽天市場の検索結果）
  const linksOf = (html: string) => allLinksOf(html).filter((l) => l.href.startsWith('https://hb.afl.rakuten.co.jp/hgc/'))
  // 前もって選んだ商品のリンク（行き先は、商品のページ）
  const itemLinksOf = (html: string) => allLinksOf(html).filter((l) => l.href.startsWith('https://hb.afl.rakuten.co.jp/ichiba/'))
  // 外から読む画像のアドレス
  const outsideImages = (html: string) => [...html.matchAll(/<img[^>]+src="(https?:[^"]+)"/g)].map((m) => m[1].replace(/&amp;/g, '&'))
  const text = (html: string) => html.replace(/<[^>]+>/g, '')

  it('アフィリエイトの ID が入っている（空にすると、欄も「広告」の表示も出なくなる）', () => {
    expect(RAKUTEN_AFFILIATE_ID).toMatch(/^[0-9a-f]{8}(\.[0-9a-f]{8}){3}$/)
  })

  it('合う商品の種類がある18ページに、その成分をおぎなうのに使われる商品の種類（プロテイン・サプリメントなど）を楽天市場でさがすリンクがある', () => {
    expect(withAds).toHaveLength(18)
    expect(withAds.map((p) => p.path).sort()).toEqual(RAKUTEN_SHELF_KEYS.map((k) => nutrientPagePath(k)!).sort())
    for (const p of withAds) {
      const section = sectionOf(p.path)
      const shop = shopOf(p.body)
      expect(shop, p.path).toContain(`<span class="inline-block">${section.title}を</span><span class="inline-block">楽天市場でさがす</span>`)
      expect(linksOf(shop), p.path).toHaveLength(section.picks.length)
      // ページの中の楽天へのリンクは、この欄のものだけ
      expect(linksOf(p.body), p.path).toHaveLength(section.picks.length)
      expect(allLinksOf(p.body), p.path).toHaveLength(allLinksOf(shop).length)
      expect(allLinksOf(shop), p.path).toHaveLength(section.picks.length + itemLinksOf(shop).length)
      for (const s of section.picks) expect(text(shop), `${p.path} ${s.label}`).toContain(s.label)
    }
    expect(text(shopOf(page('/nutrients/protein/').body))).toContain('プロテインなどを楽天市場でさがす')
    expect(text(shopOf(page('/nutrients/fiber/').body))).toContain('食物繊維のサプリメントなどを楽天市場でさがす')
    expect(text(shopOf(page('/nutrients/fiber/').body))).toContain('難消化性デキストリン')
    expect(text(shopOf(page('/nutrients/calcium/').body))).toContain('カルシウムのサプリメントなどを楽天市場でさがす')
  })

  it('リンクは、楽天市場の検索結果へのアフィリエイトのリンク。新しいタブでひらき、検索エンジンに広告のリンクだと伝える', () => {
    for (const p of withAds) {
      for (const { href, attrs } of linksOf(shopOf(p.body))) {
        // ID のすぐあとは、計測 ID の文字（src/site.ts。空なら何もなし）
        expect(href.startsWith(`https://hb.afl.rakuten.co.jp/hgc/${RAKUTEN_AFFILIATE_ID}/${rakutenMeasure()}?pc=`), href).toBe(true)
        const url = new URL(href)
        expect([...url.searchParams.keys()], href).toEqual(['pc', 'link_type'])
        expect(url.searchParams.get('link_type')).toBe('text')
        // 行き先は、楽天市場の検索結果（食べ物・飲み物のジャンル、またはジャンルなし）
        expect(url.searchParams.get('pc'), href).toMatch(/^https:\/\/search\.rakuten\.co\.jp\/search\/mall\/[^/?#]+\/((100227|100316)\/)?$/)
        expect(attrs, href).toContain('target="_blank"')
        expect(attrs, href).toContain('rel="sponsored nofollow noopener"')
        expect(attrs, href).toMatch(/aria-label="[^"]+を楽天市場でさがす（広告・新しいタブでひらく）"/)
      }
    }
    // たんぱく質のページの1つめは、ホエイプロテイン。カリウムのページの1つめは、食塩無添加のトマトジュース（飲み物のジャンル）
    const first = (path: string) => decodeURIComponent(new URL(linksOf(shopOf(page(path).body))[0].href).searchParams.get('pc')!)
    expect(first('/nutrients/protein/')).toBe('https://search.rakuten.co.jp/search/mall/ホエイプロテイン/')
    expect(first('/nutrients/potassium/')).toBe('https://search.rakuten.co.jp/search/mall/トマトジュース 食塩無添加/100316/')
  })

  it('出すのは、商品の種類（rakuten.ts の表のとおり）。ランキングの食品そのもの（「〜が多い食品を楽天市場でさがす」）は出さない', () => {
    for (const key of ALL_KEYS) expect(nutrientPageData(key, catalog, prices)!.shop, key).toEqual(shopSection(key))
    for (const p of withAds) {
      const shop = text(shopOf(p.body))
      expect(shop, p.path).not.toMatch(/(が多い|が高い)食品を/)
      expect(shop, p.path).not.toContain('ランキングの上から順に')
      expect(shop, p.path).toContain(`${sectionOf(p.path).lead ?? 'をおぎなうのに使われる商品'}を、種類ごとに楽天市場でさがせます。`)
    }
    // 鉄分のページの欄に、ランキングの上位の食品（あさり・レバー）は出ない
    const iron = text(shopOf(page('/nutrients/iron/').body))
    expect(iron).toContain('食事でとりきれない鉄分をおぎなうのに使われる商品を')
    expect(iron).not.toMatch(/あさり|レバー/)
    // カリウムは、サプリメントではなく飲み物なので、言い方を変える
    expect(text(shopOf(page('/nutrients/potassium/').body))).toContain('ふだんの食事にカリウムを足しやすい飲み物を、種類ごとに楽天市場でさがせます。')
  })

  it('欄は、いちばん上の一覧（と種類べつ）のすぐあと、1日の目安の表の前。目次からも行ける', () => {
    for (const p of withAds) {
      const at = (id: string) => p.body.indexOf(`id="${id}"`)
      const ids = [...p.body.matchAll(/ id="(list-[a-z0-9]+|by-group|shop|reference)"/g)].map((m) => m[1])
      const shop = ids.indexOf('shop')
      expect(ids[0], p.path).toMatch(/^list-/)
      expect(ids.slice(1, shop).filter((id) => id !== 'by-group'), p.path).toEqual([])
      expect(ids[shop + 1], p.path).toBe('reference')
      expect(at('shop'), p.path).toBeLessThan(at('list-per100g'))
      expect(p.body, p.path).toContain('<a href="#shop"')
    }
    // 1回の量の一覧が最初のページでは、種類べつのあと。100円あたりの一覧が最初のページ（たんぱく質）では、そのすぐあと
    const iron = page('/nutrients/iron/').body
    expect(iron.indexOf('id="by-group"')).toBeLessThan(iron.indexOf('id="shop"'))
    const protein = page('/nutrients/protein/').body
    expect(protein.indexOf('id="list-per100yen"')).toBeLessThan(protein.indexOf('id="shop"'))
    expect(protein.indexOf('id="shop"')).toBeLessThan(protein.indexOf('id="list-serving"'))
  })

  it('広告のリンクがあるページは、はじめ（見出しのすぐ下）に「このページには広告のリンクを含みます。」、欄の見出しと目次に「広告」と書く', () => {
    for (const p of withAds) {
      const notice = p.body.indexOf(AD_NOTICE)
      expect(notice, p.path).toBeGreaterThan(p.body.indexOf('</h1>'))
      expect(notice, p.path).toBeLessThan(p.body.indexOf('aria-label="このページの内容"'))
      const shop = shopOf(p.body)
      expect(shop.slice(0, shop.indexOf('</h2>')), p.path).toContain('>広告</span>')
      expect(text(shop), p.path).toContain('楽天アフィリエイトのリンクです。リンクから楽天市場で買い物をすると、モグシルの運営者に紹介料が入ります。')
      expect(text(shop), p.path).toContain('ランキングの順位と数値は、広告とは関係なく、食品成分表の値で決めています。')
      expect(shop, p.path).toContain('<a href="/about/#about-ads"')
      expect(p.body, p.path).toMatch(/<a href="#shop"[^>]*>楽天市場でさがす<span[^>]*>広告<\/span><\/a>/)
    }
  })

  it('欄に、使う前の注意を書く：食事からとるのが先・目安の量を守る・医師や薬剤師に相談。体へのはたらき（効く・治る など）は書かない', () => {
    for (const p of withAds) {
      const section = sectionOf(p.path)
      const shop = text(shopOf(p.body))
      expect(shop, p.path).toContain('使う前に')
      if (section.food) {
        // ふつうの食べ物・飲み物だけの欄（カリウム）には、サプリメントの注意を出さず、その成分の注意だけ
        expect(shop, p.path).not.toContain('サプリメント')
        expect(section.caution, p.path).toBeTruthy()
      } else {
        expect(shop, p.path).toContain('サプリメントなどは、食事でとりきれない分をおぎなうためのものです。まずは、ふだんの食事からとることを考えましょう。')
        expect(shop, p.path).toContain('商品に書いてある1日の目安の量を守ってください。')
        expect(shop, p.path).toContain('同じ成分をとりすぎることがあります。')
        expect(shop, p.path).toContain('妊娠中・授乳中の人、子どもに使うときは、医師や薬剤師に相談してください。')
      }
      if (section.caution) expect(shop, p.path).toContain(section.caution)
      expect(shop, p.path).toContain('値段・在庫・成分の量・使い方は、楽天市場の商品のページで確かめてください。')
      expect(shop, p.path).not.toMatch(/効果|効能|効く|効き|治る|治す|予防|改善|やせ|おすすめの商品|人気の/)
    }
    expect(text(shopOf(page('/nutrients/potassium/').body))).toContain('腎臓のはたらきが弱い人は、カリウムをひかえるように言われていることがあります。')
    expect(text(shopOf(page('/nutrients/protein/').body))).toContain('腎臓の病気などで、たんぱく質の量を決められている人は、医師の指示にしたがってください。')
    expect(text(shopOf(page('/nutrients/vitamin-a/').body))).toContain('β-カロテンは、体の中で、要る分だけビタミンAに変わる成分です。')
  })

  it('脂質・炭水化物など、欄を出さないページには、楽天のリンクも「広告」の表示もない。成分のページのほかにも、楽天のリンクはない', () => {
    expect(NO_ADS.map((path) => page(path)).filter(Boolean)).toHaveLength(8)
    for (const path of NO_ADS) {
      const body = page(path).body
      expect(body, path).not.toContain('rakuten')
      expect(body, path).not.toContain('id="shop"')
      expect(body, path).not.toContain('href="#shop"')
      expect(body, path).not.toContain('楽天市場')
      expect(body, path).not.toContain(AD_NOTICE)
      expect(body, path).not.toContain('>広告<')
    }
    for (const p of pages) {
      if (withAds.includes(p)) continue
      expect(p.body, p.path).not.toContain('hb.afl.rakuten.co.jp')
      // 「このサイトについて」は、この知らせの言葉を説明の中で引いている
      if (p.path !== '/about/') expect(p.body, p.path).not.toContain(AD_NOTICE)
    }
  })

  it('ページの HTML は、楽天のプログラムを読みこまない。外から読む画像は、前もって選んだ商品の画像（楽天アフィリエイトの商品リンクの画像）だけ', () => {
    const api = rakutenApi()
    for (const p of withAds) {
      const out = renderDocument(TEMPLATE, p)
      // 読むプログラムは、このサイトの rakuten-shop.js だけ（API で商品の例を出す設定のときだけ）
      expect(out.match(/<script src="[^"]+"[^>]*>/g) ?? [], p.path).toEqual(api ? [`<script src="${RAKUTEN_SHOP_SCRIPT}" defer>`] : [])
      expect(out, p.path).not.toMatch(/<(iframe|link|script)[^>]+(src|href)="https?:\/\/[^"]*rakuten/)
      // 外から読む画像は、欄の中の、前もって選んだ商品の画像だけ。API で出す設定のときは、それも出さない（商品は、プログラムがあとから足す）
      const images = outsideImages(p.body)
      for (const src of images) expect(src.startsWith('https://hbb.afl.rakuten.co.jp/hgb/'), src).toBe(true)
      expect(images, p.path).toHaveLength(itemLinksOf(p.body).length)
      expect(outsideImages(shopOf(p.body)), p.path).toHaveLength(images.length)
      if (api) expect(images, p.path).toHaveLength(0)
      expect(p.body, p.path).not.toContain(' style="')
    }
    expect(RAKUTEN_SHOP_SCRIPT).toBe('/rakuten-shop.js')
    expect(existsSync(new URL('../../public/rakuten-shop.js', import.meta.url))).toBe(true)
    // 欄のないページは、設定があっても読まない
    for (const path of NO_ADS) expect(page(path).script, path).toBeUndefined()
  })

  it('読みこんでよい場所の決まり（CSP）に足した楽天は、商品検索 API への問い合わせと、商品の画像（画像のサーバーと、商品リンクの画像の入口）だけ（スクリプトは足さない）', () => {
    const csp = /^\s+Content-Security-Policy: (.*)$/m.exec(readFileSync(new URL('../../public/_headers', import.meta.url), 'utf8'))![1]
    const rule = (name: string) => csp.split(';').map((x) => x.trim().split(/\s+/)).find((x) => x[0] === name)!.slice(1)
    // Google アナリティクスの場所（src/analytics.test.ts で確かめる）は、ここでは外して見る
    const notGoogle = (name: string) => rule(name).filter((x) => !/google/.test(x))
    expect(notGoogle('connect-src')).toEqual(["'self'", 'https://cloudflareinsights.com', 'https://openapi.rakuten.co.jp'])
    expect(notGoogle('img-src')).toEqual(["'self'", 'https://thumbnail.image.rakuten.co.jp', 'https://hbb.afl.rakuten.co.jp'])
    expect(notGoogle('script-src')).toEqual(["'self'", 'https://static.cloudflareinsights.com'])
    expect(rule('style-src')).toEqual(["'self'"])
    expect(csp.match(/rakuten/g)).toHaveLength(3)
    // 前もって選んだ商品の画像のアドレスは、どれも、読みこんでよい場所にある
    for (const word of Object.keys(RAKUTEN_PICKS.picks)) {
      for (const item of pickedItems(word)) {
        expect(rule('img-src'), item.src).toContain(new URL(item.src).origin)
        expect(rule('img-src'), item.src).toContain(new URL(new URL(item.src).searchParams.get('pc')!).origin)
      }
    }
  })

  it('プログラムが作る 301 の答え（worker/index.ts）に付けるヘッダーは、ほかのページ（public/_headers の「/*」）と同じ値', () => {
    const headers = readFileSync(new URL('../../public/_headers', import.meta.url), 'utf8')
    expect(Object.keys(REDIRECT_HEADERS)).toEqual(['Strict-Transport-Security', 'X-Content-Type-Options'])
    for (const [name, value] of Object.entries(REDIRECT_HEADERS)) expect(headers, name).toContain(`\n  ${name}: ${value}\n`)
  })

  describe('商品の例を画像つきで出す（楽天市場商品検索 API。public/rakuten-shop.js）', () => {
    // テスト用の値（架空。形だけ合わせてある）
    const TEST_API: RakutenApi = { appId: '01234567-89ab-cdef-0123-456789abcdef', accessKey: 'pk_TESTtest0123456789', affiliateId: '0123abcd.4567ef01.89abcdef.01234567', measure: '_RTLink00000' }
    const data = nutrientPageData('protein', catalog, prices)!
    const kinds = data.shop!.picks
    const on = renderToStaticMarkup(<NutrientPage data={{ ...data, shopApi: TEST_API }} />)
    // 設定がなく、前もって選んだ商品もないとき
    const off = renderToStaticMarkup(<NutrientPage data={{ ...data, shopApi: null, shop: { ...data.shop!, picks: kinds.map((s) => ({ ...s, items: [] })) } }} />)
    const attr = (tag: string, name: string) => new RegExp(` ${name}="([^"]*)"`).exec(tag)?.[1]

    it('設定は、空か、使える形（アプリ ID・アクセスキー・アフィリエイトの ID がそろったときだけ出す）', () => {
      expect(rakutenApi('', '')).toBeNull()
      expect(rakutenApi(TEST_API.appId, TEST_API.accessKey, TEST_API.affiliateId, TEST_API.measure)).toEqual(TEST_API)
      for (const p of withAds) expect(p.script, p.path).toBe(rakutenApi() ? RAKUTEN_SHOP_SCRIPT : undefined)
    })

    it('欄に、API を呼ぶのに要る値と、はじめから商品を出す種類の数を書く', () => {
      const section = /<section[^>]*aria-labelledby="shop"[^>]*>/.exec(on)![0]
      expect(attr(section, 'data-shop')).toBe('')
      expect(attr(section, 'data-app')).toBe(TEST_API.appId)
      expect(attr(section, 'data-key')).toBe(TEST_API.accessKey)
      expect(attr(section, 'data-aff')).toBe(TEST_API.affiliateId)
      expect(kinds).toHaveLength(4)
      expect(attr(section, 'data-rows')).toBe(String(Math.min(SHOP_ROWS, kinds.length)))
      // 種類が少ない欄では、種類の数
      const iron = renderToStaticMarkup(<NutrientPage data={{ ...nutrientPageData('iron', catalog, prices)!, shopApi: TEST_API }} />)
      expect(attr(/<section[^>]*aria-labelledby="shop"[^>]*>/.exec(iron)![0], 'data-rows')).toBe('2')
      // 計測 ID の文字は、あるときだけ書く（プログラムが、商品のリンクに入れる）
      expect(attr(section, 'data-mid')).toBe(TEST_API.measure)
      const plain = renderToStaticMarkup(<NutrientPage data={{ ...data, shopApi: { ...TEST_API, measure: '' } }} />)
      expect(plain).toContain(' data-aff="')
      expect(plain).not.toContain('data-mid')
      expect(SHOP_ROWS).toBeGreaterThan(0)
    })

    it('種類ごとに、さがす言葉とジャンル（文字のリンクの先の検索結果と同じ）と、商品を入れる場所がある。文字のリンクはそのまま残す', () => {
      const rows = [...shopOf(on).matchAll(/<li[^>]*data-shop-food=""[^>]*>([\s\S]*?)<\/ul><\/li>/g)]
      expect(rows).toHaveLength(kinds.length)
      for (const [li, inner] of rows) {
        const tag = /<li[^>]*>/.exec(li)![0]
        const [link] = linksOf(inner)
        const [, word, genre = ''] = /^https:\/\/search\.rakuten\.co\.jp\/search\/mall\/([^/]+)\/(?:(\d+)\/)?$/.exec(new URL(link.href).searchParams.get('pc')!)!
        expect(attr(tag, 'data-word')).toBe(decodeURIComponent(word))
        expect(attr(tag, 'data-genre')).toBe(genre)
        expect(link.attrs).toContain('rel="sponsored nofollow noopener"')
        // 商品を入れる場所は、はじめは空で、かくしてある
        expect(inner).toMatch(/<ul[^>]*data-shop-items=""[^>]*hidden=""[^>]*>$|<ul[^>]*hidden=""[^>]*data-shop-items=""[^>]*>$/)
      }
      expect(linksOf(shopOf(on))).toHaveLength(kinds.length)
      expect(attr(/<li[^>]*data-shop-food=""[^>]*>/.exec(on)![0], 'data-word')).toBe('ホエイプロテイン')
    })

    it('API で出すときは、前もって選んだ商品を出さない（商品は、プログラムが足すものだけ）', () => {
      expect(kinds.some((s) => s.items.length > 0)).toBe(true)
      expect(itemLinksOf(on)).toHaveLength(0)
      expect(outsideImages(on)).toHaveLength(0)
      expect(text(shopOf(on))).not.toContain(RAKUTEN_PICKS_DATE)
    })

    it('商品のひな形：リンクは新しいタブでひらき、広告のリンクだと伝える。画像のアドレス・名前・値段は、プログラムが入れる', () => {
      const template = /<template data-shop-card="">([\s\S]*?)<\/template>/.exec(on)![1]
      const a = /<a[^>]*>/.exec(template)![0]
      expect(a).toContain('target="_blank"')
      expect(a).toContain('rel="sponsored nofollow noopener"')
      expect(a).not.toContain('href=')
      expect(/<img[^>]*>/.exec(template)![0]).not.toContain('src=')
      for (const mark of ['data-shop-name', 'data-shop-price', 'data-shop-free', 'data-shop-review', 'data-shop-stars', 'data-shop-reviews']) expect(template, mark).toContain(`${mark}=""`)
      expect(text(template)).toContain('（広告・新しいタブでひらく）')
    })

    it('商品を出したときだけ見せるもの（説明・楽天ウェブサービスのクレジット・「ほかの種類の商品も見る」）は、はじめはかくしてある', () => {
      const shop = shopOf(on)
      const marked = [...shop.matchAll(/<(?:span|p|button)[^>]*data-shop-(?:on|more)=""[^>]*>/g)].map((m) => m[0])
      expect(marked).toHaveLength(4)
      for (const tag of marked) expect(tag).toContain('hidden=""')
      expect(shop).toMatch(/<button type="button" hidden="" data-shop-more=""[^>]*>ほかの種類の商品も見る<\/button>/)
      expect(shop).toContain(`<a href="${RAKUTEN_CREDIT.href}" target="_blank" rel="noopener"`)
      expect(text(shop)).toContain(RAKUTEN_CREDIT.text)
      // プログラムが動かないときに見える文は、文字のリンクの説明
      const visible = text(shop.replace(/<(span|p|button)[^>]*hidden=""[^>]*>[\s\S]*?<\/\1>/g, '').replace(/<template[\s\S]*?<\/template>/, ''))
      expect(visible).toContain('種類の名前を押すと、楽天市場の検索結果を新しいタブでひらきます。')
      expect(visible).not.toContain('商品の例')
      expect(visible).not.toContain(RAKUTEN_CREDIT.text)
      // 使う前の注意は、いつも見える
      expect(visible).toContain('サプリメントなどは、食事でとりきれない分をおぎなうためのものです。')
    })

    it('設定がなく、前もって選んだ商品もないときは、文字のリンクだけ（プログラムのための印・ひな形・ボタン・クレジットを出さない）', () => {
      expect(linksOf(shopOf(off))).toHaveLength(kinds.length)
      expect(allLinksOf(off)).toHaveLength(kinds.length)
      expect(outsideImages(off)).toHaveLength(0)
      expect(text(shopOf(off))).not.toContain('商品の例')
      expect(off).not.toContain('data-shop')
      expect(off).not.toContain('<template')
      expect(off).not.toContain('<button')
      expect(off).not.toContain(RAKUTEN_CREDIT.text)
      expect(off).not.toContain('pk_')
      expect(text(shopOf(off))).toContain('種類の名前を押すと、楽天市場の検索結果を新しいタブでひらきます。')
      expect(text(shopOf(off))).toContain('使う前に')
    })

    it('プログラムがさがす印（data-shop-…）は、どれもページに書いてある', () => {
      const script = readFileSync(new URL('../../public/rakuten-shop.js', import.meta.url), 'utf8')
      const marks = new Set([...script.matchAll(/\[(data-shop[a-z-]*)\]/g)].map((m) => m[1]))
      expect(marks.size).toBeGreaterThanOrEqual(10)
      for (const mark of marks) expect(on, mark).toContain(` ${mark}="`)
      for (const name of ['data-app', 'data-key', 'data-aff', 'data-mid', 'data-rows', 'data-word', 'data-genre']) {
        expect(script, name).toContain(`getAttribute('${name}')`)
        expect(on, name).toContain(` ${name}="`)
      }
      // プログラムが種類に付ける印（行にする・読みこみ中・商品あり）は、見た目のクラスが見ている
      expect(script).toContain("setAttribute('data-shop-row', 'wait')")
      expect(script).toContain("setAttribute('data-shop-row', 'on')")
      expect(on).toContain('data-[shop-row]:col-span-full')
      expect(on).toContain('group-data-[shop-row=wait]/food:animate-pulse')
    })
  })

  describe('商品の例を、前もって選んだ商品の画像で出す（data/rakuten-picks.json。楽天アフィリエイトの商品リンク）', () => {
    const { shops, picks } = RAKUTEN_PICKS
    const LINK_ID = /^[0-9a-f]{8}(\.[0-9a-f]{8}){3}$/
    // テスト用の、別の ID（架空。形だけ合わせてある）
    const OTHER_ID = '0123abcd.4567ef01.89abcdef.01234567'
    const data = nutrientPageData('protein', catalog, prices)!
    const kinds = data.shop!.picks
    const body = renderToStaticMarkup(<NutrientPage data={{ ...data, shopApi: null }} />)
    const attr = (tag: string, name: string) => new RegExp(` ${name}="([^"]*)"`).exec(tag)?.[1]

    it('データの形：選んだ日・リンクを作った ID・店ごとの番号とリンクの ID・さがす言葉ごとの商品3つ（同じ商品は1度だけ）', () => {
      expect(RAKUTEN_PICKS.pickedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(RAKUTEN_PICKS_DATE).toMatch(/^\d{4}年\d{1,2}月\d{1,2}日$/)
      // リンクの ID は、src/site.ts の ID の持ち主が作ったもの
      expect(RAKUTEN_PICKS.affiliateId).toBe(RAKUTEN_AFFILIATE_ID)
      for (const [name, shop] of Object.entries(shops)) {
        expect(name).toMatch(/^[a-z0-9][a-z0-9_-]*$/)
        expect(shop.meId, name).toMatch(/^\d+$/)
        expect(shop.linkId, name).toMatch(LINK_ID)
        expect(Object.keys(shop).sort(), name).toEqual(['linkId', 'meId'])
      }
      // リンクの ID は、店ごとにちがう（読みまちがい・写しまちがいの見はり）
      expect(new Set(Object.values(shops).map((x) => x.linkId)).size).toBe(Object.keys(shops).length)
      expect(new Set(Object.values(shops).map((x) => x.meId)).size).toBe(Object.keys(shops).length)
      const seen = new Set<string>()
      const used = new Set<string>()
      expect(Object.keys(picks).length).toBeGreaterThan(0)
      for (const [word, items] of Object.entries(picks)) {
        expect(items, word).toHaveLength(3)
        for (const item of items) {
          expect(shops[item.shop], `${word} ${item.shop}`).toBeDefined()
          expect(item.itemId, word).toMatch(/^\d+$/)
          expect(item.code, word).toMatch(/^[0-9a-z_-]+$/)
          // 画像の場所は、楽天の画像のサーバーの、その店の置き場
          expect(item.image, word).toMatch(/^@0_(mall|gold)\/[0-9a-z_-]+\/[0-9a-z_\-/.]+\.jpg$/)
          expect(item.image.split('/')[1], word).toBe(item.shop)
          expect(item.image, word).not.toContain('..')
          expect(Object.keys(item).sort(), word).toEqual(['code', 'image', 'itemId', 'shop'])
          // 同じ商品は、どの種類にも1度だけ
          const key = `${item.shop}/${item.itemId}`
          expect(seen.has(key), key).toBe(false)
          seen.add(key)
          used.add(item.shop)
        }
      }
      // 使っていない店は置かない。商品の名前・値段・説明の文も置かない（選んだあとで変わるので。上の、キーの決まりで見ている）
      expect([...used].sort()).toEqual(Object.keys(shops).sort())
    })

    it('リンクと画像のアドレスは、楽天アフィリエイトの管理画面の「商品リンク作成」（画像のみ・240×240・計測 ID つき）が作るものと同じ', () => {
      const item = picks['ホエイプロテイン'][0]
      expect(item).toEqual({ shop: 'rakuten24', itemId: '10636678', code: 'e535922h', image: '@0_mall/rakuten24/cabinet/102/4902777302102.jpg' })
      const link = rakutenItemLink(item, shops[item.shop], '_RTLink160192')
      expect(link.href).toBe(
        'https://hb.afl.rakuten.co.jp/ichiba/5a0f2141.5137ac54.5a0f2142.187a7986/_RTLink160192?pc=https%3A%2F%2Fitem.rakuten.co.jp%2Frakuten24%2Fe535922h%2F&link_type=pict&ut=eyJwYWdlIjoiaXRlbSIsInR5cGUiOiJwaWN0Iiwic2l6ZSI6IjI0MHgyNDAiLCJuYW0iOjEsIm5hbXAiOiJyaWdodCIsImNvbSI6MSwiY29tcCI6ImRvd24iLCJwcmljZSI6MSwiYm9yIjoxLCJjb2wiOjEsImJidG4iOjEsInByb2QiOjAsImFtcCI6ZmFsc2V9',
      )
      expect(link.src).toBe(
        'https://hbb.afl.rakuten.co.jp/hgb/5a0f2141.5137ac54.5a0f2142.187a7986/?me_id=1261122&item_id=10636678&pc=https%3A%2F%2Fthumbnail.image.rakuten.co.jp%2F%400_mall%2Frakuten24%2Fcabinet%2F102%2F4902777302102.jpg%3F_ex%3D240x240&s=240x240&t=pict',
      )
      expect(ITEM_IMAGE_SIZE).toBe(240)
      // 計測 ID がないときは、ID のすぐあとが「?pc=」
      expect(rakutenItemLink(item, shops[item.shop], '').href).toContain('/5a0f2141.5137ac54.5a0f2142.187a7986/?pc=')
    })

    it('どの商品のリンクも、その店のリンクの ID で、商品のページへ行く。画像は、同じ ID の入口から、その店の画像を読む', () => {
      const measure = rakutenMeasure()
      for (const [word, items] of Object.entries(picks)) {
        const links = pickedItems(word)
        expect(links, word).toHaveLength(items.length)
        links.forEach((link, i) => {
          const shop = shops[items[i].shop]
          expect(link.href.startsWith(`https://hb.afl.rakuten.co.jp/ichiba/${shop.linkId}/${measure}?pc=`), link.href).toBe(true)
          const href = new URL(link.href)
          expect([...href.searchParams.keys()], link.href).toEqual(['pc', 'link_type', 'ut'])
          expect(href.searchParams.get('pc'), link.href).toBe(`https://item.rakuten.co.jp/${items[i].shop}/${items[i].code}/`)
          expect(href.searchParams.get('link_type')).toBe('pict')
          expect(link.src.startsWith(`https://hbb.afl.rakuten.co.jp/hgb/${shop.linkId}/?me_id=${shop.meId}&item_id=${items[i].itemId}&pc=`), link.src).toBe(true)
          const src = new URL(link.src)
          expect([...src.searchParams.keys()], link.src).toEqual(['me_id', 'item_id', 'pc', 's', 't'])
          expect(src.searchParams.get('pc'), link.src).toBe(`https://thumbnail.image.rakuten.co.jp/${items[i].image}?_ex=240x240`)
        })
      }
    })

    it('リンクを作った ID と、src/site.ts の ID がちがうとき・ID が空のときは、商品を出さない（文字のリンクだけになる）', () => {
      expect(pickedItems('ホエイプロテイン')).toHaveLength(3)
      expect(pickedItems('ホエイプロテイン', OTHER_ID)).toEqual([])
      expect(pickedItems('ホエイプロテイン', '')).toEqual([])
      expect(pickedItems('この言葉の商品は選んでいない')).toEqual([])
      const other = shopSection('protein', OTHER_ID)!.picks
      expect(other).toHaveLength(kinds.length)
      for (const s of other) expect(s.items, s.label).toEqual([])
      // 出し方：API の設定があれば API、なければ前もって選んだ商品、ID がちがう・空なら出さない
      const api: RakutenApi = { appId: '01234567-89ab-cdef-0123-456789abcdef', accessKey: 'pk_TESTtest0123456789', affiliateId: RAKUTEN_AFFILIATE_ID, measure: '' }
      expect(rakutenProducts(api)).toBe('api')
      expect(rakutenProducts(null)).toBe('picks')
      expect(rakutenProducts(null, OTHER_ID)).toBeNull()
      expect(rakutenProducts(api, '')).toBeNull()
      expect(rakutenProducts()).toBe(rakutenApi() ? 'api' : 'picks')
    })

    it('どの欄の、どの種類にも、その種類のさがす言葉で選んだ商品を3つ出す', () => {
      let count = 0
      for (const key of ALL_KEYS) {
        for (const s of nutrientPageData(key, catalog, prices)!.shop?.picks ?? []) {
          count++
          expect(s.items, `${key} ${s.label}`).toEqual(pickedItems(s.word))
          expect(s.items, `${key} ${s.label}`).toHaveLength(3)
        }
      }
      expect(count).toBeGreaterThanOrEqual(RAKUTEN_SHELF_KEYS.length * 2)
      expect(kinds[0].items).toEqual(pickedItems('ホエイプロテイン'))
    })

    it('種類ごとに、名前のリンク（検索結果へ）が見出しになり、その下に短い説明と、商品の画像のリンクが3つ並ぶ。新しいタブでひらき、広告のリンクだと伝える', () => {
      const shop = shopOf(body)
      const blocks = [...shop.matchAll(/<li class="min-w-0 sm:row-span-3 sm:grid sm:grid-rows-subgrid sm:gap-y-0">(<a href="https:\/\/hb\.afl\.rakuten\.co\.jp\/hgc\/[\s\S]*?)<\/ul><\/li>/g)].map((m) => m[1])
      expect(blocks).toHaveLength(kinds.length)
      blocks.forEach((inner, i) => {
        const s = kinds[i]
        // 見出し：名前のリンクと「もっと見る」。そのあとに、その種類の短い説明
        expect(linksOf(inner).map((l) => l.href), s.label).toEqual([s.href])
        expect(text(inner.slice(0, inner.indexOf('<ul'))), s.label).toBe(`${s.label}楽天市場でもっと見る↗${s.note ?? ''}`)
        expect(inner, s.label).toContain(`<ul aria-label="${s.label}の商品の例（楽天市場）"`)
        const links = itemLinksOf(inner)
        expect(links.map((l) => l.href), s.label).toEqual(s.items.map((x) => x.href))
        links.forEach((l, n) => {
          expect(l.attrs).toContain('target="_blank"')
          expect(l.attrs).toContain('rel="sponsored nofollow noopener"')
          expect(attr(l.attrs, 'aria-label')).toBe(`${s.label}の商品の例${n + 1}（楽天市場・広告・新しいタブでひらく）`)
        })
        expect(outsideImages(inner), s.label).toEqual(s.items.map((x) => x.src))
        // 画像は、画面に近づいたときに読む。大きさを書いておく（読みこみで、下がずれないように）
        for (const img of inner.match(/<img[^>]+src="https:[^>]+>/g)!) {
          expect(img).toContain('alt=""')
          expect(img).toContain('loading="lazy"')
          expect(img).toContain(`width="${ITEM_IMAGE_SIZE}" height="${ITEM_IMAGE_SIZE}"`)
        }
      })
      expect(itemLinksOf(shop)).toHaveLength(kinds.length * 3)
      expect(linksOf(shop)).toHaveLength(kinds.length)
      // たんぱく質のページの1つめは、ホエイプロテインの商品
      expect(new URL(itemLinksOf(shop)[0].href).searchParams.get('pc')).toMatch(/^https:\/\/item\.rakuten\.co\.jp\/[a-z0-9_-]+\/[0-9a-z_-]+\/$/)
      expect(itemLinksOf(shop)[0].href).toBe(pickedItems('ホエイプロテイン')[0].href)
    })

    it('欄の説明に、商品の例を出していること・選んだ日・このサイトが選んだこと・医薬品は選んでいないこと・値段や使い方は楽天市場で確かめることを書く。プログラムのための印は出さない', () => {
      const shop = text(shopOf(body))
      expect(shop).toContain('食事でとりきれないたんぱく質をおぎなうのに使われる商品を、種類ごとに楽天市場でさがせます。種類ごとに、楽天市場の商品の例を出しています。商品の画像や種類の名前を押すと、楽天市場のページを新しいタブでひらきます。')
      expect(shop).not.toContain('種類の名前を押すと、楽天市場の検索結果を新しいタブでひらきます。')
      expect(shop).toContain(`商品の例は、${RAKUTEN_PICKS_DATE}に楽天市場でさがして、このサイトが選んだものです（おすすめの順ではありません。医薬品は選んでいません）。`)
      expect(shop).toContain('売り切れたり、内容が変わったりしていることがあります。値段・在庫・成分の量・使い方は、楽天市場の商品のページで確かめてください。')
      expect(shop).toContain('楽天アフィリエイトのリンクです。')
      expect(body).not.toContain('data-shop')
      expect(body).not.toContain('<template')
      expect(body).not.toContain('<button')
      expect(body).not.toContain(RAKUTEN_CREDIT.text)
    })
  })

  it('ID が空のとき（欄がないとき）は、欄も「広告」の表示も出さない', () => {
    const data = nutrientPageData('iron', catalog, prices)!
    const body = renderToStaticMarkup(<NutrientPage data={{ ...data, shop: null }} />)
    expect(body).not.toContain('rakuten')
    expect(body).not.toContain('id="shop"')
    expect(body).not.toContain('href="#shop"')
    expect(body).not.toContain(AD_NOTICE)
    expect(body).not.toContain('>広告<')
    expect(body).toContain('id="list-serving"')
  })

  it('「このサイトについて」に、広告の説明がある：楽天アフィリエイトに参加していること・順位は広告と関係なく決めていること・出している商品の種類・楽天に情報が送られるとき', () => {
    const about = page('/about/').body
    const start = about.indexOf('<section aria-labelledby="about-ads"')
    expect(start).toBeGreaterThan(-1)
    const ads = text(about.slice(start, about.indexOf('</section>', start)))
    expect(ads).toContain('楽天グループ株式会社の「楽天アフィリエイト」に参加しています。')
    expect(ads).toContain('運営者に紹介料が支払われます。')
    expect(ads).toContain('ランキングの順位と数値は、広告とは関係なく、食品成分表の値だけで決めています。')
    expect(ads).toContain(`ページのはじめに「${AD_NOTICE}」、リンクの欄の見出しに「広告」と書いています。`)
    expect(ads).toContain('欄に出しているのは、その成分をおぎなうのに使われる商品の種類（たんぱく質ならプロテイン、食物繊維なら難消化性デキストリン、カルシウムならカルシウムのサプリメントなど）です。ランキングの食品そのものへのリンクは出していません。')
    expect(ads).toContain('サプリメントなどでおぎなうことの少ない成分（カロリー・脂質・炭水化物・オメガ6脂肪酸・一価不飽和脂肪酸）と、とりすぎに気をつけたい成分（塩分・飽和脂肪酸・カフェイン）には、欄を出していません（成分ランキングの画面で、その成分を選んでいるときも同じです）。')
    // 欄は、成分ごとのページと、アプリの「成分ランキング」の画面の2か所
    expect(ads).toContain('の成分ごとのページと、成分ランキングの画面（成分を選んで並べ替える画面）にある「楽天市場でさがす」の欄のリンク')
    expect(about).toContain('<a href="/ranking/" class=')
    expect(ads).toContain('このサイトは、商品の体へのはたらきを確かめたり、うけあったりはしていません。')
    expect(ads).toContain('商品に書いてある1日の目安の量を守り、')
    expect(about).toMatch(/<a href="https:\/\/privacy\.rakuten\.co\.jp\/" target="_blank" rel="noopener noreferrer"[^>]*>楽天グループの個人情報保護方針<\/a>/)
    expect(page('/about/').description).toContain('広告')
    // 商品の例を出していないとき：楽天に情報が送られるのは、リンクを押したときだけ
    const linksOnly = text(renderToStaticMarkup(<AboutPage ads products={null} />))
    expect(linksOnly).toContain('リンクを押さないかぎり、このサイトを開いただけで楽天に情報が送られることはありません。')
    expect(linksOnly).toContain('リンクは文字だけで、楽天の画像やプログラムは読みこんでいません。')
    expect(linksOnly).not.toContain('商品の例')
    // 商品の例を API で出しているとき：欄が画面に近づくと、楽天のサーバーから商品の情報と画像を読みこむことを書く
    const withProducts = text(renderToStaticMarkup(<AboutPage ads products="api" />))
    expect(withProducts).not.toContain('リンクを押さないかぎり')
    expect(withProducts).not.toContain('楽天の画像やプログラムは読みこんでいません')
    expect(withProducts).toContain('その欄が画面に近づいたときに、お使いのブラウザから楽天のサーバーへ、さがす商品の種類の名前を送って商品の情報を受け取り、商品の画像を読みこみます。')
    expect(withProducts).toContain('入力した内容（年齢・体重・食事など）は送りません。')
    expect(withProducts).toContain('楽天のプログラム（スクリプト）は読みこんでいません。')
    expect(withProducts).toContain('このサイトが選んだり、すすめたりしているわけではありません。値段はページを開いたときのものです。')
    expect(withProducts).not.toContain(RAKUTEN_PICKS_DATE)
    // 前もって選んだ商品の画像を出しているとき：画像を楽天のサーバーから読むこと・商品はこのサイトが選んだこと・選び方・選んだ日を書く
    const withPicks = text(renderToStaticMarkup(<AboutPage ads products="picks" />))
    expect(withPicks).not.toContain('リンクを押さないかぎり')
    expect(withPicks).not.toContain('楽天の画像やプログラムは読みこんでいません')
    expect(withPicks).not.toContain('の名前を送って')
    expect(withPicks).toContain('商品の画像を、楽天のサーバー（楽天アフィリエイトと、楽天市場の画像のサーバー）から読みこみます。')
    expect(withPicks).toContain('このサイト（mogushiru.app）から来たことが、楽天に伝わります。')
    expect(withPicks).toContain('入力した内容（年齢・体重・食事など）は送りません。欄のないページでは、楽天との通信はありません。')
    expect(withPicks).toContain('のリンク（商品の種類の名前と、商品の例）から、楽天市場で買い物をすると、運営者に紹介料が支払われます。')
    expect(withPicks).toContain(`欄に出る商品の例（画像）は、${RAKUTEN_PICKS_DATE}に、楽天市場を同じ言葉でさがして、その種類に合う商品を、1つの種類につき3つ、このサイトが選んだものです。`)
    expect(withPicks).toContain('医薬品は選んでいません。1日の目安の量が多すぎないもの（国の食事摂取基準の「耐容上限量」をこえないもの）を選ぶようにしています。')
    expect(withPicks).toContain('お金をもらって載せている商品はなく、おすすめの順でもありません。')
    expect(withPicks).toContain('楽天のプログラム（スクリプト）は読みこんでいません。商品の画像は、楽天のサーバーから読みこみます（上の「プライバシー」）。')
    // どの出し方でも、「〜が多い食品」をすすめる言い方はしない
    for (const html of [linksOnly, withProducts, withPicks]) expect(html).not.toMatch(/食品の名前のリンク|その食品に合う商品|さがす食品の名前/)
    // 本番のページは、いまの設定のほう
    expect(text(about)).toContain(rakutenApi() ? 'さがす商品の種類の名前を送って商品の情報を受け取り、商品の画像を読みこみます。' : '商品の画像を、楽天のサーバー（楽天アフィリエイトと、楽天市場の画像のサーバー）から読みこみます。')
  })

  it('広告を出していないときは、「このサイトについて」に広告の欄を出さない', () => {
    const body = renderToStaticMarkup(<AboutPage ads={false} />)
    expect(body).not.toContain('about-ads')
    expect(body).not.toContain('楽天')
    expect(body).toContain('id="about-privacy"')
  })
})

describe('読みもののページの「最終更新」', () => {
  const dates = { published: '2026-11-11', modified: '2026-11-18' }

  it('どの読みもののページにも、中身が最後に変わった日を出す（パンくずの横。本文の外）', () => {
    for (const p of pages.filter((x) => x.kind === 'static')) {
      const out = renderDocument(TEMPLATE, { ...p, dates })
      expect(out, p.path).toContain('最終更新：<time datetime="2026-11-18">2026年11月18日</time>')
      expect(out.indexOf('最終更新：'), p.path).toBeLessThan(out.indexOf('<main>'))
      expect(out, p.path).not.toContain('data-page-updated')
    }
  })

  it('日付のないページ（404）には出さない。アプリの画面にも出さない', () => {
    const notFound = renderDocument(TEMPLATE, NOT_FOUND_PAGE())
    expect(notFound).not.toContain('最終更新')
    expect(notFound).not.toContain('data-page-updated')
    expect(renderDocument(TEMPLATE, { ...page('/'), dates })).not.toContain('最終更新')
  })

  it('日付は「2026年11月5日」の形（0 でうめない）。おかしな日付なら出さない', () => {
    const slot = '<p data-page-updated="" class="x"></p>'
    expect(withUpdatedDate(slot, '2026-11-05')).toBe('<p class="x">最終更新：<time datetime="2026-11-05">2026年11月5日</time></p>')
    expect(withUpdatedDate(slot, undefined)).toBe('')
    expect(withUpdatedDate(slot, 'きのう')).toBe('')
  })

  it('日付を入れる場所は本文（main）の外なので、日付が変わっても「中身が変わった」ことにならない', () => {
    for (const p of pages.filter((x) => x.kind === 'static')) {
      expect(p.body.match(/data-page-updated/g), p.path).toHaveLength(1)
      expect(/<main>[\s\S]*<\/main>/.exec(p.body)![0], p.path).not.toContain('data-page-updated')
    }
  })
})

describe('食品のページ（/foods/natto/ など）と、食品の一覧（/foods/）', () => {
  const foodPages = FOOD_PAGE_IDS.map((id) => ({ id, food: catalog.foods.get(id)!, page: page(foodPagePath(id)!) }))
  const text = (html: string) => html.replace(/<!-- -->/g, '').replace(/<[^>]+>/g, '')
  const main = (p: SitePage) => /<main>[\s\S]*<\/main>/.exec(p.body)![0]
  const index = page('/foods/')

  it('えらんだ食品（約300品）のどれにもページがあり、検索に載せる（サイトマップに入る）', () => {
    expect(foodPages.length).toBeGreaterThanOrEqual(300)
    const xml = sitemapXml(pages)
    for (const { id, food, page: p } of foodPages) {
      expect(food, id).toBeDefined()
      expect(p, id).toBeDefined()
      expect(p.kind).toBe('static')
      expect(p.noindex).toBeUndefined()
      expect(xml).toContain(`<loc>https://mogushiru.app${p.path}</loc>`)
    }
    // 料理のページと同じ名前の食品は入れない（「肉じゃが カロリー」を2つのページで取り合わない）
    const dishNames = new Set(pages.filter((p) => /^\/dishes\/[a-z0-9-]+\/$/.test(p.path)).map((p) => p.crumbs?.at(-1)?.name))
    for (const { food, page: p } of foodPages) expect(dishNames.has(food.displayName), p.path).toBe(false)
  })

  it('どの食品にも、説明（src/pages/foodCopy.ts）がある。並べる成分には値があり、くらべる食品は成分表にある', () => {
    expect(Object.keys(FOOD_COPY).sort()).toEqual([...FOOD_PAGE_IDS].sort())
    for (const { id, food } of foodPages) {
      const copy = FOOD_COPY[id]
      expect(RANKING_NUTRIENTS.some((n) => n.key === copy.focus), id).toBe(true)
      expect(food.per100g[copy.focus], `${id} ${food.displayName} ${copy.focus}`).not.toBeNull()
      // 説明は、どの状態・どの種類の値かを1文以上で書く
      expect(copy.note, id).toMatch(/^.{6,}。$/)
      // 説明には、成分の量を数字で書かない（値は表から読む。成分表が変わっても、ずれない。「コップ1杯は200g」のような重さは書いてよい）
      expect(copy.note, id).not.toMatch(/\d+(\.\d+)?\s*(kcal|mg|µg|%)/)
      expect(copy.note, id).not.toContain('糖質')
      expect(new Set(copy.related.map((r) => r.id)).size, id).toBe(copy.related.length)
      for (const r of copy.related) {
        const other = catalog.foods.get(r.id)
        expect(other, `${id} → ${r.id}`).toBeDefined()
        expect(r.id, id).not.toBe(id)
        // 呼び名を書かないときは、ふだんの呼び名のある食品（成分表の長い名前のままでは出さない）
        if (!r.label) expect(other!.displayName, `${id} → ${r.id}`).not.toBe(other!.name)
      }
    }
  })

  it('タイトル・見出し・はじめの文は、その食品だけの量とカロリーからはじめる（ふだんの単位があれば1食分、なければ100g）', () => {
    const natto = page('/foods/natto/')
    expect(natto.title).toBe('納豆1パック（45g）のカロリーとたんぱく質｜モグシル')
    expect(text(/<h1[^>]*>(.*?)<\/h1>/.exec(natto.body)![1])).toBe('納豆1パック（45g）のカロリーとたんぱく質')
    expect(text(natto.body)).toContain('納豆のみなら、1パック（45g）で83kcal、たんぱく質7.4gです。100gあたりでは184kcal、たんぱく質16.5gです。')
    expect(natto.description.startsWith('納豆のみなら、1パック（45g）で83kcal、たんぱく質7.4gです。')).toBe(true)
    // 「1食分」としか言えない食品は、100gを先に答える
    const chicken = page('/foods/chicken-breast/')
    expect(chicken.title).toBe('鶏むね肉（皮なし）100gのカロリーとたんぱく質｜モグシル')
    expect(text(chicken.body)).toContain('鶏むね肉（皮なし）のみなら、100gで105kcal、たんぱく質23.3gです。1食分（80g）では84kcal、たんぱく質18.6gです。')
    expect(page('/foods/cabbage/').title).toBe('キャベツ100gのカロリーとビタミンC｜モグシル')
    // 1食分がちょうど100gの食品は、1食分だけ
    expect(page('/foods/banana/').title).toBe('バナナ1本（100g）のカロリーと炭水化物｜モグシル')
    expect(text(page('/foods/banana/').body)).not.toContain('100gあたりでは')
    // 名前にもう書いてある「（ゆで）」は、量の呼び名でくり返さない。量の呼び名に名前が入っているときは、名前をくり返さない
    expect(page('/foods/udon/').title).toBe('うどん（ゆで）1玉（200g）のカロリーと炭水化物｜モグシル')
    expect(page('/foods/mochi/').title).toBe('切りもち1個ほど（50g）のカロリーと炭水化物｜モグシル')
    // 菓子・飲み物・調味料は「〜は、」と書く
    expect(text(page('/foods/beer/').body)).toMatch(/ビールは、缶1本（350g）で\d+kcal、炭水化物[\d.]+gです。/)
    expect(text(page('/foods/soy-sauce/').body)).toMatch(/しょうゆ（濃口）は、小さじ1（6g）で\d+kcal、塩分[\d.]+gです。/)
    // さがすときの言葉に合わせた呼び名（塩分・鉄分・オメガ3脂肪酸）。数字で終わる呼び名は、量とのあいだをあける
    expect(page('/foods/pork-liver/').title).toBe('豚レバー100gのカロリーと鉄分｜モグシル')
    expect(page('/foods/egoma-oil/').title).toBe('えごま油大さじ1（12g）のカロリーとオメガ3脂肪酸｜モグシル')
    expect(text(page('/foods/garlic/').body)).toMatch(/にんにくのみなら、100gで\d+kcal、ビタミンB6 [\d.]+mgです。/)
    const titles = new Set<string>()
    for (const { food, page: p } of foodPages) {
      const h1 = text(/<h1[^>]*>(.*?)<\/h1>/.exec(p.body)![1])
      expect(h1, p.path).toMatch(/^.+（\d+(\.\d+)?g）のカロリーと.+$|^.+100gのカロリーと.+$/)
      // タイトルは、見出し＋サイトの名前。40字をこえるときは、見出しだけ
      expect([`${h1}｜モグシル`, h1], p.path).toContain(p.title)
      expect(p.title.length, p.title).toBeLessThanOrEqual(40)
      expect(p.title.endsWith('｜モグシル') || `${h1}｜モグシル`.length > 40, p.title).toBe(true)
      expect(p.body.match(/<h1/g), p.path).toHaveLength(1)
      expect(text(p.body), p.path).toContain(`${food.displayName}${/菓子|飲み物|調味料/.test(text(/<p class="text-xs font-bold text-coral-ink">(.*?)<\/p>/.exec(p.body)![1])) ? 'は、' : 'のみなら、'}`)
      expect(p.description.length, p.path).toBeLessThanOrEqual(170)
      titles.add(p.title)
    }
    expect(titles.size).toBe(foodPages.length)
  })

  it('1食分と100gの26成分の表があり、値はアプリの「食品を調べる」と同じ計算', () => {
    for (const { id, food, page: p } of foodPages) {
      const table = /<table[\s\S]*?<\/table>/.exec(main(p))![0]
      const rows = [...table.matchAll(/<tr class="border-t[^"]*">([\s\S]*?)<\/tr>/g)].map((m) => [...m[1].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/g)].map((c) => text(c[1]).trim()))
      expect(rows, p.path).toHaveLength(26)
      const serving = servingFor(food)
      const kcal = (grams: number) => String(Math.round(itemTotals({ uid: '', kind: 'food', refId: id, portion: grams }, catalog).values.energyKcal))
      const energy = rows.find((r) => r[0].startsWith('エネルギー'))!
      expect(energy[1], p.path).toBe(kcal(serving.grams))
      // 1食分が100gでない食品は、100gの列もある
      if (serving.grams !== 100) expect(energy[2], p.path).toBe(kcal(100))
      expect(energy.at(-1), p.path).toMatch(/^目安の[\d.]+%$/)
      // 成分表に食塩の値のない食品（焼酎など）は「—」
      expect(rows.find((r) => r[0].startsWith('食塩相当量'))!.at(-1), p.path).toMatch(food.per100g.salt === null ? /^—$/ : /^上限の[\d.]+%$/)
    }
  })

  it('食品の状態と出典（成分表の名前と食品番号）を書く。近い食品と100gあたりでくらべる', () => {
    for (const { id, food, page: p } of foodPages) {
      const body = text(main(p))
      expect(body, p.path).toContain('この値について')
      expect(body, p.path).toContain(FOOD_COPY[id].note)
      expect(body, p.path).toContain(`文部科学省「日本食品標準成分表（八訂）増補2023年」の「${food.name.replace(/[　 ]+/g, ' ').trim()}」（食品番号 ${id}）`)
    }
    const chicken = text(main(page('/foods/chicken-breast/')))
    expect(chicken).toContain('皮をのぞいた、生のむね肉')
    expect(chicken).toContain('状態や種類でくらべる（100gあたり）')
    expect(chicken).toContain('鶏むね肉（皮なし・焼き）')
  })

  it('アプリへのボタン：食べた量で計算する（その食品の栄養素の窓）・この食品を1日の食事に入れる', () => {
    for (const { id, page: p } of foodPages) {
      const buttons = new Map([...main(p).matchAll(/<a href="(\/(?:balance\/)?#[^"]+)"[^>]*>(.*?)<\/a>/g)].map((m) => [text(m[2]), m[1]]))
      expect(buttons.get('食べた量で計算する'), p.path).toBe(`/#food=${id}`)
      expect(buttons.get('この食品を1日の食事に入れる'), p.path).toBe(`/balance/#add=food.${id}`)
    }
  })

  it('食品の一覧（/foods/）に、どの食品も種類ごとに並ぶ。名前の横に、タイトルで先に答える量とカロリー', () => {
    expect(index.kind).toBe('static')
    expect(index.noindex).toBeUndefined()
    expect(index.title).toBe(`食品のカロリー・栄養成分の一覧（${foodPages.length}品）｜モグシル`)
    expect(index.title.length).toBeLessThanOrEqual(40)
    expect(index.crumbs).toEqual([{ name: 'モグシル', path: '/' }, { name: '食品のカロリー・栄養' }])
    expect(sitemapXml(pages)).toContain('<loc>https://mogushiru.app/foods/</loc>')
    const body = main(index)
    expect(body.match(/<h1/g)).toHaveLength(1)
    expect(index.body).not.toContain('style=')
    for (const { food, page: p } of foodPages) expect(body, p.path).toMatch(new RegExp(`<a href="${p.path}"[^>]*>${food.displayName.replace(/[（）/]/g, '\\$&')}</a>`))
    expect(text(body)).toMatch(/納豆1パック（45g） 83 kcal/)
    // 種類の見出しは、上の「種類へとぶ」リンクの行き先。どの種類にも食品がある
    const jumps = [...body.matchAll(/<a href="#(group-\d\d)"/g)].map((m) => m[1])
    const heads = [...body.matchAll(/<h2 id="(group-\d\d)"/g)].map((m) => m[1])
    expect(jumps).toEqual(heads)
    expect(heads.length).toBeGreaterThanOrEqual(15)
    expect(new Set(heads).size).toBe(heads.length)
    // みりん（成分表では「し好飲料類」）は、調味料に入れる
    const section = (id: string) => new RegExp(`<h2 id="${id}"[\\s\\S]*?</section>`).exec(body)![0]
    expect(section('group-17')).toContain('href="/foods/mirin/"')
    expect(section('group-16')).not.toContain('href="/foods/mirin/"')
    // ここにない食品は、名前でさがす（はじめのページ）へ
    expect(body).toMatch(/<a href="\/"[^>]*>食品を名前でさがす<\/a>/)
  })

  it('はじめのページの最初の HTML（定番の12品と一覧）・同じ種類の食品・食品の一覧・成分のランキングの食品の名前から、ふつうのリンクでつながる', () => {
    const lookup = page('/')
    for (const id of STAPLE_FOOD_IDS) expect(lookup.body, id).toContain(`<a href="${foodPagePath(id)}"`)
    expect(lookup.body).toMatch(/<a href="\/foods\/"[^>]*>食品のカロリー・栄養の一覧（\d+品）<\/a>/)
    // はじめのページの HTML を重くしない（300品ぜんぶは並べない）
    expect(lookup.body.match(/href="\/foods\/[a-z0-9-]+\/"/g)!.length).toBeLessThanOrEqual(STAPLE_FOOD_IDS.length)
    const linked = new Map<string, number>()
    for (const { page: p } of foodPages) {
      const nav = /<nav[^>]*aria-labelledby="other-foods"[\s\S]*?<\/nav>/.exec(p.body)![0]
      const links = [...nav.matchAll(/href="(\/foods\/[a-z0-9-]+\/)"/g)].map((m) => m[1])
      // 同じ種類の食品を12品まで。自分は入れない
      expect(links.length, p.path).toBeLessThanOrEqual(12)
      expect(links, p.path).not.toContain(p.path)
      for (const to of links) linked.set(to, (linked.get(to) ?? 0) + 1)
      expect(nav, p.path).toMatch(new RegExp(`<a href="/foods/#group-\\d\\d"[^>]*>食品の一覧（${foodPages.length}品）を見る</a>`))
    }
    // どの食品のページも、一覧のほかに、ほかの食品のページからリンクされる（種類に1品だけのときは、一覧から）
    for (const { page: p } of foodPages) expect(linked.get(p.path) ?? 0, p.path).toBeGreaterThanOrEqual(1)
    // ランキングでは、食品の名前がそのままリンク
    const nutrientPages = pages.filter((p) => /^\/nutrients\/[a-z0-9-]+\/$/.test(p.path))
    for (const id of STAPLE_FOOD_IDS) {
      const food = catalog.foods.get(id)!
      const from = nutrientPages.filter((n) => new RegExp(`<a href="${foodPagePath(id)}"[^>]*>${food.displayName.replace(/[（）]/g, '\\$&')}</a>`).test(n.body))
      expect(from.length, id).toBeGreaterThanOrEqual(2)
    }
    // 食品のページへのリンクは、どれも実際にあるページを指す（ページのない食品の名前は、リンクにしない）
    for (const p of pages) for (const m of p.body.matchAll(/href="(\/foods\/[a-z0-9-]+\/)"/g)) expect(foodIdFromPath(m[1]), `${p.path} → ${m[1]}`).not.toBeNull()
    // どのページのフッターからも、食品の一覧へ
    for (const p of pages.filter((x) => x.kind === 'static')) expect(/<footer[\s\S]*<\/footer>/.exec(p.body)![0], p.path).toContain('<a href="/foods/"')
  })

  it('多くとれる栄養素から成分のランキングへ、使う料理から料理のページへ行ける', () => {
    const natto = main(page('/foods/natto/'))
    expect(text(natto)).toContain('1パック（45g）で多くとれる栄養素')
    expect(natto).toMatch(/<a href="\/nutrients\/fiber\/"[^>]*>食物繊維<\/a>/)
    expect(natto).toMatch(/<a href="\/dishes\/[a-z0-9-]+\/"[^>]*>納豆ごはん<\/a>/)
    for (const { page: p } of foodPages) {
      for (const m of main(p).matchAll(/href="(\/(?:nutrients|dishes)\/[a-z0-9-]+\/)"/g)) expect(pages.some((x) => x.path === m[1]), `${p.path} → ${m[1]}`).toBe(true)
    }
  })

  it('パンくずは「モグシル › 食品のカロリー・栄養（一覧）› 食品の名前」。style 属性は使わない', () => {
    for (const { food, page: p } of foodPages) {
      expect(p.crumbs).toEqual([{ name: 'モグシル', path: '/' }, { name: '食品のカロリー・栄養', path: '/foods/' }, { name: food.displayName }])
      expect(p.body, p.path).not.toContain('style=')
    }
    const out = renderDocument(TEMPLATE, page('/foods/natto/'))
    expect(out).toContain('"@type":"BreadcrumbList"')
    expect(out).toContain('"item":"https://mogushiru.app/foods/"')
    expect(out).toContain('"item":"https://mogushiru.app/foods/natto/"')
    expect(out).toContain('<meta property="og:image" content="https://mogushiru.app/og/foods-natto.png" />')
    expect(renderDocument(TEMPLATE, index)).toContain('<meta property="og:image" content="https://mogushiru.app/og/foods.png" />')
  })

  it('アプリのプログラムは読まず、小さなプログラムだけを読む：食品のページは「戻る」でアプリの画面にもどるため、食品の一覧は以前のアドレス（/foods/#food=…）を送るため', () => {
    const out = renderDocument(TEMPLATE, page('/foods/natto/'))
    expect(out).not.toContain('type="module"')
    expect(out.match(/<script src="[^"]+"[^>]*>/g)).toEqual(['<script src="/back-reload.js" defer>'])
    expect(existsSync(new URL('../../public/back-reload.js', import.meta.url))).toBe(true)
    const list = renderDocument(TEMPLATE, index)
    expect(list).not.toContain('type="module"')
    expect(list.match(/<script src="[^"]+"[^>]*>/g)).toEqual(['<script src="/foods-index.js" defer>'])
    // 以前の「食品を調べる」は /foods/ だった。そのころのリンク（/foods/#food=04046・#compare=…）を、いまの場所（/#food=04046）へ送る
    const script = readFileSync(new URL('../../public/foods-index.js', import.meta.url), 'utf8')
    expect(script).toContain("location.replace('/' + location.hash)")
    expect(script).toMatch(/\^#\(food\|compare\)=/)
    // 料理の一覧だけは、検索・しぼりこみの小さなプログラムを読む
    // 成分のページのうち、楽天市場の商品の例を出すページは、そのための小さなプログラムを読む（設定があるときだけ。くわしくは「楽天市場でさがす欄」のテスト）
    const shop = (p: SitePage) => (rakutenApi() && p.body.includes('id="shop"') ? RAKUTEN_SHOP_SCRIPT : undefined)
    for (const p of pages.filter((x) => x.kind === 'static'))
      expect(p.script, p.path).toBe(foodIdFromPath(p.path) ? '/back-reload.js' : p.path === '/foods/' ? '/foods-index.js' : p.path === '/dishes/' ? '/dish-index.js' : shop(p))
    expect(renderDocument(TEMPLATE, page('/nutrients/salt/'))).not.toMatch(/<script src=/)
    expect(renderDocument(TEMPLATE, page('/menus/'))).not.toMatch(/<script src=/)
  })
})

describe('読みもののページの上のメニューと、アプリへの入口', () => {
  const reading = pages.filter((p) => p.kind === 'static')
  const header = (p: SitePage) => /<header[\s\S]*?<\/header>/.exec(p.body)?.[0] ?? ''
  // 追従するボタン（本文のあと、フッターの前。main の外）
  const sticky = (p: SitePage) => /<a href="([^"]+)"[^>]*>(.*?)<\/a>/.exec(/<\/main>([\s\S]*?)<footer/.exec(p.body)?.[1] ?? '')
  const text = (html: string) => html.replace(/<!-- -->/g, '').replace(/<[^>]+>/g, '')

  it('どのページの上にも、同じメニューがある：栄養バランスを計算する（ボタン）・食品を調べる・ランキング・献立の例・料理のカロリー・栄養', () => {
    expect(reading.length).toBeGreaterThan(290)
    for (const p of [...reading, NOT_FOUND_PAGE()]) {
      const head = header(p)
      expect(head, p.path).toContain('aria-label="サイトのメニュー"')
      expect(head, p.path).toMatch(/<a href="\/balance\/" aria-label="栄養バランスを計算する"/)
      const links = [...head.matchAll(/<li><a href="([^"]+)"[^>]*>(.*?)<\/a><\/li>/g)].map((m) => [m[1], text(m[2])])
      expect(links, p.path).toEqual([
        ['/', '食品を調べる'],
        ['/nutrients/', 'ランキング'],
        ['/menus/', '献立の例'],
        ['/dishes/', '料理のカロリー・栄養'],
      ])
    }
  })

  it('いまいる場所（食品を調べる・ランキング・献立の例・料理のカロリー・栄養）に印がつく', () => {
    const current = (p: SitePage) => /<a href="([^"]+)" aria-current="true"/.exec(header(p))?.[1]
    for (const p of reading) {
      const section = /^\/(foods|nutrients|menus|dishes)\//.exec(p.path)?.[1]
      // 食品のページ（/foods/natto/ など）では「食品を調べる」（はじめのページ /）に印
      expect(current(p), p.path).toBe(section === 'foods' ? '/' : section ? `/${section}/` : undefined)
    }
    expect(current(NOT_FOUND_PAGE())).toBeUndefined()
  })

  it('長いページには、画面の下に追従するボタンがある。料理のページは「この料理を1日の食事に入れる」、食品のページは「この食品を1日の食事に入れる」、食品の一覧は「食品を名前でさがす」、ほかは「栄養バランスを計算する」', () => {
    for (const p of reading) {
      const found = sticky(p)
      expect(found, p.path).not.toBeNull()
      const id = /^\/dishes\/([a-z0-9-]+)\/$/.exec(p.path)?.[1]
      const foodId = foodIdFromPath(p.path)
      if (id) expect([found![1], text(found![2])], p.path).toEqual([`/balance/#add=${id}`, 'この料理を1日の食事に入れる'])
      else if (foodId) expect([found![1], text(found![2])], p.path).toEqual([`/balance/#add=food.${foodId}`, 'この食品を1日の食事に入れる'])
      else if (p.path === '/foods/') expect([found![1], text(found![2])], p.path).toEqual(['/', '食品を名前でさがす'])
      else expect([found![1], text(found![2])], p.path).toEqual(['/balance/', '栄養バランスを計算する'])
    }
    // 404 は短いので出さない
    expect(sticky(NOT_FOUND_PAGE())).toBeNull()
  })

  it('料理のページのボタンは、押すと何が起きるかを書く：1日の食事に入れる・材料と量を変える・作る人数を変える', () => {
    const p = page('/dishes/saba-misoni/')
    const main = /<main>[\s\S]*<\/main>/.exec(p.body)![0]
    const buttons = new Map([...main.matchAll(/<a href="(\/(?:customize\/|balance\/)?#[^"]+)"[^>]*>(.*?)<\/a>/g)].map((m) => [text(m[2]), m[1]]))
    expect(buttons.get('この料理を1日の食事に入れる')).toBe('/balance/#add=saba-misoni')
    expect(buttons.get('材料と量を変えて栄養を計算する')).toBe('/customize/#dish=saba-misoni')
    expect(buttons.get('作る人数を変えて見る')).toBe('/customize/#dish=saba-misoni&amp;tab=recipe')
  })

  it('アプリへのボタンに「アプリをひらく」「モグシルで開く」と書かない（何ができるかを書く）', () => {
    for (const p of [...pages, NOT_FOUND_PAGE()]) {
      for (const [, label] of p.body.matchAll(/<a [^>]*>(.*?)<\/a>/g)) expect(text(label), p.path).not.toMatch(/アプリを(ひら|開)く|モグシルで(ひら|開)く|アプリで(ひら|開)く/)
    }
  })

  it('呼び名をそろえる：「選ぶ」「献立の例」「アレンジ」と書き、「えらぶ」「献立案」「理想の献立」「カスタマイズ」は使わない', () => {
    for (const p of [...pages, NOT_FOUND_PAGE()]) {
      for (const s of [p.title, p.description, text(p.body)]) expect(s, p.path).not.toMatch(/えら[ばびぶべぼん]|献立案|理想の献立|カスタマイズ/)
    }
  })
})
