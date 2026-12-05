import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Catalog } from '../domain/nutrition'
import { warmUpSearch } from '../domain/search'
import type { Dish, Food, MyDish, Product } from '../domain/types'
import { loadFonts } from '../fonts'
import { FOODS_DATA_PATH } from './dataPaths'
import { mergeProducts, withNullNutrients } from './products'
import { joinStoreProducts, STORES_FIRST_PATH, STORES_REST_PATH, type StoresFirst, type StoresRest } from './storeSplit'

// 読み込めなかったデータの呼び名（画面の「〜のデータを読み込めませんでした」に出す）
export const STORES_DATA_NAME = 'コンビニ・メーカーの商品'

export type CatalogState =
  | { status: 'loading' }
  | {
      status: 'ready'
      catalog: Omit<Catalog, 'myDishes'>
      productCategories: Record<string, string>
      // 読み込めなかったデータ（料理・市販品・食材・コンビニ・メーカーの商品）。通信の失敗など。画面には、もう一度読み込む案内を出す
      failed: string[]
      // コンビニ・メーカーの商品（store-products.json、約8MB）を読み終えたか。読み込めなかったときも true（failed に入る）
      storesLoaded: boolean
    }

export type CatalogHandle = {
  state: CatalogState
  // 料理・市販品・食材の3つがそろう前に、読み終えた分だけで作ったカタログ（食材を読み終えてから。そろったら null で、state を使う）。
  // 「食品を調べる」で、先にさがせるようにする
  early: Omit<Catalog, 'myDishes'> | null
  // コンビニ・メーカーの商品を読みはじめる（何回呼んでもよい）。使う画面をひらいたときに呼ぶ
  loadStores: () => void
  // 読み込めなかったデータを、もう一度読みにいく
  retry: () => void
  // もう一度読みにいっているあいだ true
  retrying: boolean
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

// 通信がいっとき切れただけのこともあるので、少し待ってもう1回だけ試す。それでもだめなら null
export async function fetchWithRetry<T>(read: () => Promise<T | null>, tries = 2, pauseMs = 800): Promise<T | null> {
  for (let i = 0; i < tries; i++) {
    try {
      const value = await read()
      if (value !== null) return value
    } catch {
      // 下でもう一度
    }
    if (i < tries - 1) await wait(pauseMs)
  }
  return null
}

const loadJson = <T,>(path: string): Promise<T | null> =>
  fetchWithRetry(async () => {
    const res = await fetch(path)
    return res.ok ? ((await res.json()) as T) : null
  })

// 画面を1回描いてから動かす（先に出した画面を待たせないように）
function afterPaint(f: () => void) {
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => setTimeout(f, 0))
  else setTimeout(f, 0)
}

// 料理を選ぶ画面の検索で使う名前・よみ（pickerCards.ts の fields と同じもの）
const productFields = (products: Iterable<Product>) => [...products].flatMap((x) => [x.name, x.brand])

type Main = {
  catalog: Omit<Catalog, 'myDishes'>
  others: Product[]
  productCategories: Record<string, string>
  failed: string[]
}
// コンビニ・メーカーの商品：まだ読んでいない（null）・読み込めなかった・読み終えた
type Stores = null | 'failed' | Product[]
// そのうち先に読む分（コンビニ3社・外食チェーン・売れ筋のメーカー品。src/data/storeSplit.ts）
type First = null | 'failed' | StoresFirst<Product>

// 料理・市販品・食材の、それぞれの読み込み：まだ（undefined）・読み込めなかった（null）・読み終えた
type Part<T> = T | null | undefined
export type MainParts = {
  foods: Part<Food[]>
  dishes: Part<Dish[]>
  products: Part<{ products: Product[]; categories?: Record<string, string> }>
}
const NO_PARTS: MainParts = { foods: undefined, dishes: undefined, products: undefined }

// 料理・市販品・食材の3つとも読み終えたら（読み込めなかったものもふくめて）、まとめる。まだのものがあれば null
export function mainFromParts(parts: MainParts): Main | null {
  const { foods, dishes, products } = parts
  if (foods === undefined || dishes === undefined || products === undefined) return null
  const failed = [dishes === null && '料理', products === null && '市販品', foods === null && '食材'].filter((x): x is string => Boolean(x))
  const others = products?.products ?? []
  return {
    catalog: {
      dishes: new Map((dishes ?? []).map((x) => [x.id, x])),
      products: mergeProducts([], others),
      foods: new Map((foods ?? []).map((x) => [x.id, x])),
    },
    others,
    productCategories: products?.categories ?? {},
    failed,
  }
}

