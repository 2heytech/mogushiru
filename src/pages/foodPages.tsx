import { foodImage } from '../components/illustration'
import { DEFAULT_PROFILE_LABEL, nutrientInfo } from '../components/labels'
import { detailGroups, type DetailGroup, type DetailRow } from '../domain/foodDetail'
import { itemTotals, pfcRatio, type Catalog } from '../domain/nutrition'
import { FOOD_GROUP_LABEL, RANKING_NUTRIENTS } from '../domain/ranking'
import { SERVING_NOTE, servingFor, servingText, type Serving } from '../domain/serving'
import { computeTargets, DEFAULT_PROFILE } from '../domain/targets'
import type { Food, NutrientKey } from '../domain/types'
import { FOOD_PAGE_IDS, foodAddPath, foodAppPath, foodPagePath, FOODS_INDEX_NAME, FOODS_PAGES_PATH, nutrientPagePath, NUTRIENTS_INDEX_PATH, SITE_NAME, VIEW_PATH } from '../routes'
import type { DishPageData } from './dishPages'
import { FOOD_COPY, type FoodCopy } from './foodCopy'
import { NUTRIENT_COPY } from './nutrientCopy'
import type { OgCard } from './ogCard'
import { barWidth, BUTTON, BUTTON_SUB, CARD, LINK, StaticLayout } from './StaticLayout'

// 食品のページ（/foods/<slug>/）と、その一覧（/foods/）。よく使う食品（routes.ts の FOOD_PAGE_IDS。約300品）について、その食品だけの値を、1食分と100gで出す。
// 「納豆 カロリー」「鶏むね肉 100g たんぱく質」のようにさがす人に、はじめの1文で答える。
// 値は、アプリの「食品を調べる」でその食品をひらいたときと同じ計算（domain/foodDetail.ts）。アプリでは量を変えたり、1日の食事に入れたりできる。
// 食品ごとに決めること（カロリーと並べる成分・値の説明・近い食品）は foodCopy.ts

// 載せる成分の数（26）
const NUTRIENT_COUNT = RANKING_NUTRIENTS.length
const DEFAULT_TARGETS = computeTargets(DEFAULT_PROFILE)
// 「1食分で多くとれる栄養素」：1食分で、1日の目安の15%以上のものを3つまで
const RICH_KEYS: NutrientKey[] = ['protein', 'fiber', 'calcium', 'iron', 'potassium', 'magnesium', 'zinc', 'vitaminA', 'vitaminD', 'vitaminE', 'vitaminB1', 'vitaminB2', 'niacin', 'vitaminB6', 'folate', 'vitaminC']
const RICH_MAX = 3
const RICH_MIN_PERCENT = 15
// 「この食品を使う料理」に出す数
const DISH_MAX = 8
// 「同じ種類の食品」に出す数
const NEAR_MAX = 12

// 一覧と「同じ種類の食品」で使う食品の種類（成分表の食品群）。みりんは成分表ではアルコール飲料（16）だが、調味料（17）に入れる
const GROUP_OVERRIDE: Record<string, string> = { '16025': '17' }
export const foodPageGroup = (food: Pick<Food, 'id' | 'group'>): string => GROUP_OVERRIDE[food.id] ?? food.group
// 見出しの上の小さな字。菓子・飲み物・調味料は「食材」と言わない
const kindLabel = (food: Food): string => {
  const group = foodPageGroup(food)
  return ['15', '16', '17'].includes(group) ? FOOD_GROUP_LABEL[group] : `食材・${FOOD_GROUP_LABEL[group]}`
}

// ふだんの単位（1パック・1個・茶わん1杯・大さじ1 など）でない量の呼び名。こういう食品は、100gを先に答える（「キャベツ100gのカロリー」）
const GENERIC_SERVING = /^(1食分|小鉢1杯|小皿1杯|料理に使う量|薬味の量|つけつゆ|和菓子)/
// 量の呼び名が食品に合わず、100gを先に答えたほうが分かりやすい食品（しじみ・なめこの「みそ汁1杯分」）
const LEAD_100_IDS = new Set(['10297', '08021'])
// 量の呼び名の中の「（ゆで）」「（乾）」。食品の名前にもう書いてあるときは、くり返さない（「うどん（ゆで）1玉（200g）」）
const STATE_IN_LABEL = /（(ゆで|乾|むき身)）/

// カロリーと並べる成分の呼び名。さがすときの言葉に合わせて、食塩は「塩分」、鉄は「鉄分」、n-3系脂肪酸は「オメガ3脂肪酸」と書く（表の行は成分表の呼び名のまま）
const FOCUS_LABEL: Partial<Record<NutrientKey, string>> = { salt: '塩分', iron: '鉄分', n3Fat: 'オメガ3脂肪酸' }
const focusLabel = (key: NutrientKey, label: string): string => FOCUS_LABEL[key] ?? label

