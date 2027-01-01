import { COMPARE_MAX, nearFoods } from '../domain/foodCompare'
import { romajiToKana } from '../domain/fuzzy'
import {
  andQuery,
  eachWord,
  hasLiteral,
  hasLooseSpelling,
  isEnglishWord,
  matchLookup,
  parseLookupQuery,
  RANK_HIDDEN_ONLY,
  RANK_PREFIX,
  splitCandidates,
  storeOf,
  withoutNo,
  withoutNoiseSuffix,
  wordLike,
  type LookupMode,
  type LookupQuery,
} from '../domain/lookupQuery'
import type { Catalog } from '../domain/nutrition'
import { mealFirstRank } from '../domain/popular'
import { representativeProducts } from '../domain/productGroups'
import { familiarFoodIds, FOOD_GROUP_LABEL, MORE_NAMED_FOOD_IDS, NAMED_FOOD_IDS } from '../domain/ranking'
import { servingFor } from '../domain/serving'
import { isSupplement } from '../domain/supplement'
import type { Dish, DishCategory, Food, MenuItem, Product } from '../domain/types'
import { STAPLE_FOOD_IDS } from '../routes'
import { MY_PRODUCT_PREFIX, recentMyDishes } from '../store/useAppStore'
import { categoryImage, foodImage } from './illustration'
import { DISH_CATEGORY_LABEL, PRODUCT_STORES } from './labels'
import { dishCard, myDishCard, productCard, productStore, type Card } from './pickerCards'

// 「食品を調べる」の「名前でさがす」：食材・料理・市販品を名前や種類でさがして、その栄養素を見る。
// 料理を選ぶ画面（pickerCards.ts）とちがって、どの食事に入れるかは決めずにさがすので、並びは区分によらない

export type LookupKind = 'food' | 'dish' | 'product'
export const LOOKUP_KINDS: LookupKind[] = ['food', 'dish', 'product']
export const LOOKUP_KIND_LABEL: Record<LookupKind, string> = { food: '食材', dish: '料理', product: '市販品' }

// 候補と、その種類の中の分け方（食材は食品群、料理は主食・主菜など、市販品は店・メーカー）
export type LookupHit = { card: Card; facet: string }
export type LookupSection = { kind: LookupKind; hits: LookupHit[] }
// split：入れた言葉そのままでは見つからず、2つの言葉に分けてさがしたとき、その2つ。
// either：2つ以上の言葉のすべてに一致するものがなく、どれかに一致するものを出したとき、その言葉（「鹿肉 牛肉」→ 鹿肉と牛肉）。
// near：見つからなかったので、打ちまちがいを許して近い名前のものを出したとき。
// missingStore：店の名前といっしょに入れた言葉（「セブン サラダチキン」）が、その店の商品になかったので、ほかのものを出したとき、その店の呼び名
export type LookupResult = { sections: LookupSection[]; split: [string, string] | null; either?: string[]; near?: boolean; missingStore?: { store: string; words: string[] } }

// 栄養素を見る食品と量（1日の食事の項目と同じ形。量は MenuItem.portion と同じ決まり）
export type LookupItem = Omit<MenuItem, 'uid'>

// 画面に出せるか（データの更新でなくなった市販品などは出さない）
export function lookupItemExists(item: Pick<LookupItem, 'kind' | 'refId'>, catalog: Catalog): boolean {
  if (item.kind === 'food') return catalog.foods.has(item.refId)
  if (item.kind === 'dish') return catalog.dishes.has(item.refId)
  if (item.kind === 'myDish') return catalog.myDishes.has(item.refId)
  return catalog.products.has(item.refId)
}

// ---- 種類の中の分け方 ----

const FACET_MY = 'my'
const FACET_OTHER = 'other'