// 「食品を調べる」で先に使う分：食材を読み終えたら、料理・市販品を待たずに、読み終えたものだけでさがせるようにする。
// コンビニ・外食チェーンなどの商品を先に読み終えていれば、それも入れる。食材をまだ読んでいない（読み込めなかった）ときは null
export function earlyCatalog(parts: MainParts, firstStores: Product[] | null = null): Omit<Catalog, 'myDishes'> | null {
  if (!parts.foods) return null
  return {
    dishes: new Map((parts.dishes ?? []).map((x) => [x.id, x])),
    products: mergeProducts(firstStores ?? [], parts.products?.products ?? []),
    foods: new Map(parts.foods.map((x) => [x.id, x])),
  }
}

// 読み終えたデータから、画面にわたす形を作る。コンビニ・メーカーの商品を全部読み終えるまでは、先に読んだ分（firstStores）を足しておく
// （「食品を調べる」で先にさがせるように。全部そろうまで storesLoaded は false のまま）
export function catalogState(main: Main | null, stores: Stores, firstStores: Product[] | null = null): CatalogState {
  if (!main) return { status: 'loading' }
  const products = Array.isArray(stores) ? stores : firstStores
  return {
    status: 'ready',
    productCategories: main.productCategories,
    catalog: products ? { ...main.catalog, products: mergeProducts(products, main.others) } : main.catalog,
    failed: stores === 'failed' ? [...main.failed, STORES_DATA_NAME] : main.failed,
    storesLoaded: stores !== null,
  }
}

// 届いた JSON を読んで、省いた栄養素を null で補う（読めなければ null）。中身を読むのは、画面を出したあと
const readStoresFile = <T extends { products: Product[] }>(path: string, priority: RequestPriority = 'auto'): Promise<T | null> =>
  fetchWithRetry(async () => {
    const res = await fetch(path, { priority })
    return res.ok ? res.blob() : null
  }).then(
    (blob) =>
      new Promise((resolve) =>
        afterPaint(async () => {
          try {
            const data = blob ? (JSON.parse(await blob.text()) as T) : null
            resolve(data ? { ...data, products: data.products.map(withNullNutrients) } : null)
          } catch {
            resolve(null)
          }
        }),
      ),
  )