export type FoodAmount = { grams: number; text: string; kcal: number }

export type FoodPageData = {
  food: Food
  path: string
  copy: FoodCopy
  serving: Serving
  // タイトル・見出し・はじめの文で先に答える量。ふだんの単位（1パック・1個・茶わん1杯）のある食品は1食分、ない食品（「1食分」としか言えない肉・魚など）は100g
  lead: FoodAmount
  // もう一方の量（lead が1食分なら100g、100gなら1食分）
  other: FoodAmount
  focus: { key: NutrientKey; label: string; unit: string }
  // 1食分の成分（26成分）と、1日の目安・上限に対する割合。アプリの「食品を調べる」と同じ計算
  groups: DetailGroup[]
  // 100gの成分
  per100: Map<NutrientKey, DetailRow>
  // 1食分のエネルギーの内訳（PFCバランス。％）
  pfc: { p: number; f: number; c: number } | null
  rich: { key: NutrientKey; name: string; path: string; amount: string; percent: number }[]
  // 状態や種類のちがう近い食品（100gあたり）。先頭は、この食品
  related: { id: string; name: string; kcal: string; focus: string; self: boolean }[]
  // この食品を材料に使う料理（料理のページがあるもの。その食品の量の多い順）
  dishes: { id: string; name: string; path: string; grams: number; kcal: number }[]
  // 成分表での名前（「だいず ［納豆類］ 糸引き納豆」）
  official: string
}

// 成分の量（けた数はアプリと同じ）。値のない成分（成分表で未測定）は「—」
const amountOf = (key: NutrientKey, value: number | null): string => {
  if (value === null) return '—'
  const { digits } = nutrientInfo(key)
  return value.toLocaleString('ja-JP', { minimumFractionDigits: digits, maximumFractionDigits: digits })
}
const percentText = (p: number) => (p >= 10 ? Math.round(p).toLocaleString('ja-JP') : String(Number(p.toFixed(1))))
// 表では「食塩」を、成分表示と同じ「食塩相当量」と書く
const rowLabel = (r: DetailRow) => (r.key === 'salt' ? '食塩相当量' : r.label)
const gramsText = (g: number) => `${g}g`
// かっこの中に書くときの量：「1パック45g」（かっこを重ねない）
const sizeText = (s: Serving) => (s.label === gramsText(s.grams) ? s.label : `${s.label}${s.grams}g`)

function groupsFor(food: Food, grams: number, catalog: Pick<Catalog, 'foods'>): DetailGroup[] {
  const totals = itemTotals({ uid: '', kind: 'food', refId: food.id, portion: grams }, { foods: catalog.foods, dishes: new Map(), products: new Map(), myDishes: new Map() })
  // 食材にアルコールの行は出さない（料理のページと同じ26成分にそろえる）
  return detailGroups(totals, DEFAULT_TARGETS, 'blank').map((g) => ({ ...g, rows: g.rows.filter((r) => r.key !== 'alcohol') }))
}

const rowsByKey = (groups: DetailGroup[]) => new Map(groups.flatMap((g) => g.rows).map((r) => [r.key, r] as const))