// 食材：食品群。よく調べるものから（成分表の番号順ではなく）
const FOOD_FACETS = ['01', '11', '10', '12', '13', '04', '06', '07', '02', '08', '09', '05', '15', '16', '17', '14', '03', '18']
const DISH_FACETS: DishCategory[] = ['staple', 'main', 'side', 'soup', 'noodle', 'bowl', 'bread', 'snack', 'drink', 'alcohol']
// 市販品：コンビニ → 外食チェーン → スーパー → メーカー
const PRODUCT_FACETS = ['seven', 'famima', 'lawson', 'chain', 'topvalu', 'maker']
const STORE_LABEL: Record<string, string> = Object.fromEntries(PRODUCT_STORES.map((s) => [s.id, s.label]))

export type LookupFacet = { id: string; label: string; image?: string }

// 種類ごとの分け方の一覧（並び順つき）。home：さがす前の「種類からさがす」に出すもの（お気に入り・そのほかは出さない）
export function lookupFacets(kind: LookupKind, { showAlcohol, home = false }: { showAlcohol: boolean; home?: boolean }): LookupFacet[] {
  if (kind === 'food') return FOOD_FACETS.map((id) => ({ id, label: FOOD_GROUP_LABEL[id], image: `/illustrations/food-group/${id}.svg` }))
  if (kind === 'dish') {
    const facets: LookupFacet[] = DISH_FACETS.filter((c) => showAlcohol || c !== 'alcohol').map((id) => ({ id, label: DISH_CATEGORY_LABEL[id], image: categoryImage(id) }))
    return home ? facets : [{ id: FACET_MY, label: 'お気に入り' }, ...facets]
  }
  const stores: LookupFacet[] = PRODUCT_FACETS.map((id) => ({ id, label: STORE_LABEL[id] ?? id }))
  return home ? stores : [{ id: FACET_MY, label: '登録した商品' }, ...stores, { id: FACET_OTHER, label: 'そのほか' }]
}

export function lookupFacetLabel(kind: LookupKind, facet: string): string {
  return lookupFacets(kind, { showAlcohol: true }).find((f) => f.id === facet)?.label ?? facet
}

// ---- 候補 ----

// literal：短い言葉をカタカナ・漢字で入れたとき、名前にその字のまま入っているか
type Found = LookupHit & { rank: number; weak: boolean; literal: boolean }

// 候補のかたまり。カードは、一致したもの・その分け方のものだけ作る（食材は全部で2,538、市販品は2万近くあるので、さがす前に全部は作らない）
export type LookupGroup = {
  // 検索語に一致したものを、元の並びのまま返す
  find: (q: LookupQuery) => Found[]
  // その分け方のものを、元の並びのまま返す
  all: (facet: string) => LookupHit[]
}

// 種類ごとの候補を、先に並べるかたまりから順に持つ（食材なら、ふだんの呼び名のあるもの → 鹿肉などの名前でさがすもの → 料理に使うもの → そのほか）
export type LookupIndex = {
  groups: Record<LookupKind, LookupGroup[]>
  // さがす前に出す「定番の食品」
  staples: Card[]
}

// かっこ・中黒で区切った語でもさがせるようにする（「ごはん（白米）」を「ごはん」「白米」でも。語と完全一致・先頭一致になる）
const BRACKETS = /[（）()［］[\]＜＞<>・]/g
const withParts = (name: string): string[] => {
  const parts = name.replace(BRACKETS, ' ')
  return parts === name ? [name] : [name, parts]
}

