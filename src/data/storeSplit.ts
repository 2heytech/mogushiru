// コンビニ・メーカーの商品を2つのファイルに分けて配る（vite.config.ts がビルドのときに作り、src/data/catalog.ts が読む）。
// 全部（store-products.json）は圧縮後でも約0.65MB あり、遅い回線では読み終えるまで10秒以上かかる。
// よくさがされる商品（コンビニ3社・外食チェーン・売れ筋のメーカー品。約4,300品・圧縮後約0.15MB）を先に配り、
// そのほか（トップバリュ・メーカー品）はあとから読む。2つを合わせると、もとの並び（カテゴリ順）にもどる。
// vite.config.ts からも読むので、ほかのファイルを import しない
export const STORES_FIRST_PATH = '/data/store-products-1.json'
export const STORES_REST_PATH = '/data/store-products-2.json'

type Item = { jan: string }
export type StoresFirst<T extends Item = Item> = {
  products: T[]
  // もとの並びでの位置。前の商品からいくつ先か（はじめの商品は -1 からいくつ先か）
  gaps: number[]
  // 2つのファイルを合わせた数（ちがう時に作ったファイルと組み合わせていないかを見る）
  total: number
}
export type StoresRest<T extends Item = Item> = { products: T[]; total: number }

// 先に配る商品：コンビニ3社・外食チェーンと、売れ筋のメーカー品（data/makers/labels.json）
export const isFirstStoreProduct = (p: Item, bestSellers: ReadonlySet<string>) => /^(seven|famima|lawson|chain)-/.test(p.jan) || bestSellers.has(p.jan)

export function splitStoreProducts<T extends Item>(products: T[], first: (p: T) => boolean): { first: StoresFirst<T>; rest: StoresRest<T> } {
  const head: T[] = []
  const tail: T[] = []
  const gaps: number[] = []
  let last = -1
  products.forEach((p, i) => {
    if (first(p)) {
      head.push(p)
      gaps.push(i - last)
      last = i
    } else tail.push(p)
  })
  return { first: { products: head, gaps, total: products.length }, rest: { products: tail, total: products.length } }
}

// 2つを、もとの並びにもどす。組み合わせがおかしい（数が合わない）ときは、先のファイルのあとに並べる
export function joinStoreProducts<T extends Item>(first: StoresFirst<T>, rest: StoresRest<T>): T[] {
  const total = first.products.length + rest.products.length
  const plain = () => [...first.products, ...rest.products]
  if (first.total !== total || rest.total !== total || first.gaps.length !== first.products.length) return plain()
  const out: (T | undefined)[] = new Array(total)
  let pos = -1
  for (let i = 0; i < first.products.length; i++) {
    pos += first.gaps[i]
    if (pos >= total || out[pos] !== undefined) return plain()
    out[pos] = first.products[i]
  }
  let r = 0
  for (let i = 0; i < total; i++) if (out[i] === undefined) out[i] = rest.products[r++]
  return out as T[]
}