export function foodPageData(foodId: string, catalog: Pick<Catalog, 'foods'>, dishPages: DishPageData[] = []): FoodPageData | null {
  const food = catalog.foods.get(foodId)
  const copy = FOOD_COPY[foodId]
  const path = foodPagePath(foodId)
  const info = copy && RANKING_NUTRIENTS.find((n) => n.key === copy.focus)
  if (!food || !copy || !path || !info) return null
  const serving = servingFor(food)
  const groups = groupsFor(food, serving.grams, catalog)
  const servingRows = rowsByKey(groups)
  const per100 = rowsByKey(groupsFor(food, 100, catalog))
  const kcalOf = (rows: Map<NutrientKey, DetailRow>) => Math.round(rows.get('energyKcal')?.amount ?? 0)
  const state = STATE_IN_LABEL.exec(serving.label)?.[0]
  const servingName = state && food.displayName.includes(state) ? servingText(serving).replace(state, '') : servingText(serving)
  const servingAmount: FoodAmount = { grams: serving.grams, text: servingName, kcal: kcalOf(servingRows) }
  const hundred: FoodAmount = { grams: 100, text: '100g', kcal: kcalOf(per100) }
  // ふだんの単位のない食品（「1食分」「小鉢1杯」など）は、100gを先に答える。ふだんの単位があって、それがちょうど100gの食品（バナナ1本）は、1食分だけ
  const leadWith100 = GENERIC_SERVING.test(serving.label) || LEAD_100_IDS.has(food.id)
  const ratio = pfcRatio(Object.fromEntries([...servingRows].map(([k, r]) => [k, r.amount ?? 0])) as Record<NutrientKey, number>)
  const per100g = (f: Food, key: NutrientKey) => amountOf(key, f.per100g[key])
  return {
    food,
    path,
    copy,
    serving,
    lead: leadWith100 ? hundred : servingAmount,
    other: leadWith100 ? servingAmount : hundred,
    focus: { key: copy.focus, label: focusLabel(copy.focus, info.label), unit: info.unit },
    groups,
    per100,
    pfc: ratio && { p: Math.round(ratio.p), f: Math.round(ratio.f), c: Math.round(ratio.c) },
    rich: RICH_KEYS.flatMap((key) => {
      const row = servingRows.get(key)
      const name = NUTRIENT_COPY[key]?.name
      const to = nutrientPagePath(key)
      if (!row || row.amount === null || row.percent === null || row.kind !== 'target' || !name || !to) return []
      const percent = Math.round(row.percent)
      return percent >= RICH_MIN_PERCENT ? [{ key, name, path: to, amount: `${amountOf(key, row.amount)} ${row.unit}`, percent }] : []
    })
      .sort((a, b) => b.percent - a.percent)
      .slice(0, RICH_MAX),
    related:
      copy.related.length === 0
        ? []
        : [{ id: food.id, label: undefined }, ...copy.related].flatMap(({ id, label }) => {
            const f = catalog.foods.get(id)
            return f ? [{ id, name: label ?? f.displayName, kcal: per100g(f, 'energyKcal'), focus: per100g(f, copy.focus), self: id === food.id }] : []
          }),
    dishes: dishPages
      .flatMap((d) => {
        const grams = d.dish.ingredients.filter((i) => i.foodId === foodId).reduce((sum, i) => sum + i.grams, 0)
        return grams > 0 ? [{ id: d.dish.id, name: d.dish.name, path: d.path, grams, kcal: d.kcal }] : []
      })
      .sort((a, b) => b.grams - a.grams || a.id.localeCompare(b.id))
      .slice(0, DISH_MAX),
    official: food.name.replace(/[　 ]+/g, ' ').trim(),
  }
}

// 並び順は、食品の一覧に出す順（routes.ts の FOOD_PAGE_IDS の順）
export const foodPagesFor = (catalog: Pick<Catalog, 'foods'>, dishPages: DishPageData[] = []): FoodPageData[] =>
  FOOD_PAGE_IDS.flatMap((id) => foodPageData(id, catalog, dishPages) ?? [])

const focusAmount = (d: FoodPageData, a: FoodAmount) => {
  const row = a.grams === 100 ? d.per100.get(d.focus.key) : rowsByKey(d.groups).get(d.focus.key)
  // 数字で終わる呼び名（ビタミンB6）は、量の数字とつながって読めないので、間をあける
  const gap = /\d$/.test(d.focus.label) ? ' ' : ''
  return `${d.focus.label}${gap}${amountOf(d.focus.key, row?.amount ?? null)}${d.focus.unit}`
}

// 見出し：「納豆1パック（45g）のカロリーとたんぱく質」「鶏むね肉（皮なし）100gのカロリーとたんぱく質」
// 量の呼び名に食品の名前が入っているとき（もちの「切りもち1個ほど」）は、名前をくり返さない
export const foodPageHeading = (d: FoodPageData) => `${d.lead.text.includes(d.food.displayName) ? '' : d.food.displayName}${d.lead.text}のカロリーと${d.focus.label}`
// タイトルは、見出し＋サイトの名前。長くなる食品（40字をこえる）は、サイトの名前をはぶく（検索結果で、うしろが切れないように）
export const FOOD_TITLE_MAX = 40
export const foodPageTitle = (d: FoodPageData) => {
  const full = `${foodPageHeading(d)}｜${SITE_NAME}`
  return full.length <= FOOD_TITLE_MAX ? full : foodPageHeading(d)
}