function group<T>(
  items: T[],
  // visible：画面に出る名前。labels：画面に出るメーカー・店の名前（打ちまちがいを許してさがすときは、くらべない）。readings：読みがな・別名・成分表の名前
  fields: (x: T) => { visible: (string | undefined)[]; labels?: (string | undefined)[]; readings?: (string | undefined)[] },
  facet: (x: T) => string,
  card: (x: T) => Card,
  // 一致したものの中で、同じものを1つにまとめる（市販品）
  dedupe?: (items: T[]) => T[],
): LookupGroup {
  const text = (list: (string | undefined)[] = []) => list.filter((s): s is string => Boolean(s))
  const entries = items.map((x) => {
    const f = fields(x)
    const names = text(f.visible).flatMap(withParts)
    return { x, names, visible: [...names, ...text(f.labels).flatMap(withParts)], readings: text(f.readings), facet: facet(x) }
  })
  const kept = <E extends { x: T }>(list: E[]): E[] => {
    if (!dedupe) return list
    const keep = new Set(dedupe(list.map((e) => e.x)))
    return list.filter((e) => keep.has(e.x))
  }
  return {
    find: (q) =>
      kept(
        entries.flatMap((e) => {
          const m = matchLookup(q, q.typo ? e.names : e.visible, e.readings)
          return m ? [{ x: e.x, facet: e.facet, ...m, literal: hasLiteral(q, e.visible) }] : []
        }),
      ).map(({ x, ...rest }) => ({ card: card(x), ...rest })),
    all: (facet) => kept(entries.filter((e) => e.facet === facet)).map((e) => ({ card: card(e.x), facet: e.facet })),
  }
}

// 食材は、ランキングと同じ「1回に食べる量」で出す。
// 同じ名前の料理（「納豆（1パック）」＝納豆45g＋しょうゆ3g）と見分けられるように、その食材だけの値であることを書く
export function foodCard(f: Food): Card {
  const serving = servingFor(f)
  return {
    key: `food:${f.id}`,
    kind: 'food',
    name: f.displayName,
    sub: `食材のみ・${serving.label}（${serving.grams}g）`,
    kcal: f.per100g.energyKcal === null ? null : (f.per100g.energyKcal * serving.grams) / 100,
    image: foodImage(f),
    item: { kind: 'food', refId: f.id, portion: serving.grams },
  }
}

// 材料が少ない料理（3つまで）は、何がどれだけ入っているかを書く（「納豆45g＋しょうゆ（濃口）3g」）。
// 食材そのものと名前が同じでも、調味料などが足してある分だけ値がちがうことが分かるように。材料の多い料理は、料理の種類のまま
const FEW_INGREDIENTS = 3
const gramsText = (g: number) => `${Number.isInteger(g) ? g : g.toFixed(1)}g`

export function dishIngredientsText(d: Dish, catalog: Pick<Catalog, 'foods'>): string | null {
  if (d.ingredients.length === 0 || d.ingredients.length > FEW_INGREDIENTS) return null
  const parts = d.ingredients.map((i) => {
    const food = catalog.foods.get(i.foodId)
    return food ? `${food.displayName}${gramsText(i.grams)}` : null
  })
  return parts.every((p): p is string => p !== null) ? parts.join('＋') : null
}

export function lookupDishCard(d: Dish, catalog: Pick<Catalog, 'foods'>): Card {
  const card = dishCard(d)
  const ingredients = dishIngredientsText(d, catalog)
  return ingredients ? { ...card, sub: [ingredients, card.sub].filter(Boolean).join('・') } : card
}

// さがす前に出す「定番の食品」（成分表の食品番号）：ごはん・食パン・卵・納豆・牛乳・ヨーグルト・バナナ・鶏むね肉・鮭・木綿豆腐・ブロッコリー・さつまいも。
// どれも食品のページ（/foods/natto/ など）がある。番号と並びは routes.ts で決める
export { STAPLE_FOOD_IDS }

// 最近見た食品などの「種類と番号」から、カードを作る（なくなったもの・サプリは null）
export function lookupCard(item: Pick<LookupItem, 'kind' | 'refId'>, catalog: Catalog): Card | null {
  if (item.kind === 'food') {
    const f = catalog.foods.get(item.refId)
    return f ? foodCard(f) : null
  }
  if (item.kind === 'dish') {
    const d = catalog.dishes.get(item.refId)
    return d ? lookupDishCard(d, catalog) : null
  }
  if (item.kind === 'myDish') {
    const d = catalog.myDishes.get(item.refId)
    return d ? myDishCard(d, catalog) : null
  }
  const p = catalog.products.get(item.refId)
  return p && !isSupplement(p) ? productCard(p) : null
}