// 生成済みの配信用JSON（public/data）を読む。
// 食材を先に読み、読み終えたら料理・市販品を読む（「食品を調べる」で、料理・市販品を待たずに食材をさがせるように。early）。
// コンビニ・メーカーの商品は大きい（圧縮後でも約0.7MB）ので、はじめには読まない。使う画面（1日の食事・料理を選ぶ・食品を調べる・
// 献立の例から選ぶ など）をひらいたときに loadStores() で読みはじめ、読み終えたら足す（最初の画面を見るだけの人には読ませない）。
// 2つに分けて配っている（src/data/storeSplit.ts）：よくさがされる分（約0.15MB）は食材を読み終えたらすぐ、そのほかは料理・市販品・食材がそろってから。
// 読み込めなかったデータは failed に入れ、空として扱う（画面は止めない。もう一度読み込む案内を出す）
export function useCatalog(): CatalogHandle {
  const [parts, setParts] = useState<MainParts>(NO_PARTS)
  const [stores, setStores] = useState<Stores>(null)
  const [first, setFirst] = useState<First>(null)
  const [storesWanted, setStoresWanted] = useState(false)
  // retry() で読み込みをやり直すたびに1つふえる（料理・市販品・食材と、コンビニ・メーカーの商品で別べつに）
  const [mainAttempt, setMainAttempt] = useState(0)
  const [storesAttempt, setStoresAttempt] = useState(0)
  const [firstAttempt, setFirstAttempt] = useState(0)
  const [retryingStores, setRetryingStores] = useState(false)
  // やり直すときに、どれを読みにいくかを見る（retry() で、読み込めなかったものを「まだ」にもどしてある）
  const partsRef = useRef(parts)
  const firstRef = useRef(first)
  useEffect(() => {
    partsRef.current = parts
    firstRef.current = first
  }, [parts, first])

  useEffect(() => {
    let alive = true
    // はじめは3つとも。やり直すときは、読み込めなかったもの（retry() で「まだ」にもどしたもの）だけ。読めているものは、そのまま使う
    const want = (k: keyof MainParts) => mainAttempt === 0 || partsRef.current[k] === undefined
    const wanted = { foods: want('foods'), dishes: want('dishes'), products: want('products') }
    const put = <K extends keyof MainParts>(k: K, v: MainParts[K]) => {
      if (alive) setParts((p) => ({ ...p, [k]: v }))
    }
    const foods = wanted.foods ? loadJson<{ foods: Food[] }>(FOODS_DATA_PATH).then((f) => put('foods', f?.foods ?? null)) : Promise.resolve()
    // 料理・市販品は、食材を読み終えてから（同時にダウンロードすると、遅い回線では食材が届くのも遅れる）。本文の書体も、そこから読みはじめる（src/fonts.ts）
    void foods.then(() => {
      loadFonts()
      if (!alive) return
      if (wanted.dishes) void loadJson<{ dishes: Dish[] }>('/data/dishes.json').then((d) => put('dishes', d?.dishes ?? null))
      if (wanted.products) void loadJson<{ products: Product[]; categories?: Record<string, string> }>('/data/products.json').then((p) => put('products', p ?? null))
    })
    return () => {
      alive = false
    }
  }, [mainAttempt])

  const main = useMemo(() => mainFromParts(parts), [parts])
  const firstProducts = first && first !== 'failed' ? first.products : null
  const early = useMemo(() => (main ? null : earlyCatalog(parts, firstProducts)), [main, parts, firstProducts])

  // 3つとも読み終えたら、検索に使う読みを、手が空いたときに作っておく
  useEffect(() => {
    if (!main) return
    const { catalog } = main
    return warmUpSearch([
      ...[...catalog.dishes.values()].flatMap((x) => [x.name, x.kana]),
      ...[...catalog.foods.values()].flatMap((x) => [x.displayName, x.kana, x.name]),
      ...productFields(catalog.products.values()),
    ])
  }, [main])

  // 先に読む分：食材を読み終えたら取りにいく（料理・市販品と同じとき。小さいので、料理・市販品はあまり遅れない）
  const foodsDone = parts.foods !== undefined
  useEffect(() => {
    if (!foodsDone || !storesWanted || (firstRef.current && firstRef.current !== 'failed')) return
    let alive = true
    let stop = () => {}
    // 料理・市販品と同じときに読むので、先に届くようにする（遅い回線で「ファミチキ」などが早く出るように）
    void readStoresFile<StoresFirst<Product>>(STORES_FIRST_PATH, 'high').then((data) => {
      if (!alive) return
      setFirst(data ?? 'failed')
      if (!data) setRetryingStores(false)
      else stop = warmUpSearch(productFields(data.products))
    })
    return () => {
      alive = false
      stop()
    }
  }, [foodsDone, storesWanted, firstAttempt])

  // のこり：料理・食材を読み終えてから取りにいく（同時にダウンロードすると、遅い回線では料理・食材の読み込みまで遅れる）
  const mainReady = main !== null
  const firstLoaded = firstProducts !== null
  useEffect(() => {
    if (!mainReady || !firstLoaded) return
    let alive = true
    let stop = () => {}
    void readStoresFile<StoresRest<Product>>(STORES_REST_PATH).then((rest) => {
      const head = firstRef.current
      if (!alive || !head || head === 'failed') return
      setStores(rest ? joinStoreProducts(head, rest) : 'failed')
      setRetryingStores(false)
      if (rest) stop = warmUpSearch(productFields(rest.products))
    })
    return () => {
      alive = false
      stop()
    }
  }, [mainReady, firstLoaded, storesAttempt])

  // 先に読む分を読み込めなかったときは、のこりも読まない（読み込めなかった扱い）
  const storesNow: Stores = first === 'failed' ? 'failed' : stores
  const state = useMemo(() => catalogState(main, storesNow, firstProducts), [main, storesNow, firstProducts])
  const loadStores = useCallback(() => setStoresWanted(true), [])
  const mainFailed = Boolean(main && main.failed.length > 0)
  const storesFailed = storesNow === 'failed'
  // 読み込めなかったものだけを取りなおす（読めているものは、そのまま使う）
  const retry = useCallback(() => {
    if (mainFailed) {
      setParts((p) => ({ foods: p.foods ?? undefined, dishes: p.dishes ?? undefined, products: p.products ?? undefined }))
      setMainAttempt((n) => n + 1)
    }
    if (storesFailed) {
      setRetryingStores(true)
      setStores(null)
      // 先に読む分から読めなかったときは、そこから。読めていれば、のこりだけ
      if (firstRef.current === 'failed') {
        setFirst(null)
        setFirstAttempt((n) => n + 1)
      } else setStoresAttempt((n) => n + 1)
    }
  }, [mainFailed, storesFailed])
  // 料理・市販品・食材をやり直しているあいだは、3つがそろっていない
  const retryingMain = mainAttempt > 0 && main === null
  return { state, early, loadStores, retry, retrying: retryingMain || retryingStores }
}

// ブラウザに保存したお気に入り（料理・登録した市販品）を足したカタログ
export const withMyData = (c: Omit<Catalog, 'myDishes'>, myDishes: MyDish[], myProducts: Product[]): Catalog => ({
  ...c,
  products: myProducts.length ? new Map([...c.products, ...myProducts.map((p) => [p.jan, p] as const)]) : c.products,
  myDishes: new Map(myDishes.map((d) => [d.id, d])),
})