// はじめの文：「納豆のみなら、1パック（45g）で83kcal、たんぱく質7.4gです。」
// 菓子・飲み物・調味料は、何かをかけたり足したりして食べるものではないので「〜は、」と書く（「ビールは、缶1本（350g）で…」）
export const foodLeadText = (d: FoodPageData) => {
  const subject = ['15', '16', '17'].includes(foodPageGroup(d.food)) ? `${d.food.displayName}は、` : `${d.food.displayName}のみなら、`
  return `${subject}${d.lead.text}で${d.lead.kcal}kcal、${focusAmount(d, d.lead)}です。`
}
const foodOtherText = (d: FoodPageData) => (d.other.grams === d.lead.grams ? '' : `${d.other.grams === 100 ? '100gあたり' : d.other.text}では${d.other.kcal}kcal、${focusAmount(d, d.other)}です。`)

export function foodPageDescription(d: FoodPageData): string {
  return `${foodLeadText(d)}${foodOtherText(d)}ビタミン・ミネラルなど${NUTRIENT_COUNT}成分の量と、1日の目安に対する割合をまとめました。食べた量での計算や、1日の食事に入れて栄養バランスを見ることもできます。`
}

// 共有の画像の見出しは24字まで（scripts/lib/ogImage.tsx の字の大きさで、2行に入る長さ）。名前の長い食品は、成分の名前をはぶく
const OG_TITLE_MAX = 24
const foodOgTitle = (d: FoodPageData) => {
  const name = d.food.displayName
  return [`${name}のカロリーと${d.focus.label}`, `${name}のカロリー・栄養`, `${name}のカロリー`].find((t) => t.length <= OG_TITLE_MAX) ?? name
}

// 共有の画像。数字は、タイトルで先に答える量（1食分か100g）のもの
export function foodOgCard(d: FoodPageData): { card: OgCard; alt: string } {
  const rows = d.lead.grams === 100 ? d.per100 : rowsByKey(d.groups)
  const g = (key: NutrientKey) => amountOf(key, rows.get(key)?.amount ?? null)
  return {
    card: {
      title: foodOgTitle(d),
      badge: `${d.lead.text} ${d.lead.kcal} kcal`,
      sub: `たんぱく質 ${g('protein')} g・脂質 ${g('fat')} g・炭水化物 ${g('carb')} g`,
      chips: [`${NUTRIENT_COUNT}成分`, d.serving.grams === 100 ? '1日の目安に対する割合' : '1食分と100g'],
      hero: foodImage(d.food),
    },
    alt: `${d.food.displayName}のカロリーと${d.focus.label}。${d.lead.text}で${d.lead.kcal}kcal、たんぱく質${g('protein')}g、脂質${g('fat')}g、炭水化物${g('carb')}g`,
  }
}

// パンくず：モグシル › 食品のカロリー・栄養（一覧）› 食品の名前
export const foodPageCrumbs = (name: string) => [{ name: SITE_NAME, path: '/' }, { name: FOODS_INDEX_NAME, path: FOODS_PAGES_PATH }, { name }]

// 一覧のページの中の、種類ごとの場所（/foods/#group-06）
const groupAnchor = (group: string) => `group-${group}`

// 同じ種類の食品（一覧の並びで、この食品のあとに続くものから。最後まで行ったら、先頭にもどる）
export function nearFoodPages(d: FoodPageData, all: FoodPageData[], max = NEAR_MAX): FoodPageData[] {
  const group = all.filter((o) => foodPageGroup(o.food) === foodPageGroup(d.food))
  const at = group.indexOf(d)
  return [...group.slice(at + 1), ...group.slice(0, Math.max(at, 0))].filter((o) => o !== d).slice(0, max)
}

// アプリへのボタン
const CALC_LABEL = '食べた量で計算する'
const ADD_LABEL = 'この食品を1日の食事に入れる'

const JUMP = 'inline-flex min-h-9 items-center rounded-full bg-cream px-3 text-xs font-bold text-coral-ink'