// 食材の候補のかたまり：ふだんの呼び名を付けたもの → 名前でさがす人のいるもの（鹿肉・馬肉 など。呼び名つき）→ 料理の材料に使っているもの → そのほか（成分表の細かい分け方）の順。
// 鹿肉・馬肉などを別のかたまりにするのは、成分表の名前に「肉」という語のあるもの（うま 肉 赤肉 生）が、「肉」でさがしたときに鶏むね肉・牛もも肉より先に出ないようにするため。
// 食材だけをさがすところ（食材をくらべる窓）でも使う
export function foodLookupGroups(catalog: Pick<Catalog, 'foods' | 'dishes'>): LookupGroup[] {
  const familiar = familiarFoodIds(catalog)
  const foods: Food[][] = [[], [], [], []]
  for (const f of catalog.foods.values()) foods[NAMED_FOOD_IDS.has(f.id) ? 0 : MORE_NAMED_FOOD_IDS.has(f.id) ? 1 : familiar.has(f.id) ? 2 : 3].push(f)
  return foods.map((items) =>
    group(
      items,
      (f) => ({ visible: [f.displayName], readings: [f.kana, f.name] }),
      (f) => f.group,
      foodCard,
    ),
  )
}

// さがす前に1回だけ作る（文字を打つたびに作り直さない）
export function lookupIndex({ catalog, showAlcohol }: { catalog: Catalog; showAlcohol: boolean }): LookupIndex {

  // 料理：お気に入り（アレンジして保存した料理）→ 朝・昼・晩の定番 → そのほか。郷土料理は数が多いので基本の料理の後に
  const drinkable = (category?: string) => showAlcohol || category !== 'alcohol'
  const myDishes = recentMyDishes([...catalog.myDishes.values()]).filter((d) => drinkable(d.baseDishId ? catalog.dishes.get(d.baseDishId)?.category : undefined))
  const dishes = [...catalog.dishes.values()]
    .filter((d) => drinkable(d.category))
    .sort((a, b) => mealFirstRank(`dish:${a.id}`) - mealFirstRank(`dish:${b.id}`) || Number(Boolean(a.source)) - Number(Boolean(b.source)))

  // 市販品：自分で登録したもの → コンビニ・メーカーの商品。同じ商品が古いJANでも入っていることがあるので1回だけ。
  // 箱売りや地域ちがいの同じ商品は1つにまとめる（料理を選ぶ画面と同じ。一致したものの中でまとめる）
  const products = [...new Set(catalog.products.values())].filter((p) => !isSupplement(p) && drinkable(p.category))
  const mine = (p: Product) => p.jan.startsWith(MY_PRODUCT_PREFIX)
  const productGroup = (items: Product[]) =>
    group(
      items,
      (p) => ({ visible: [p.name], labels: [p.brand] }),
      (p) => (mine(p) ? FACET_MY : (productStore(p) ?? FACET_OTHER)),
      productCard,
      representativeProducts,
    )

  return {
    groups: {
      food: foodLookupGroups(catalog),
      dish: [
        group(
          myDishes,
          (d) => ({ visible: [d.name] }),
          () => FACET_MY,
          (d) => myDishCard(d, catalog),
        ),
        group(
          dishes,
          (d) => ({ visible: [d.name], readings: [d.kana] }),
          (d) => d.category,
          (d) => lookupDishCard(d, catalog),
        ),
      ],
      product: [productGroup(products.filter(mine)), productGroup(products.filter((p) => !mine(p)))],
    },
    staples: STAPLE_FOOD_IDS.flatMap((id) => {
      const f = catalog.foods.get(id)
      return f ? [foodCard(f)] : []
    }),
  }
}

