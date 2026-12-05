// 使い方: npx tsx scripts/build-store-products.ts
// data/raw/stores/*.json（scripts/fetch-stores.ts で取得）と data/makers/*.json（メーカー公式サイトで確かめた表示）から、
// 配信用の public/data/store-products.json を作る
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { CHAINS, toChainProduct, type ChainId, type ChainItem } from './lib/chains'
import { isImplausible, readMakerLabels, toMakerProduct } from './lib/makers'
import { STORES, isAmbiguousItem, toStoreProduct, type StoreId, type StoreItem } from './lib/stores'

const products = []
const stores = []
for (const store of Object.keys(STORES) as StoreId[]) {
  const path = `data/raw/stores/${store}.json`
  if (!existsSync(path)) continue
  const raw = JSON.parse(readFileSync(path, 'utf8')) as { fetchedAt: string; items: StoreItem[] }
  // 地域ごとに番号の違う同じ商品（名前も栄養成分も同じもの）は1つにまとめる
  const seen = new Set<string>()
  const items = raw.items.filter((i) => {
    if (isAmbiguousItem(i)) return false
    const key = JSON.stringify([i.name, i.label])
    return !seen.has(key) && seen.add(key)
  })
  products.push(...items.map(toStoreProduct))
  stores.push({ id: store, name: STORES[store].name, url: STORES[store].site, fetchedAt: raw.fetchedAt, count: items.length })
  console.log(`${STORES[store].name}: ${items.length}品（${raw.fetchedAt} 取得）`)
}

// 外食チェーンのメニュー（data/raw/chains/*.json。scripts/fetch-chains.ts で取得）。値は1食あたり
const chainProducts = []
for (const chain of Object.keys(CHAINS) as ChainId[]) {
  const path = `data/raw/chains/${chain}.json`
  if (!existsSync(path)) continue
  const raw = JSON.parse(readFileSync(path, 'utf8')) as { fetchedAt: string; items: ChainItem[] }
  chainProducts.push(...raw.items.map(toChainProduct))
  stores.push({ id: `chain-${chain}`, name: CHAINS[chain].name, url: CHAINS[chain].list, fetchedAt: raw.fetchedAt, count: raw.items.length })
  console.log(`${CHAINS[chain].name}: ${raw.items.length}品（${raw.fetchedAt} 取得）`)
}
products.push(...chainProducts)

const makers = readMakerLabels()
const converted = makers.map(toMakerProduct).filter((p) => p !== null)
const makerProducts = converted.filter((p) => !isImplausible(p))
for (const p of converted.filter(isImplausible)) console.log(`値が合わないので除外: ${p.brand} ${p.name}`)
// 売上上位・定番のメーカー品（labels.json）を先に、食品カテゴリーごとの主要メーカーの商品はお店の商品のあとに並べる
const best = new Set((JSON.parse(readFileSync('data/makers/labels.json', 'utf8')) as { items: { jan: string }[] }).items.map((i) => i.jan))
products.unshift(...makerProducts.filter((p) => best.has(p.jan)))
products.push(...makerProducts.filter((p) => !best.has(p.jan)))
// 「おすすめ」で食事に選ぶことの多いものが先に来るよう、カテゴリ順に並べる
// （同じカテゴリの中は売れ筋のメーカー品・セブン・ファミマ・ローソン・トップバリュ・外食チェーン・ほかのメーカー品の順）
const CATEGORY_ORDER = ['onigiri', 'bento', 'sandwich', 'noodle', 'bread', 'side', 'dairy', 'snack', 'dessert', 'drink', 'alcohol']
const rank = (c: string) => (CATEGORY_ORDER.includes(c) ? CATEGORY_ORDER.indexOf(c) : CATEGORY_ORDER.length)
products.sort((a, b) => rank(a.category) - rank(b.category))

console.log(`メーカー公式サイト: ${makerProducts.length}品（表示の項目が足りない・値が合わない ${makers.length - makerProducts.length}品は除外）`)

writeFileSync(
  'public/data/store-products.json',
  JSON.stringify({
    source: {
      name: 'コンビニ各社・食品メーカー各社・外食チェーン各社の公式サイトの商品情報',
      processing:
        '商品ページ・栄養成分の一覧の表示から、商品名と栄養成分の数値だけを取り出して作成。商品ごとに出典URLと取得日を記録。表示にアルコール量のないお酒は、商品名の度数か表示のエネルギーから推定',
    },
    stores,
    // 書かれていない栄養素（null）はファイルを小さくするため省く。アプリで読むときに null を補う
    products: products.map((p) => ({ ...p, nutrients: Object.fromEntries(Object.entries(p.nutrients).filter(([, v]) => v !== null)) })),
  }),
)
console.log(`合計 ${products.length}品を書き出しました`)