// 1食分と100gの成分の表（26成分）。右の列は、1食分で、1日の目安（とりたい成分）か上限（とりすぎに気をつけたい成分）に対する割合
function NutrientTable({ d }: { d: FoodPageData }) {
  const rows = d.groups.flatMap((g) => g.rows)
  const names = (list: DetailRow[]) => list.map(rowLabel).join('・')
  const upper = rows.filter((r) => r.kind === 'max')
  const noRef = rows.filter((r) => r.kind === null)
  const blank = rows.some((r) => r.amount === null)
  const serving = servingText(d.serving)
  const same = d.serving.grams === 100
  return (
    <>
      <table className="w-full table-fixed text-sm">
        <caption className="sr-only">
          {d.food.displayName}の栄養成分（{NUTRIENT_COUNT}成分）。{same ? serving : `${serving}と100g`}の量と、1日の目安に対する割合
        </caption>
        <thead>
          <tr className="align-bottom text-xs text-ink-soft">
            <th scope="col" className="py-1.5 text-left font-normal sm:w-44">
              成分
            </th>
            <th scope="col" className="w-[4.25rem] py-1.5 text-right leading-tight font-normal sm:w-28">
              {d.serving.label}
              {d.serving.label !== gramsText(d.serving.grams) && <span className="block">（{gramsText(d.serving.grams)}）</span>}
            </th>
            {!same && (
              <th scope="col" className="w-[3.75rem] py-1.5 text-right font-normal sm:w-24">
                100g
              </th>
            )}
            <th scope="col" className="w-[5.25rem] py-1.5 text-right leading-tight font-normal sm:w-auto">
              1日の目安に<span className="inline-block">対する割合</span>
            </th>
          </tr>
        </thead>
        {d.groups.map((g) => (
          <tbody key={g.label}>
            <tr>
              <th scope="rowgroup" colSpan={same ? 3 : 4} className="pt-3 pb-1 text-left text-xs font-bold text-coral-ink">
                {g.label}
              </th>
            </tr>
            {g.rows.map((r) => {
              const over = r.kind === 'max' && r.percent !== null && r.percent >= 100
              return (
                <tr key={r.key} className="border-t border-ink/5">
                  <th scope="row" className="py-1.5 pr-1 text-left leading-snug font-normal">
                    {rowLabel(r)}
                    <span className="text-xs text-ink-soft"> {r.unit}</span>
                  </th>
                  <td className="py-1.5 text-right whitespace-nowrap tabular-nums">
                    <strong>{amountOf(r.key, r.amount)}</strong>
                  </td>
                  {!same && <td className="py-1.5 text-right whitespace-nowrap tabular-nums">{amountOf(r.key, d.per100.get(r.key)?.amount ?? null)}</td>}
                  <td className="py-1.5 pl-2 sm:pl-4">
                    {r.percent === null ? (
                      <span className="block text-right text-xs text-ink-soft">—</span>
                    ) : (
                      <span className="flex items-center justify-end gap-2">
                        <span className="hidden h-1.5 flex-1 overflow-hidden rounded-full bg-ink/10 sm:block" aria-hidden>
                          {r.percent >= 2.5 && <span className={`block h-full rounded-full ${over ? 'bg-alert' : r.kind === 'max' ? 'bg-caution' : 'bg-ok'} ${barWidth(r.percent / 100)}`} />}
                        </span>
                        <span className="shrink-0 text-right text-xs whitespace-nowrap text-ink-soft tabular-nums sm:w-[5.25rem]">
                          {r.kind === 'max' ? '上限' : '目安'}の{percentText(r.percent)}%
                        </span>
                      </span>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        ))}
      </table>
      <p className="mt-3 text-xs leading-relaxed text-ink-soft">
        割合は、{serving}を食べたときの、{DEFAULT_PROFILE_LABEL}（ふだんの活動量がふつうの人）の1日の目安に対するものです。目安は厚生労働省「日本人の食事摂取基準（2025年版）」の推奨量・目安量・目標量です。
        {upper.length > 0 && `${names(upper)}は、この量までにしたい上限に対する割合です。`}
        {noRef.length > 0 && `${names(noRef)}は、1日の量の目安がないので「—」としています。`}
        {blank && '量の「—」は、成分表に値のない成分です（0 ではありません）。'}
      </p>
    </>
  )
}

// others：同じ種類の食品（nearFoodPages）。total：食品のページの数（一覧へのリンクに書く）
export function FoodPage({ data: d, others, total }: { data: FoodPageData; others: FoodPageData[]; total: number }) {
  const { food } = d
  const rows = rowsByKey(d.groups)
  const tiles: { key: NutrientKey; label: string }[] = [
    { key: 'energyKcal', label: 'エネルギー' },
    { key: 'protein', label: 'たんぱく質' },
    { key: 'fat', label: '脂質' },
    { key: 'carb', label: '炭水化物' },
    { key: 'fiber', label: '食物繊維' },
    { key: 'salt', label: '食塩相当量' },
  ]
  const same = d.serving.grams === 100
  const serving = servingText(d.serving)
  return (
    <StaticLayout section="foods" cta={{ href: foodAddPath(food.id), label: ADD_LABEL }} crumbs={foodPageCrumbs(food.displayName)}>
      <article className="space-y-4">
        <header className={`${CARD} flex flex-col gap-4 sm:flex-row sm:items-center`}>
          <img src={foodImage(food)} alt="" width={144} height={144} className="h-28 w-28 shrink-0 self-center sm:h-36 sm:w-36" />
          <div className="min-w-0 space-y-2">
            <p className="text-xs font-bold text-coral-ink">{kindLabel(food)}</p>
            <h1 className="text-2xl leading-snug font-bold">
              {!d.lead.text.includes(food.displayName) && food.displayName}
              <span className="inline-block">{d.lead.text}の</span>
              <span className="inline-block">カロリーと{d.focus.label}</span>
            </h1>
            <p className="text-sm leading-relaxed">
              <strong>{foodLeadText(d)}</strong>
              {foodOtherText(d)}ビタミン・ミネラルなど{NUTRIENT_COUNT}成分の量と、1日の目安に対する割合をまとめました。
            </p>
            <p className="flex flex-wrap gap-2">
              <a href={foodAppPath(food.id)} className={BUTTON}>
                {CALC_LABEL}
              </a>
              <a href={foodAddPath(food.id)} className={BUTTON_SUB}>
                {ADD_LABEL}
              </a>
            </p>
            <p className="flex flex-wrap gap-2">
              <a href="#nutrition" className={JUMP}>
                {same ? `${serving}の栄養` : '1食分と100gの栄養'}
              </a>
              <a href="#about-values" className={JUMP}>
                この値について
              </a>
              {d.dishes.length > 0 && (
                <a href="#dishes" className={JUMP}>
                  使う料理
                </a>
              )}
            </p>
          </div>
        </header>

        <section className={CARD} aria-labelledby="nutrition">
          <h2 id="nutrition" className="mb-2 scroll-mt-4 text-lg font-bold">
            {food.displayName}の栄養<span className="inline-block">（{same ? sizeText(d.serving) : `${sizeText(d.serving)}・100g`}）</span>
          </h2>
          <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {tiles.map((t) => {
              const unit = rows.get(t.key)?.unit ?? ''
              return (
                <div key={t.key} className="rounded-xl bg-cream px-3 py-2">
                  <dt className="text-xs text-ink-soft">{t.label}</dt>
                  <dd className="text-base font-bold tabular-nums">
                    {amountOf(t.key, rows.get(t.key)?.amount ?? null)} {unit}
                    {!same && (
                      <span className="block text-xs font-normal text-ink-soft">
                        100gで {amountOf(t.key, d.per100.get(t.key)?.amount ?? null)} {unit}
                      </span>
                    )}
                  </dd>
                </div>
              )
            })}
          </dl>
          {!same && <p className="mt-2 text-xs leading-relaxed text-ink-soft">大きい字は{serving}、小さい字は100gの量です。</p>}
          {d.pfc && (
            <p className="mt-2 text-sm leading-relaxed">
              エネルギーの内訳（PFCバランス）は、たんぱく質 {d.pfc.p}%・脂質 {d.pfc.f}%・炭水化物 {d.pfc.c}% です。
            </p>
          )}
          {d.rich.length > 0 && (
            <div className="mt-4">
              <h3 className="text-sm font-bold">
                {serving}で<span className="inline-block">多くとれる栄養素</span>
              </h3>
              <ul className="mt-1 divide-y divide-ink/5 text-sm">
                {d.rich.map((r) => (
                  <li key={r.key} className="flex min-h-11 flex-wrap items-center justify-between gap-x-3">
                    <a href={r.path} className={`${LINK} shrink-0`}>
                      {r.name}
                    </a>
                    <span className="ml-auto text-right tabular-nums">
                      {r.amount}
                      <span className="text-xs text-ink-soft">（目安の{r.percent}%）</span>
                    </span>
                  </li>
                ))}
              </ul>
              <p className="mt-1.5 text-xs leading-relaxed text-ink-soft">名前から、その栄養素が多い食べ物のランキングを見られます。</p>
            </div>
          )}
          <h3 className="mt-5 text-sm font-bold">
            {NUTRIENT_COUNT}成分の量と、<span className="inline-block">1日の目安に対する割合</span>
          </h3>
          <NutrientTable d={d} />
          <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
            <a href={foodAppPath(food.id)} className={BUTTON_SUB}>
              {CALC_LABEL}
            </a>
            <a href={NUTRIENTS_INDEX_PATH} className={`${LINK} text-sm`}>
              成分ごとの、多い食べ物のランキングを見る
            </a>
          </p>
        </section>

        <section className={CARD} aria-labelledby="about-values">
          <h2 id="about-values" className="mb-2 scroll-mt-4 text-lg font-bold">
            この値について
          </h2>
          <div className="space-y-2 text-sm leading-relaxed">
            <p>{d.copy.note}</p>
            <p>
              出典は、文部科学省「日本食品標準成分表（八訂）増補2023年」の「{d.official}」（食品番号 {food.id}）です。品種や季節、作り方で変わるので、目安として見てください。
            </p>
            {!same && <p className="text-xs text-ink-soft">{SERVING_NOTE}</p>}
          </div>
          {d.related.length > 0 && (
            <>
              <h3 className="mt-4 text-sm font-bold">
                状態や種類でくらべる<span className="inline-block">（100gあたり）</span>
              </h3>
              <table className="mt-1 w-full text-sm">
                <caption className="sr-only">
                  {food.displayName}と、状態や種類のちがう食品の、100gあたりのカロリーと{d.focus.label}
                </caption>
                <thead>
                  <tr className="text-xs text-ink-soft">
                    <th scope="col" className="py-1.5 text-left font-normal">
                      食品
                    </th>
                    <th scope="col" className="py-1.5 pl-2 text-right font-normal whitespace-nowrap">
                      カロリー
                    </th>
                    <th scope="col" className="py-1.5 pl-2 text-right font-normal whitespace-nowrap">
                      {d.focus.label}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {d.related.map((r) => (
                    <tr key={r.id} className="border-t border-ink/5">
                      <th scope="row" className={`py-1.5 pr-1 text-left leading-snug ${r.self ? 'font-bold' : 'font-normal'}`}>
                        {r.name}
                        {r.self && <span className="inline-block text-xs font-normal text-ink-soft">（このページ）</span>}
                      </th>
                      <td className="py-1.5 pl-2 text-right whitespace-nowrap tabular-nums">
                        {r.kcal}
                        <span className="text-xs text-ink-soft"> kcal</span>
                      </td>
                      <td className="py-1.5 pl-2 text-right whitespace-nowrap tabular-nums">
                        {r.focus}
                        <span className="text-xs text-ink-soft"> {d.focus.unit}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-2 text-xs leading-relaxed text-ink-soft">
                ほかの食品も、<a href={VIEW_PATH.foods} className={LINK}>
                  食品を調べる
                </a>
                から名前でさがして、同じように見られます。
              </p>
            </>
          )}
        </section>

        {d.dishes.length > 0 && (
          <section className={CARD} aria-labelledby="dishes">
            <h2 id="dishes" className="mb-2 scroll-mt-4 text-lg font-bold">
              {food.displayName}を使う料理
            </h2>
            <ul className="divide-y divide-ink/5 text-sm">
              {d.dishes.map((dish) => (
                <li key={dish.id} className="flex min-h-11 flex-wrap items-center justify-between gap-x-3">
                  <a href={dish.path} className={LINK}>
                    {dish.name}
                  </a>
                  <span className="ml-auto text-right text-xs text-ink-soft tabular-nums">
                    1人前 {dish.kcal} kcal・{food.displayName} {gramsText(Number(dish.grams.toFixed(1)))}
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-1.5 text-xs leading-relaxed text-ink-soft">料理の名前から、1人前のカロリー・栄養と作り方を見られます。</p>
          </section>
        )}

        <nav className={CARD} aria-labelledby="other-foods">
          <h2 id="other-foods" className="mb-2 text-base font-bold">
            同じ種類<span className="inline-block">（{FOOD_GROUP_LABEL[foodPageGroup(food)]}）の食品</span>
          </h2>
          {others.length > 0 && (
            <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
              {others.map((o) => (
                <li key={o.food.id}>
                  <a href={o.path} className={`${LINK} inline-flex min-h-11 items-center`}>
                    {o.food.displayName}
                  </a>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-1 text-sm">
            <a href={`${FOODS_PAGES_PATH}#${groupAnchor(foodPageGroup(food))}`} className={`${LINK} inline-flex min-h-11 items-center`}>
              食品の一覧（{total}品）を見る
            </a>
          </p>
        </nav>
      </article>
    </StaticLayout>
  )
}

// ---- 食品の一覧（/foods/） ----
// 食品のページを、種類（成分表の食品群）ごとに並べる。名前の横に、タイトルで先に答える量とカロリーを書く。
// ここにない食品は、「食品を調べる」（はじめのページ）で名前からさがす

export const FOODS_INDEX_HEADING = '食品のカロリー・栄養の一覧'
// 一覧のページから、はじめのページ（名前でさがす）へのボタン
const SEARCH_LABEL = '食品を名前でさがす'

export type FoodGroupSection = { group: string; label: string; foods: FoodPageData[] }

// 種類ごとに分ける。種類の並びも、種類の中の並びも、routes.ts の FOOD_PAGE_IDS の順
export function foodGroupSections(foods: FoodPageData[]): FoodGroupSection[] {
  const sections: FoodGroupSection[] = []
  for (const d of foods) {
    const group = foodPageGroup(d.food)
    const section = sections.find((x) => x.group === group)
    if (section) section.foods.push(d)
    else sections.push({ group, label: FOOD_GROUP_LABEL[group], foods: [d] })
  }
  return sections
}

export const foodsIndexTitle = (foods: FoodPageData[]) => `食品のカロリー・栄養成分の一覧（${foods.length}品）｜${SITE_NAME}`

export const foodsIndexDescription = (foods: FoodPageData[]) =>
  `ごはん・パン・肉・魚・野菜・果物・調味料など、よく使う食品${foods.length}品のカロリーと栄養成分の一覧です。食品ごとに、1食分と100gのカロリー、たんぱく質・脂質・炭水化物、ビタミン・ミネラルなど${NUTRIENT_COUNT}成分の量と、1日の目安に対する割合を見られます。`

export function foodsIndexOgCard(foods: FoodPageData[]): { card: OgCard; alt: string } {
  return {
    card: {
      title: 'よく使う食品のカロリー・栄養',
      sub: `${foods.length}品を、1食分と100gで。${NUTRIENT_COUNT}成分の量と1日の目安に対する割合`,
      chips: ['ごはん', '食パン', '卵', '納豆', '鶏むね肉', '鮭', 'キャベツ', 'バナナ', '牛乳'],
      icons: ['01', '10', '11', '04', '06', '07'].map((group) => `/illustrations/food-group/${group}.svg`),
    },
    alt: `${FOODS_INDEX_HEADING}。よく使う食品${foods.length}品の、1食分と100gのカロリーと栄養成分`,
  }
}

export const foodsIndexCrumbs = () => [{ name: SITE_NAME, path: '/' }, { name: FOODS_INDEX_NAME }]

export function FoodsIndexPage({ foods, allFoods }: { foods: FoodPageData[]; allFoods: number }) {
  const sections = foodGroupSections(foods)
  return (
    <StaticLayout section="foods" cta={{ href: VIEW_PATH.foods, label: SEARCH_LABEL }} crumbs={foodsIndexCrumbs()}>
      <div className="space-y-4">
        <header className={`${CARD} space-y-3`}>
          <h1 className="text-2xl leading-snug font-bold">
            食品のカロリー・<span className="inline-block">栄養の一覧</span>
            <span className="inline-block">（{foods.length}品）</span>
          </h1>
          <p className="text-sm leading-relaxed">
            ごはん・パン・肉・魚・野菜・果物・調味料など、よく使う食品{foods.length}品のカロリーと栄養成分を、1食分と100gでまとめました。食品の名前から、{NUTRIENT_COUNT}
            成分の量と、1日の目安に対する割合を見られます。名前の横は、その量でのカロリーです。
          </p>
          <p>
            <a href={VIEW_PATH.foods} className={BUTTON}>
              {SEARCH_LABEL}
            </a>
          </p>
          <p className="text-xs leading-relaxed text-ink-soft">
            ここにない食品も、名前でさがすと同じように見られます（食材{allFoods.toLocaleString('ja-JP')}品と、料理、コンビニ・外食チェーン・メーカーの商品）。
          </p>
          <nav aria-label="食品の種類">
            <ul className="flex flex-wrap gap-2">
              {sections.map((x) => (
                <li key={x.group}>
                  <a href={`#${groupAnchor(x.group)}`} className={JUMP}>
                    {x.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        </header>

        {sections.map((x) => (
          <section key={x.group} className={CARD} aria-labelledby={groupAnchor(x.group)}>
            <h2 id={groupAnchor(x.group)} className="mb-2 scroll-mt-4 text-lg font-bold">
              {x.label}
              <span className="text-sm font-normal text-ink-soft">（{x.foods.length}品）</span>
            </h2>
            <ul className="grid gap-x-6 text-sm sm:grid-cols-2">
              {x.foods.map((d) => (
                <li key={d.food.id} className="flex min-h-11 flex-wrap items-center justify-between gap-x-3 border-t border-ink/5">
                  <a href={d.path} className={LINK}>
                    {d.food.displayName}
                  </a>
                  <span className="ml-auto text-right text-xs whitespace-nowrap text-ink-soft tabular-nums">
                    {d.lead.text} {d.lead.kcal} kcal
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ))}

        <p className="px-1 text-xs leading-relaxed text-ink-soft">
          出典は、文部科学省「日本食品標準成分表（八訂）増補2023年」です。量は、ふだん1回に食べる量の目安（1個・1枚・茶わん1杯など）か、100gです。品種や季節、作り方で変わるので、目安として見てください。
        </p>
      </div>
    </StaticLayout>
  )
}