type Ranked = LookupSection & { best: number }

// 1つの種類の中でさがして並べる
function runKind(kind: LookupKind, groups: LookupGroup[], q: LookupQuery): Ranked {
  const found = groups.map((g) => g.find(q))
  // 短い言葉をカタカナ・漢字で入れたとき：先頭からの一致があれば、読みがなの途中にたまたま入っているだけのものは出さない
  const hasStrong = found.some((list) => list.some((h) => h.rank <= RANK_PREFIX))
  // 画面に出ない読みがな・別名の途中にだけ入っているもの（「しか」で脱脂加糖＝だっしかとう のヨーグルト）は、どのかたまりのものも最後にまとめる。
  // 短い言葉をカタカナ・漢字で入れたときは、名前にその字のまま入っているものを先にする（「馬」で、別名が馬鈴薯のじゃがいもより馬肉が先）。
  // 別名とぴったり同じもの（「牛肉」で、別名が牛肉の牛もも肉）は、名前に入っているものと同じに扱う。
  // 並べ替えは安定なので、同じ度合いなら元の並びのまま
  const late = (h: Found) => Number(h.rank >= RANK_HIDDEN_ONLY) * 2 + Number(!h.literal && h.rank > 0)
  const sorted = found
    .flatMap((list, g) => (hasStrong ? list.filter((h) => !h.weak) : list).map((h) => ({ h, g })))
    .sort((a, b) => late(a.h) - late(b.h) || a.g - b.g || a.h.rank - b.h.rank)
  const hits: LookupHit[] = sorted.map(({ h }) => ({ card: h.card, facet: h.facet }))
  const best = sorted.reduce((min, { h }) => Math.min(min, h.rank), Infinity)
  return { kind, hits, best }
}

function run(index: LookupIndex, q: LookupQuery): Ranked[] {
  return LOOKUP_KINDS.map((kind) => runKind(kind, index.groups[kind], q)).filter((s) => s.hits.length > 0)
}

// 食材だけを名前でさがす（食材をくらべる窓の「食材を足す」）。並びは「食品を調べる」の食材と同じ。
// 見つからないときは、後ろに付いた「の栄養」「カロリー」を外してさがす
export function searchFoods(groups: LookupGroup[], query: string): Card[] {
  const q = parseLookupQuery(query)
  if (!q) return []
  let hits = runKind('food', groups, q).hits
  if (hits.length === 0) {
    const plain = withoutNoiseSuffix(query)
    const again = plain && parseLookupQuery(plain)
    if (again) hits = runKind('food', groups, again).hits
  }
  return hits.map((h) => h.card)
}

// 2つ以上の食材の名前を入れたとき（「鹿肉 牛肉」）に、並べてくらべる食材を、1語につき1つ選ぶ（食品番号）。
// 1つめは、その言葉でいちばん上に出る食材。2つめからは、その言葉で見つかる食材のうち、1つめに近いもの
// （鹿肉の赤身なら、牛ひき肉ではなく牛ももの赤身）。近いものの中になければ、いちばん上に出る食材。2つ選べなければ空
export function comparePicks(groups: LookupGroup[], words: string[], catalog: Pick<Catalog, 'foods'>): string[] {
  const lists = words.map((w) => searchFoods(groups, w).map((c) => c.item.refId))
  const first = lists[0]?.[0]
  const base = first === undefined ? undefined : catalog.foods.get(first)
  if (first === undefined || !base) return []
  const near = nearFoods(base, catalog.foods.values())
  const nearIds = [...near.others, ...near.same].map((f) => f.id)
  const picks = [first]
  for (const ids of lists.slice(1)) {
    const pool = new Set(ids.filter((id) => !picks.includes(id)))
    const pick = nearIds.find((id) => pool.has(id)) ?? [...pool][0]
    if (pick !== undefined) picks.push(pick)
  }
  return picks.length > 1 ? picks.slice(0, COMPARE_MAX) : []
}

const NO_RESULT: LookupResult = { sections: [], split: null }

// これより少なければ「見つかったものが少ない」
const FEW_HITS = 3

const hitCount = (found: Ranked[]) => found.reduce((sum, s) => sum + s.hits.length, 0)

// 2つのさがし方の結果をまとめる（種類ごとに、first のあとに second。同じものは1回だけ）
function merge(first: Ranked[], second: Ranked[]): Ranked[] {
  return LOOKUP_KINDS.flatMap((kind) => {
    const a = first.find((s) => s.kind === kind)
    const b = second.find((s) => s.kind === kind)
    if (!a && !b) return []
    const seen = new Set<string>()
    const hits = [...(a?.hits ?? []), ...(b?.hits ?? [])].filter((h) => !seen.has(h.card.key) && Boolean(seen.add(h.card.key)))
    return [{ kind, hits, best: Math.min(a?.best ?? Infinity, b?.best ?? Infinity) }]
  })
}

// 言葉をいくつかのくらべ方で順にためし、はじめに見つかった結果（なければ空）
function firstFound(index: LookupIndex, queries: (string | null | undefined)[], modes: LookupMode[]): Ranked[] {
  for (const mode of modes) {
    for (const query of queries) {
      const q = query && parseLookupQuery(query, mode)
      if (!q) continue
      const found = run(index, q)
      if (found.length > 0) return found
    }
  }
  return []
}

// 1つの言葉で何も見つからないときに、言葉を2つに分けてさがす。どちらも2字以上（か漢字1字）の分け方の中で、いちばん多く見つかるもの
// （「おにぎり鮭」は「おにぎ」「り鮭」より「おにぎり」「鮭」）。かな1字を残す分け方（「ぬ」「るぽ」）はしない：
// かな1字はどの名前にもたいてい入っているので、関係のないもの（「ぬるぽ」でナチュラルポークヌードル）を出してしまう
function bestSplit(index: LookupIndex, query: string): { found: Ranked[]; split: [string, string] } | null {
  const pass = splitCandidates(query).filter(([a, b]) => wordLike(a) && wordLike(b))
  let best: { found: Ranked[]; split: [string, string] } | null = null
  for (const [a, b] of pass) {
    const found = run(index, andQuery(a, b))
    if (found.length > 0 && (!best || hitCount(found) > hitCount(best.found))) best = { found, split: [a, b] }
  }
  return best
}

// 名前でさがす。一致したものがある種類だけを返す。
// 種類の中の並びは、かたまりの順 → 一致の度合い（語と完全一致 → 語の先頭 → 名前の途中 → ひらがなにそろえた名前の途中）→ 元の並び。
// 画面に出ない読みがな・別名の途中にだけ入っているものは、そのあとにまとめる。
// 料理を選ぶ画面の検索（search.ts の rankAcross）は、短い言葉で先頭が一致するものがあれば途中の一致を出さないが、
// ここでは出す（「肉」で鶏むね肉、「いも」でじゃがいも、「パン」で食パンが見つかるように）。
// そのかわり、ふだんの呼び名のある食材を、成分表の細かい分け方の食材（「いのしし 肉 脂身つき 生」など）より先に並べる。
// ローマ字で入れたとき（natto・gyudon）は、ひらがなにした言葉でもさがして先に出す。
// 何も見つからないときは、次の順にためす（あいまい検索。2026-12）：
// 1. 後ろに付いた「の栄養」「カロリー」を外す（「鹿肉の栄養」→「鹿肉」）
// 2. 言葉の途中の「の」を外す（「とりのむね肉」→「とりむね肉」）
// 3. ゆるい読み：小さい字・のばす音・記号のちがいを気にしない（「ほーれんそー」「しようゆ」「ぎゅーにゅー」）
// 4. 打ちまちがいを1〜2字まで許して、語ぜんたいとくらべる（「ぶろっくりー」「あぼがど」）
// 5. 言葉を2つに分けて、両方に一致するもの（「さば缶」→「さば」と「缶」）
// 6. 打ちまちがいを許して、語の途中もくらべる
// 7. 2つ以上の言葉のすべてに一致するものがなければ、店の名前（セブン など）は外してさがし、それでもなければ、どれかに一致するもの
export function searchLookup(index: LookupIndex, query: string): LookupResult {
  const q = parseLookupQuery(query)
  if (!q) return NO_RESULT
  let found = run(index, q)
  // ローマ字（natto）は、ひらがなにして、ゆるい読みでさがす（ローマ字では、のばす音を書かないことが多い：tofu・ramen）
  const kana = isEnglishWord(query) ? null : romajiToKana(query)
  if (kana) found = merge(firstFound(index, [kana], ['loose']), found)
  // 一部の種類にしか見つからないとき：
  // のばし棒・小さい字で書いたもの（「ぎょーざ」は市販品の「ギョーザ」だけ）や、見つかったものが少ないとき（「ラメン」）は、ゆるい読みで見つかるほかの種類を足す。
  // 見つかったものが少なければ、言葉を2つに分けて見つかる食材・料理を足す（「おにぎり鮭」は市販品の「おにぎりサケ」だけなので、料理の「鮭おにぎり」）
  const missing = (more: Ranked[] | undefined) => more?.filter((s) => !found.some((f) => f.kind === s.kind)) ?? []
  // 少ないかどうかは、食材と料理の数で見る。市販品は毎月の取り直しで数が変わり、「ラメン」で市販品が1つふえただけで料理のラーメンが出なくなったため（2027-01）。
  // 店の名前だけのとき（「まっく」）は、その店の商品も数える（ゆるい読みで まくわうり を足さない）
  const counted = storeOf(query.trim()) ? found : found.filter((s) => s.kind !== 'product')
  if (found.length > 0 && found.length < LOOKUP_KINDS.length && (hasLooseSpelling(query) || hitCount(counted) <= FEW_HITS)) found = merge(found, missing(run(index, parseLookupQuery(query, 'loose')!)))
  if (found.length > 0 && hitCount(found) <= FEW_HITS) found = merge(found, missing(bestSplit(index, query)?.found.filter((s) => s.kind !== 'product')))
  const plain = withoutNoiseSuffix(query)
  const noNo = withoutNo(plain ?? query)
  if (found.length === 0) found = firstFound(index, [plain, noNo], ['exact'])
  if (found.length === 0) found = firstFound(index, [query, plain, noNo], ['loose'])
  let split: LookupResult['split'] = null
  let near = false
  // 打ちまちがい（語ぜんたいがほぼ同じもの）→ 2つに分ける → 打ちまちがい（語の途中）
  for (const step of ['near', 'split', 'typo'] as const) {
    if (found.length > 0) break
    if (step === 'near' || step === 'typo') {
      found = firstFound(index, [kana, plain ?? query], [step])
      near = found.length > 0
      // 語ぜんたいで見つからなかった種類は、語の途中もくらべて足す（「ちょこれーど」で、食材のミルクチョコレート）
      if (step === 'near' && near && found.length < LOOKUP_KINDS.length) found = merge(found, missing(firstFound(index, [kana, plain ?? query], ['typo'])))
    } else {
      const best = bestSplit(index, plain ?? query)
      if (best) ({ found, split } = best)
    }
  }
  let either: string[] | undefined
  let missingStore: LookupResult['missingStore']
  if (found.length === 0) {
    const words = eachWord(query)
    // 店の名前といっしょに入れたとき（「セブン サラダチキン」）：その店の商品になければ、店の名前を外してさがす
    // （そのまま「どれか」に一致するものを出すと、その店の商品が全部ならぶ）
    const store = words.map(storeOf).find((s): s is string => s !== null)
    const others = words.filter((w) => storeOf(w) === null)
    if (store && others.length > 0) {
      found = firstFound(index, [others.join(' ')], ['exact', 'loose'])
      if (found.length > 0) missingStore = { store, words: others }
    }
    // 2つ以上の言葉のすべてに一致するものがなければ、どれかに一致するものを、入れた言葉の順に出す（「鹿肉 牛肉」→ 鹿肉、牛肉）
    const eitherWords = store ? others : words
    if (found.length === 0 && eitherWords.length > 1) {
      const parts = eitherWords.map((w) => ({ w, sections: run(index, parseLookupQuery(w)!) }))
      // どの言葉も、それだけなら見つかるときだけ（「カレー ほげ」のように、見つからない言葉がまじっているときは出さない）
      if (parts.every((p) => p.sections.length > 0)) {
        either = parts.map((p) => p.w)
        found = parts.map((p) => p.sections).reduce(merge)
      }
    }
  }
  // 店の名前だけを入れたとき（「モス」「ミスド」）は、その店の商品を出す。食材・料理は、名前の先頭から一致するものだけ残す
  // （「モス」で、料理の「ハモすき」を商品より先に出さない）
  if (storeOf(query.trim()) && found.some((s) => s.kind === 'product')) found = found.filter((s) => s.kind === 'product' || s.best <= RANK_PREFIX)
  // 並びは 食材 → 料理 → 市販品。食材には途中の一致しかなく、料理には語の先頭からの一致があるときだけ、料理を先にする
  const food = found.find((s) => s.kind === 'food')
  const dish = found.find((s) => s.kind === 'dish')
  const dishFirst = Boolean(food && dish && dish.best <= RANK_PREFIX && food.best > RANK_PREFIX)
  const order: Record<LookupKind, number> = dishFirst ? { dish: 0, food: 1, product: 2 } : { food: 0, dish: 1, product: 2 }
  return {
    sections: found.sort((a, b) => order[a.kind] - order[b.kind]).map(({ kind, hits }) => ({ kind, hits })),
    split,
    ...(either ? { either } : {}),
    ...(near ? { near } : {}),
    ...(missingStore ? { missingStore } : {}),
  }
}

// 種類からさがす：その分け方のものを全部（食材の「野菜」、料理の「汁物」、市販品の「セブン-イレブン」など）
export function browseLookup(index: LookupIndex, kind: LookupKind, facet: string): LookupHit[] {
  return index.groups[kind].flatMap((g) => g.all(facet))
}

// ---- 画面の状態と並べかえ ----

export type LookupSort = 'default' | 'kcalAsc' | 'proteinDesc'
export const LOOKUP_SORT_LABEL: Record<LookupSort, string> = { default: 'おすすめ順', kcalAsc: 'カロリーが低い順', proteinDesc: 'たんぱく質が多い順' }

// さがしている言葉と、しぼりこみ（種類・その中の分け方）・並べかえ。ほかの画面へ行ってもどっても続きから見られるよう、App が持つ
export type LookupState = { query: string; kind: LookupKind | 'all'; facet: string | null; sort: LookupSort }
export const INITIAL_LOOKUP: LookupState = { query: '', kind: 'all', facet: null, sort: 'default' }

// 並べかえ。値のないもの（カロリーや、たんぱく質の表示がない商品）は後ろへ。同じ値なら元の並びのまま
export function sortHits(hits: LookupHit[], sort: LookupSort, protein: (card: Card) => number | null): LookupHit[] {
  if (sort === 'default') return hits
  const value = sort === 'kcalAsc' ? (h: LookupHit) => h.card.kcal : (h: LookupHit) => protein(h.card)
  const sign = sort === 'kcalAsc' ? 1 : -1
  return hits
    .map((hit) => ({ hit, v: value(hit) }))
    .sort((a, b) => (a.v === null ? (b.v === null ? 0 : 1) : b.v === null ? -1 : sign * (a.v - b.v)))
    .map((x) => x.hit)
}
