import { Fragment, useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { COMPARE_MAX, nearFoods, startPartners } from '../domain/foodCompare'
import { highlightRanges, lookupWords } from '../domain/lookupQuery'
import { itemTotals, type Catalog } from '../domain/nutrition'
import { nutrientFromQuery } from '../domain/nutrientWords'
import { RANKING_NUTRIENTS } from '../domain/ranking'
import type { NutrientKey } from '../domain/types'
import { foodPagePath, FOODS_PAGES_PATH, rankingAppPath, VIEW_META } from '../routes'
import type { RecentLookup } from '../store/useAppStore'
import { inAppLink } from './inAppLink'
import { UiIcon } from './UiIcon'
import {
  browseLookup,
  comparePicks,
  LOOKUP_KIND_LABEL,
  LOOKUP_KINDS,
  LOOKUP_SORT_LABEL,
  lookupCard,
  lookupFacetLabel,
  lookupFacets,
  lookupIndex,
  searchLookup,
  sortHits,
  type LookupFacet,
  type LookupHit,
  type LookupItem,
  type LookupKind,
  type LookupSort,
  type LookupState,
} from './lookupCards'
import { useLoadFailed } from './loadProblemContext'
import type { Card } from './pickerCards'
import { SEARCH_BOX_CLASS, SEARCH_HERO_CLASS, SEARCH_ICON_CLASS, SEARCH_INPUT_CLASS, SEARCH_TITLE_CLASS } from './staticSearch'
import { useMediaQuery } from './useMediaQuery'

// 「食品を調べる」の画面（名前でさがす）。成分の多い順に見る「成分ランキング」は、上のメニューの別の画面（RankingView.tsx）。
// さがす前：欄と、さがし方の例（押すとその言葉でさがす）・最近見た食品・定番の食品（押すとすぐ栄養素の一覧）・種類から選ぶ入口（とじてある）。
// 説明の文は置かない（2026-12。どうさがせるかは例で見せる）。
// 名前を入れると、食材・料理・市販品の候補がカロリーとたんぱく質・脂質・炭水化物つきで出る。さがしたあとに出る切り替え（すべて・食材・料理・市販品）と、
// 種類の中の分け方でしぼり、並べかえられる（選んだ種類は、変えるまでそのまま）。
// 候補を押すと、その食品の栄養素の一覧（FoodDetailDialog）がひらく。食材を並べてくらべる窓（FoodCompare）は、さがしたあとの「くらべる」（食材を選ぶ）と、
// 栄養素の一覧の「ほかの食材とくらべる」からひらく（はじめの画面には入口を置かない）

// 「すべて」で種類ごとに出す数（せまい画面／広い画面）と、1つの種類だけを見るときに1回で出す数
const PREVIEW_NARROW = 3
const PREVIEW_WIDE = 5
const PAGE = 30

// スマホの幅か（キーボードが画面の下半分をかくす幅）
const narrowScreen = () => typeof window.matchMedia === 'function' && window.matchMedia('(width < 48rem)').matches

const PILL = 'rounded-full px-1.5 py-px text-2xs whitespace-nowrap text-ink tabular-nums'
const SECTION_TITLE = 'text-sm font-bold'
const CHIP = 'flex min-h-11 items-center gap-1.5 rounded-full bg-white pr-3.5 pl-2 text-sm shadow-sm transition hover:bg-coral/10 lg:min-h-10'
const CHIP_PLAIN = 'min-h-11 rounded-full bg-white px-3.5 text-sm shadow-sm transition hover:bg-coral/10 lg:min-h-10'

const PFC = [
  { short: 'P', label: 'たんぱく質', key: 'protein', className: 'bg-protein/20' },
  { short: 'F', label: '脂質', key: 'fat', className: 'bg-fat/25' },
  { short: 'C', label: '炭水化物', key: 'carb', className: 'bg-carb/25' },
] as const

// 名前の中の、さがしている言葉と同じところに色をつける
function Highlighted({ name, words }: { name: string; words: string[] }) {
  const ranges = highlightRanges(name, words)
  if (ranges.length === 0) return name
  const parts: ReactNode[] = []
  let from = 0
  for (const [start, end] of ranges) {
    if (start > from) parts.push(<Fragment key={`t${from}`}>{name.slice(from, start)}</Fragment>)
    parts.push(
      <mark key={`m${start}`} className="rounded-sm bg-fat/40 text-inherit">
        {name.slice(start, end)}
      </mark>,
    )
    from = end
  }
  if (from < name.length) parts.push(<Fragment key={`t${from}`}>{name.slice(from)}</Fragment>)
  return parts
}

// pick：くらべる食材を選んでいるとき。押すと、栄養素の一覧をひらくかわりに、選ぶ・外す
type RowPick = { on: boolean; full: boolean; toggle: () => void }

function LookupRow({ card, catalog, words, onOpen, pick }: { card: Card; catalog: Catalog; words: string[]; onOpen: (item: LookupItem) => void; pick?: RowPick }) {
  const totals = itemTotals({ uid: '', ...card.item }, catalog)
  const v = totals.values
  return (
    <li>
      <button
        type="button"
        {...(pick ? { 'aria-pressed': pick.on, disabled: pick.full && !pick.on } : { 'aria-haspopup': 'dialog' as const })}
        onClick={() => (pick ? pick.toggle() : onOpen(card.item))}
        className={`flex min-h-16 w-full items-center gap-2.5 rounded-2xl bg-white py-2 pr-2.5 pl-2.5 text-left shadow-sm transition hover:bg-coral/5 disabled:opacity-50 ${pick?.on ? 'ring-2 ring-coral' : ''}`}
      >
        {pick && (
          <span aria-hidden className={`grid h-6 w-6 shrink-0 place-items-center rounded-lg border-2 ${pick.on ? 'border-coral-dark bg-coral text-ink-strong' : 'border-ink/30 bg-white'}`}>
            {pick.on && (
              <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="m5 12.5 4.5 4.5L19 7.5" />
              </svg>
            )}
          </span>
        )}
        {card.image ? (
          <img src={card.image} alt="" className="h-10 w-10 shrink-0 object-contain" loading="lazy" />
        ) : (
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-cream text-lg" aria-hidden>
            🍽️
          </span>
        )}
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline justify-between gap-2">
            <span className="line-clamp-2 text-sm leading-snug font-bold">
              <Highlighted name={card.name} words={words} />
            </span>
            {card.kcal !== null && (
              <span className="shrink-0 text-sm font-bold whitespace-nowrap tabular-nums">
                {Math.round(card.kcal)}
                <span className="ml-0.5 text-2xs font-normal text-ink-soft">kcal</span>
              </span>
            )}
          </span>
          <span className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-ink-soft">
            <span className="max-w-full truncate">{card.sub}</span>
            {/* P・F・C は、せまくて入らないときも3つまとめて次の行へ送る（1つだけ折り返さない） */}
            <span className="flex gap-1.5">
              {PFC.map(
                (n) =>
                  !totals.missing.has(n.key) && (
                    <span key={n.key} className={`${PILL} ${n.className}`}>
                      <span className="sr-only">{n.label}</span>
                      <span aria-hidden>{n.short}</span> {v[n.key].toFixed(1)}g
                    </span>
                  ),
              )}
            </span>
          </span>
        </span>
        {!pick && (
          <span aria-hidden className="shrink-0 font-bold text-coral-ink">
            ›
          </span>
        )}
      </button>
    </li>
  )
}

// 押すとすぐ栄養素の一覧がひらく、絵と名前だけの小さなボタン（最近見た食品・定番の食品）
// 食品のページ（/foods/natto/ など）のある食品は、そのページへのふつうのリンクにする（検索エンジンがたどれる・新しいタブでも開ける）。
// ふつうに押したときは、ページを読み直さずに栄養素の一覧をひらく（アドレスは、その食品のページのものになる）
function QuickChips({ cards, onOpen }: { cards: Card[]; onOpen: (item: LookupItem) => void }) {
  return (
    <ul className="flex flex-wrap gap-1.5">
      {cards.map((c) => {
        const page = c.item.kind === 'food' ? foodPagePath(c.item.refId) : null
        const inner = (
          <>
            {c.image && <img src={c.image} alt="" className="h-7 w-7 shrink-0 object-contain" loading="lazy" />}
            <span className="truncate">{c.name}</span>
          </>
        )
        return (
          <li key={c.key} className="max-w-full">
            {page ? (
              <a href={page} aria-haspopup="dialog" onClick={(e) => inAppLink(e, () => onOpen(c.item))} className={`${CHIP} max-w-full`}>
                {inner}
              </a>
            ) : (
              <button type="button" aria-haspopup="dialog" onClick={() => onOpen(c.item)} className={`${CHIP} max-w-full`}>
                {inner}
              </button>
            )}
          </li>
        )
      })}
    </ul>
  )
}

// 種類の中の分け方（食材の野菜・肉、料理の主菜・汁物、市販品の店）を横に並べる。スマホは横に送る
function FacetChips({ label, chips, active, onPick }: { label: string; chips: { id: string | null; label: string; count?: number }[]; active: string | null; onPick: (id: string | null) => void }) {
  // 選んでいるものが横にかくれていたら、見えるところへ送る（ページのたての位置は動かさない）
  const rowRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const row = rowRef.current
    const on = row?.querySelector<HTMLElement>('[aria-pressed="true"]')
    if (!row || !on || typeof row.scrollTo !== 'function') return
    row.scrollTo({ left: on.offsetLeft - row.offsetLeft - (row.clientWidth - on.clientWidth) / 2 })
  }, [active])
  return (
    <div ref={rowRef} role="group" aria-label={label} className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1 [scrollbar-width:thin] lg:mx-0 lg:flex-wrap lg:px-0">
      {chips.map((c) => (
        <button
          key={c.id ?? 'all'}
          type="button"
          aria-pressed={active === c.id}
          onClick={() => onPick(c.id)}
          className={`min-h-11 shrink-0 rounded-full px-3.5 text-sm whitespace-nowrap shadow-sm transition lg:min-h-9 ${active === c.id ? 'bg-coral font-bold text-ink-strong' : 'bg-white text-ink hover:bg-coral/10'}`}
        >
          {c.label}
          {c.count !== undefined && <span className="ml-1 text-2xs tabular-nums">{c.count.toLocaleString()}</span>}
        </button>
      ))}
    </div>
  )
}

// さがす種類ごとの、さがす欄の例
const PLACEHOLDER: Record<LookupKind | 'all', string> = {
  all: '食品名でさがす（例：納豆）',
  food: '食材名でさがす（例：鹿肉）',
  dish: '料理名でさがす（例：肉じゃが）',
  product: '商品名でさがす（例：おにぎり）',
}

// さがす前に、欄の下に出す例。押すと、その言葉でさがす。説明の文のかわりに、何を・どう入れればよいかを見せる（2026-12）。
// 食材・料理・コンビニ・外食チェーンの商品、ひらがなの書き方、成分の言葉（成分ランキングへの近道が出る）
const EXAMPLES: { label: string; query: string; image?: string }[] = [
  { label: '食材', query: '納豆', image: '/illustrations/food-group/04.svg' },
  { label: '料理', query: '肉じゃが', image: '/illustrations/nikujaga.svg' },
  { label: 'コンビニ', query: 'ファミチキ', image: '/illustrations/product/side.svg' },
  { label: '外食チェーン', query: '牛丼 並盛', image: '/illustrations/product/bento.svg' },
  { label: 'ひらがなでも', query: 'ほうれんそう', image: '/illustrations/food-group/06.svg' },
  { label: '栄養素から', query: '鉄分' },
]

function Examples({ onPick }: { onPick: (query: string) => void }) {
  return (
    <ul aria-label="さがし方の例" className="grid grid-cols-3 gap-1.5 sm:grid-cols-6 lg:max-w-3xl">
      {EXAMPLES.map((e) => (
        <li key={e.query}>
          <button
            type="button"
            aria-label={`${e.label}の例：「${e.query}」でさがす`}
            onClick={() => onPick(e.query)}
            className="flex min-h-24 w-full flex-col items-center justify-center gap-1 rounded-2xl bg-white px-1 py-2 shadow-sm transition hover:bg-coral/10"
          >
            <span className="text-2xs leading-tight font-bold text-ink-soft">{e.label}</span>
            {e.image ? (
              <img src={e.image} alt="" className="h-9 w-9 object-contain" loading="lazy" />
            ) : (
              <span aria-hidden className="grid h-9 w-9 place-items-center rounded-full bg-ok/20">
                <UiIcon name="ranking" className="h-6 w-6" />
              </span>
            )}
            <span className="text-sm leading-tight font-bold text-ink-strong">{e.query}</span>
          </button>
        </li>
      ))}
    </ul>
  )
}

// 「種類からさがす」。押すと、その種類の一覧になる（そのあと名前を入れると、その中でさがす）。
// kinds：さがす種類を決めているときは、その種類だけ。collapsed：さがす前の画面では、とじておく（「種類から選ぶ」を押すとひらく）
function Categories({
  showAlcohol,
  kinds = LOOKUP_KINDS,
  collapsed = false,
  open = false,
  onToggle,
  onPick,
}: {
  showAlcohol: boolean
  kinds?: LookupKind[]
  collapsed?: boolean
  open?: boolean
  onToggle?: (open: boolean) => void
  onPick: (kind: LookupKind, facet: LookupFacet) => void
}) {
  const body = (
    <>
      {kinds.map((kind) => {
        const facets = lookupFacets(kind, { showAlcohol, home: true })
        return (
          <div key={kind} className="space-y-1.5">
            <h3 className="text-xs font-bold text-ink-soft">{LOOKUP_KIND_LABEL[kind]}</h3>
            {kind === 'food' ? (
              // 食材は数が多いので、絵つきの小さなタイルをつめて並べる
              <ul className="grid grid-cols-4 gap-1.5 sm:grid-cols-6 lg:grid-cols-9">
                {facets.map((f) => (
                  <li key={f.id}>
                    <button
                      type="button"
                      onClick={() => onPick(kind, f)}
                      className="flex min-h-16 w-full flex-col items-center justify-center gap-0.5 rounded-2xl bg-white px-0.5 py-1.5 text-2xs leading-tight font-bold shadow-sm transition hover:bg-coral/10"
                    >
                      {f.image && <img src={f.image} alt="" className="h-8 w-8 object-contain" loading="lazy" />}
                      <span className="[word-break:keep-all]">{f.label}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <ul className="flex flex-wrap gap-1.5">
                {facets.map((f) => (
                  <li key={f.id}>
                    <button type="button" onClick={() => onPick(kind, f)} className={f.image ? CHIP : CHIP_PLAIN}>
                      {f.image && <img src={f.image} alt="" className="h-7 w-7 shrink-0 object-contain" loading="lazy" />}
                      {f.label}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )
      })}
    </>
  )
  if (collapsed)
    return (
      <details open={open} onToggle={(e) => onToggle?.(e.currentTarget.open)} className="group rounded-[var(--radius-card)] bg-white/60 px-3 sm:px-4">
        <summary className="flex min-h-12 cursor-pointer list-none items-center gap-1.5 text-sm font-bold [&::-webkit-details-marker]:hidden">
          種類から選ぶ
          <span aria-hidden className="text-xs transition group-open:rotate-180">
            ▼
          </span>
        </summary>
        <div className="space-y-3 pb-3 sm:pb-4">{body}</div>
      </details>
    )
  return (
    <section aria-label="種類からさがす" className="space-y-3 rounded-[var(--radius-card)] bg-white/60 p-3 sm:p-4">
      <h2 className={SECTION_TITLE}>種類からさがす</h2>
      {body}
    </section>
  )
}

export function FoodLookup({
  catalog,
  loading,
  autoFocus = false,
  showAlcohol,
  state,
  onState,
  recent,
  onClearRecent,
  onOpen,
  onCompare,
  onRanking,
}: {
  // 読み終えたデータ（食材を読み終えたら、料理・市販品を待たずにわたされる。何も読んでいないあいだは空）
  catalog: Catalog
  // まだ読み込み中のデータの呼び名（「料理・市販品」「コンビニ・メーカーの商品」など。読み込み中はそう出す）。すべて読み終えたら null
  loading: string | null
  // さがす欄に、はじめから入力の場所を置く（最初の HTML の欄に打っていたとき。続きをそのまま打てるように）
  autoFocus?: boolean
  showAlcohol: boolean
  // さがしている言葉・しぼりこみ・並べかえ（ほかの画面へ行ってもどっても続きから見られるよう、親が持つ）
  state: LookupState
  onState: (state: LookupState) => void
  // 最近見た食品（新しい順）
  recent: RecentLookup[]
  onClearRecent: () => void
  onOpen: (item: LookupItem) => void
  // 食材を並べてくらべる窓をひらく。食材（食品番号）を渡さなければ、前にくらべていた食材の続きから
  onCompare: (foodIds?: string[]) => void
  // 成分の言葉（「鉄分」「たんぱく質が多い食べ物」）を入れたときの、成分ランキングへの近道
  onRanking: (key: NutrientKey) => void
}) {
  const { query, kind, facet, sort } = state
  const loadFailed = useLoadFailed()
  const [limit, setLimit] = useState(PAGE)
  const set = (patch: Partial<LookupState>) => {
    onState({ ...state, ...patch })
    setLimit(PAGE)
  }
  // 打っている途中の字はすぐ欄に出し、候補は手が空いたときに作る
  const deferred = useDeferredValue(query)
  const index = useMemo(() => lookupIndex({ catalog, showAlcohol }), [catalog, showAlcohol])
  const result = useMemo(() => searchLookup(index, deferred), [index, deferred])
  const { sections } = result
  const wide = useMediaQuery('(width >= 64rem)')
  const preview = wide ? PREVIEW_WIDE : PREVIEW_NARROW
  const searching = deferred.trim() !== ''
  const total = sections.reduce((n, s) => n + s.hits.length, 0)
  // 種類の中の分け方までしぼっているか（野菜・主菜・セブン-イレブン など）
  const scoped = kind !== 'all' && facet !== null
  // さがす言葉を入れずに、種類の一覧を見ている
  const browsing = !searching && scoped
  // さがす種類を決めているあいだは、その種類だけを出す（候補がなくても、ほかの種類に変えない）。
  // 「すべて」のときは、1つの種類にしか見つからなければ、はじめからその種類を広く出す
  const active: LookupKind | 'all' = kind !== 'all' ? kind : sections.length === 1 ? sections[0].kind : 'all'

  // いま見ている種類の候補（「すべて」のときは null）と、その中の分け方ごとの数
  const kindHits = useMemo<LookupHit[] | null>(() => {
    if (active === 'all') return null
    if (!searching) return scoped ? browseLookup(index, active, facet) : null
    return sections.find((s) => s.kind === active)?.hits ?? []
  }, [active, searching, scoped, index, facet, sections])
  const facetCounts = useMemo(() => {
    const counts = new Map<string, number>()
    for (const h of kindHits ?? []) counts.set(h.facet, (counts.get(h.facet) ?? 0) + 1)
    return counts
  }, [kindHits])
  const list = useMemo(() => {
    if (!kindHits) return null
    const inFacet = searching && facet !== null ? kindHits.filter((h) => h.facet === facet) : kindHits
    return sortHits(inFacet, sort, (card) => {
      const t = itemTotals({ uid: '', ...card.item }, catalog)
      return t.missing.has('protein') ? null : t.values.protein
    })
  }, [kindHits, searching, facet, sort, catalog])

  // 食材の名前を2つ以上入れたとき（鹿肉 牛肉）に、並べてくらべる食材（1語につき1つ）
  const eitherFoods = useMemo(
    () => (result.either && kind !== 'dish' && kind !== 'product' ? comparePicks(index.groups.food, result.either, catalog).flatMap((id) => catalog.foods.get(id) ?? []) : []),
    [result.either, kind, index, catalog],
  )
  // 成分の言葉を入れたとき（鉄分）は、その成分の多い食品のランキングへの近道を出す
  const rankingNutrient = useMemo(() => {
    const key = nutrientFromQuery(deferred)
    return key ? (RANKING_NUTRIENTS.find((n) => n.key === key) ?? null) : null
  }, [deferred])
  // 候補の名前の中で色をつける言葉（2つに分けてさがしたときは、その2つ）
  const words = useMemo(() => (result.split ? result.split.flatMap(lookupWords) : lookupWords(deferred)), [result.split, deferred])
  const recentCards = useMemo(() => recent.flatMap((r) => lookupCard(r, catalog) ?? []), [recent, catalog])
  // 「種類から選ぶ」をひらいているか（種類の一覧からもどったときも、ひらいたままにする）
  const [categoriesOpen, setCategoriesOpen] = useState(false)

  // 並べてくらべる食材を選んでいるあいだの、選んだ食材（食品番号。選んでいないときは null）。
  // さがした結果の「食材」の見出しの「くらべる」で選びはじめる。さがす言葉を変えても、選んだものはそのまま（鹿肉を選んで、牛肉をさがして選ぶ）
  const [picked, setPicked] = useState<string[] | null>(null)
  const togglePick = (id: string) => setPicked((p) => (p === null ? [id] : p.includes(id) ? p.filter((x) => x !== id) : p.length < COMPARE_MAX ? [...p, id] : p))
  const pickedFoods = useMemo(() => (picked ?? []).flatMap((id) => catalog.foods.get(id) ?? []), [picked, catalog])
  // 1つだけ選んだときは、その食材と近い食材を並べる（栄養素の一覧の「ほかの食材とくらべる」と同じ相手）
  const startCompare = () => {
    const [first] = pickedFoods
    if (!first) return
    onCompare(pickedFoods.length === 1 ? [first.id, ...startPartners(nearFoods(first, catalog.foods.values())).map((f) => f.id)] : pickedFoods.map((f) => f.id))
    setPicked(null)
  }

  // スマホでは、キーボードが出ても候補が見えるように、さがす欄を画面の上へ寄せる
  const boxRef = useRef<HTMLDivElement>(null)
  // 最初の HTML の欄に打っていたときは、アプリの欄に置きかわったあとも、打った字のうしろから続けて打てるようにする
  const inputRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const el = inputRef.current
    if (!autoFocus || !el) return
    el.focus()
    el.setSelectionRange(el.value.length, el.value.length)
  }, [autoFocus])
  const bringToTop = () => {
    if (!narrowScreen()) return
    // 動きを減らす設定のときは、すっと動かさずにその場で寄せる
    const behavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
    requestAnimationFrame(() => boxRef.current?.scrollIntoView?.({ block: 'start', behavior }))
  }
  // 種類のしぼりこみを外すのは、「すべて」を選んだときと、さがす前の画面にもどるとき（言葉を消しただけでは外さない）
  const pickKind = (k: LookupKind | 'all') => set({ kind: k, facet: null })
  const pickFacet = (k: LookupKind, f: string | null) => set({ kind: k, facet: f })
  // 「種類からさがす」は画面の下のほうにあるので、選んだら一覧のはじめ（さがす欄）が見えるところへ動かす
  const browse = (k: LookupKind, f: string, q = query) => {
    set({ query: q, kind: k, facet: f })
    requestAnimationFrame(() => boxRef.current?.scrollIntoView?.({ block: 'start' }))
  }
  // 種類の一覧（さがす前の画面）にもどる。さがす種類（食材だけ、など）は、そのまま
  const home = () => set({ query: '', facet: null, sort: 'default' })
  // さがす種類の切り替え（さがす前から出す）。さがしているときは、種類ごとの数を添える
  const countOf = (k: LookupKind) => sections.find((s) => s.kind === k)?.hits.length ?? 0
  const kindTabs = [{ kind: 'all' as const, label: 'すべて', count: total }, ...LOOKUP_KINDS.map((k) => ({ kind: k, label: LOOKUP_KIND_LABEL[k], count: countOf(k) }))]
  const scopeLabel = scoped ? lookupFacetLabel(kind, facet) : null
  const loadingNote = loading && (
    <p className="text-xs text-ink-soft" role="status">
      {loading}を読み込み中…
    </p>
  )

  const facetChips = (k: LookupKind) => {
    const all = lookupFacets(k, { showAlcohol })
    // さがしているとき：候補のある分け方だけを、数つきで。種類の一覧を見ているとき：その種類の分け方をぜんぶ（数は出さない）
    if (searching) return [{ id: null, label: 'すべて', count: kindHits?.length ?? 0 }, ...all.filter((f) => facetCounts.has(f.id)).map((f) => ({ id: f.id, label: f.label, count: facetCounts.get(f.id) }))]
    return lookupFacets(k, { showAlcohol, home: true }).map((f) => ({ id: f.id, label: f.label }))
  }

  const rowPick = (item: LookupItem): RowPick | undefined => {
    if (picked === null || item.kind !== 'food') return undefined
    return { on: picked.includes(item.refId), full: picked.length >= COMPARE_MAX, toggle: () => togglePick(item.refId) }
  }
  const rows = (hits: LookupHit[]) => hits.map((h) => <LookupRow key={h.card.key} card={h.card} catalog={catalog} words={words} onOpen={onOpen} pick={rowPick(h.card.item)} />)
  // 食材の見出しの横の「くらべる」：押すと、候補の食材を選べるようになる（もう一度押すとやめる）
  const compareToggle = (
    <button
      type="button"
      aria-pressed={picked !== null}
      onClick={() => setPicked(picked === null ? [] : null)}
      className={`flex min-h-11 shrink-0 items-center gap-1 rounded-full px-3.5 text-xs font-bold shadow-sm transition lg:min-h-9 ${picked !== null ? 'bg-coral text-ink-strong' : 'bg-white text-coral-ink hover:bg-coral/10'}`}
    >
      <span aria-hidden>⚖️</span>くらべる
    </button>
  )

  // 1つの種類の一覧（さがした候補か、種類の一覧）：分け方のしぼりこみ・並べかえ・30件ずつ
  const kindList = active !== 'all' && list && (
    <div className="space-y-2">
      {(!searching || facetCounts.size > 1 || facet !== null) && <FacetChips label={`${LOOKUP_KIND_LABEL[active]}の種類でしぼる`} chips={facetChips(active)} active={facet} onPick={(f) => pickFacet(active, f)} />}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <h2 className={SECTION_TITLE}>
          {LOOKUP_KIND_LABEL[active]}
          {scopeLabel && `：${scopeLabel}`}
          <span className="ml-1.5 text-xs font-normal text-ink-soft tabular-nums">{list.length.toLocaleString()}件</span>
        </h2>
        <div className="flex items-center gap-2">
          {active === 'food' && list.length > 0 && compareToggle}
          {list.length > 1 && (
            <label>
              <span className="sr-only">並べかえ</span>
              <select value={sort} onChange={(e) => set({ sort: e.target.value as LookupSort })} className="min-h-11 rounded-full bg-white px-3 text-sm text-ink shadow-sm lg:min-h-9">
                {(Object.keys(LOOKUP_SORT_LABEL) as LookupSort[]).map((s) => (
                  <option key={s} value={s}>
                    {LOOKUP_SORT_LABEL[s]}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      </div>
      {list.length === 0 ? (
        <div className="rounded-2xl bg-white/70 px-4 py-5 text-center text-sm text-ink-soft">
          <p>
            {searching ? `「${deferred.trim()}」は、${scopeLabel ?? LOOKUP_KIND_LABEL[active]}の中には見つかりませんでした。` : `${scopeLabel ?? LOOKUP_KIND_LABEL[active]}は、まだありません。`}
          </p>
          {searching && total > 0 && (
            <button type="button" onClick={() => pickKind('all')} className="mt-2 min-h-11 rounded-full bg-white px-4 text-sm font-bold text-coral-ink shadow-sm">
              しぼりこみを外して見る（{total.toLocaleString()}件）
            </button>
          )}
        </div>
      ) : (
        <>
          <ul className="grid grid-cols-1 gap-1.5 md:grid-cols-2 lg:grid-cols-3">{rows(list.slice(0, limit))}</ul>
          {list.length > limit && (
            <button type="button" onClick={() => setLimit(limit + PAGE)} className="min-h-11 w-full rounded-full bg-white text-sm font-bold shadow-sm">
              もっと見る（あと {(list.length - limit).toLocaleString()} 件）
            </button>
          )}
        </>
      )}
    </div>
  )

  return (
    <section aria-labelledby="lookup-title" className={`space-y-3 ${picked !== null ? 'pb-24' : ''}`}>
      {/* はじめのページの主役：見出しと大きな検索の欄。アプリが動きだすまでの欄（StaticLayout.tsx の AppFallback）と同じ形にする（staticSearch.ts） */}
      <div className={SEARCH_HERO_CLASS}>
        <h1 id="lookup-title" className={SEARCH_TITLE_CLASS}>
          {VIEW_META.foods.heading}
        </h1>
        <div ref={boxRef} className={`${SEARCH_BOX_CLASS} scroll-mt-2`}>
          <svg viewBox="0 0 24 24" aria-hidden className={SEARCH_ICON_CLASS} fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
            <circle cx="11" cy="11" r="6.5" />
            <path d="M16 16l4.5 4.5" />
          </svg>
          <input
            type="search"
            value={query}
            onChange={(e) => set({ query: e.target.value })}
            onFocus={bringToTop}
            onKeyDown={(e) => {
              // かな漢字変換の確定の Enter は除く
              if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
              // スマホでは、キーボードをとじて候補を見せる。広い画面では、いちばん上の候補をひらく
              if (narrowScreen()) {
                e.currentTarget.blur()
                return
              }
              const first = (list ?? sections[0]?.hits)?.[0]
              if (first && searching && query === deferred) onOpen(first.card.item)
            }}
            placeholder={scopeLabel ? `${scopeLabel}の中でさがす` : PLACEHOLDER[kind]}
            aria-label={kind === 'all' ? '食品・料理・市販品の名前でさがして、栄養素を見る' : `${LOOKUP_KIND_LABEL[kind]}の名前でさがして、栄養素を見る`}
            enterKeyHint="search"
            ref={inputRef}
            className={SEARCH_INPUT_CLASS}
          />
        </div>
      </div>

      {/* さがす種類の切り替え（料理を選ぶ画面の種類の切り替えと同じ形で、スマホは1行に収める）。さがしたあとに出す（さがす前は、種類を決めているときだけ）。種類の一覧を見ているあいだは出さない */}
      {!browsing && (searching || kind !== 'all') && (
        <div className="flex gap-0.5 rounded-full bg-white p-1 shadow-sm lg:w-fit" role="group" aria-label="さがす種類">
          {kindTabs.map((c) => (
            <button
              key={c.kind}
              type="button"
              aria-pressed={kind === c.kind}
              onClick={() => pickKind(c.kind)}
              className={`min-h-11 flex-1 rounded-full px-1 text-xs leading-tight whitespace-nowrap lg:min-h-9 lg:flex-none lg:px-4 ${kind === c.kind ? 'bg-coral font-bold text-ink-strong' : 'text-ink-soft'}`}
            >
              {c.label}
              {searching && <span className="block text-2xs leading-tight tabular-nums lg:ml-1.5 lg:inline">{c.count > 999 ? '999+' : c.count}件</span>}
            </button>
          ))}
        </div>
      )}

      {!searching && !browsing && (
        // さがす前：さがし方の例（押すとその言葉でさがす）・最近見た食品・定番の食品・種類から選ぶ入口（とじておく）。説明の文は置かない
        <div className="space-y-4">
          <Examples onPick={(q) => set({ query: q, kind: 'all', facet: null })} />
          {recentCards.length > 0 && (
            <section aria-label="最近見た食品" className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className={SECTION_TITLE}>最近見た食品</h2>
                <button type="button" onClick={onClearRecent} className="min-h-11 px-2 text-xs text-ink-soft underline underline-offset-2 lg:min-h-8">
                  消す
                </button>
              </div>
              <QuickChips cards={recentCards} onOpen={onOpen} />
            </section>
          )}
          {index.staples.length > 0 && (
            <section aria-label="定番の食品" className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className={SECTION_TITLE}>定番の食品</h2>
                {/* 食品の一覧（/foods/。読みもののページ）へ。よく使う食品 約300品を、種類ごとに見られる */}
                <a href={FOODS_PAGES_PATH} className="flex min-h-11 items-center px-2 text-xs text-ink-soft underline underline-offset-2 lg:min-h-8">
                  食品の一覧
                </a>
              </div>
              <QuickChips cards={index.staples} onOpen={onOpen} />
            </section>
          )}
          <Categories showAlcohol={showAlcohol} kinds={kind === 'all' ? LOOKUP_KINDS : [kind]} collapsed open={categoriesOpen} onToggle={setCategoriesOpen} onPick={(k, f) => browse(k, f.id)} />
        </div>
      )}

      {browsing && (
        <div className="space-y-2.5">
          <button type="button" onClick={home} className="flex min-h-11 items-center gap-1 text-sm font-bold text-coral-ink lg:min-h-8">
            <span aria-hidden>‹</span>種類の一覧にもどる
          </button>
          {kindList}
          {loadingNote}
        </div>
      )}

      {searching && (
        <div className="space-y-2.5">
          {/* 読み上げには、候補の数だけを伝える */}
          <p className="sr-only" role="status">
            {total === 0 ? (loadFailed ? '読み込めなかったデータがあります' : '見つかりませんでした') : sections.map((s) => `${LOOKUP_KIND_LABEL[s.kind]}${s.hits.length}件`).join('、')}
          </p>
          {rankingNutrient && (
            <a
              href={rankingAppPath(rankingNutrient.key)}
              onClick={(e) => inAppLink(e, () => onRanking(rankingNutrient.key))}
              className="flex min-h-12 w-full items-center gap-2.5 rounded-2xl bg-white px-3 py-1.5 text-left shadow-sm transition hover:bg-coral/5 lg:max-w-xl"
            >
              <span aria-hidden className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-ok/20">
                <UiIcon name="ranking" className="h-6 w-6" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-bold text-coral-ink">{rankingNutrient.label}が多い食品のランキング</span>
                <span className="block text-xs text-ink-soft">成分ランキングで、{rankingNutrient.label}の多い順に見る</span>
              </span>
              <span aria-hidden className="shrink-0 font-bold text-coral-ink">
                ›
              </span>
            </a>
          )}
          {total === 0 ? (
            <>
              {/* 成分の言葉（鉄分が多い食べ物）で、ランキングへの近道を出したときは、「見つかりませんでした」とは書かない */}
              {!(rankingNutrient && !loading && !loadFailed) && (
                <div className="rounded-2xl bg-white/70 px-4 py-5 text-center text-sm text-ink-soft">
                  {loadFailed || loading ? (
                    <p>「{deferred.trim()}」は、{loading ? 'いま読み込めている分' : '読み込めたデータ'}の中にはありませんでした。</p>
                  ) : (
                    <p>「{deferred.trim()}」は見つかりませんでした。ひらがなや別の呼び名、短い言葉でもためしてみてください。</p>
                  )}
                  {loadingNote && <div className="mt-1">{loadingNote}</div>}
                </div>
              )}
              <Categories showAlcohol={showAlcohol} kinds={kind === 'all' ? LOOKUP_KINDS : [kind]} onPick={(k, f) => browse(k, f.id, '')} />
            </>
          ) : (
            <>
              {result.split && (
                <p className="rounded-2xl bg-white/70 px-3 py-2 text-xs text-ink-soft">
                  「{deferred.trim()}」そのままでは見つからなかったので、「{result.split[0]}」と「{result.split[1]}」の両方をふくむものを出しています。
                </p>
              )}
              {result.near && (
                <p className="rounded-2xl bg-white/70 px-3 py-2 text-xs text-ink-soft">「{deferred.trim()}」と同じ名前のものは見つからなかったので、近い名前のものを出しています。</p>
              )}
              {result.missingStore && (
                <p className="rounded-2xl bg-white/70 px-3 py-2 text-xs text-ink-soft">
                  {result.missingStore.store}の商品に{result.missingStore.words.map((w) => `「${w}」`).join('')}は見つからなかったので、ほかのものを出しています。
                </p>
              )}
              {result.either && (
                <div className="space-y-2 rounded-2xl bg-white/70 px-3 py-2">
                  <p className="text-xs text-ink-soft">{result.either.map((w) => `「${w}」`).join('')}のすべてをふくむものはなかったので、どれかをふくむものを出しています。</p>
                  {eitherFoods.length > 1 && (
                    // 食材の名前を2つ以上入れたとき（鹿肉 牛肉）：その食材を並べてくらべる近道
                    <button
                      type="button"
                      aria-haspopup="dialog"
                      onClick={() => onCompare(eitherFoods.map((f) => f.id))}
                      className="flex min-h-12 w-full items-center gap-2.5 rounded-2xl bg-white px-3 py-1.5 text-left shadow-sm transition hover:bg-coral/5 lg:max-w-xl"
                    >
                      <span aria-hidden className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-ok/20">
                        ⚖️
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-bold text-coral-ink">この食材を並べてくらべる</span>
                        <span className="block text-xs text-ink-soft">{eitherFoods.map((f) => f.displayName).join(' と ')}</span>
                      </span>
                      <span aria-hidden className="shrink-0 font-bold text-coral-ink">
                        ›
                      </span>
                    </button>
                  )}
                </div>
              )}
              {kindList || (
                // 種類ごとに上から数件ずつ。広い画面は横に並べる
                <div className="space-y-3 lg:grid lg:auto-cols-fr lg:grid-flow-col lg:items-start lg:gap-4 lg:space-y-0">
                  {sections.map((s) => (
                    <div key={s.kind} className="min-w-0 space-y-1.5">
                      <div className="flex min-h-11 items-center justify-between gap-2 lg:min-h-9">
                        <h2 className={SECTION_TITLE}>
                          {LOOKUP_KIND_LABEL[s.kind]}
                          <span className="ml-1.5 text-xs font-normal text-ink-soft tabular-nums">{s.hits.length.toLocaleString()}件</span>
                        </h2>
                        {s.kind === 'food' && compareToggle}
                      </div>
                      <ul className="grid grid-cols-1 gap-1.5">{rows(s.hits.slice(0, preview))}</ul>
                      {s.hits.length > preview && (
                        <button type="button" onClick={() => pickKind(s.kind)} className="min-h-11 w-full rounded-full text-sm font-bold text-coral-ink underline decoration-coral/60 underline-offset-2 hover:bg-white lg:min-h-9">
                          {LOOKUP_KIND_LABEL[s.kind]}をすべて見る（{s.hits.length.toLocaleString()}件）
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
              {loadingNote}
            </>
          )}
        </div>
      )}

      {picked !== null && (
        // くらべる食材を選んでいるあいだ、画面の下に：選んだ食材と「並べてくらべる」
        <div
          role="toolbar"
          aria-label="くらべる食材"
          className="fixed inset-x-0 bottom-0 z-10 border-t border-ink/10 bg-white/95 px-4 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_-4px_12px_rgba(91,70,54,0.1)] backdrop-blur"
        >
          <div className="mx-auto flex max-w-6xl items-center gap-2">
            <button
              type="button"
              aria-label="くらべるのをやめる"
              onClick={() => setPicked(null)}
              className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-xl text-ink-soft hover:bg-ink/5"
            >
              ×
            </button>
            <p role="status" className="min-w-0 flex-1 text-sm leading-snug">
              {pickedFoods.length === 0 ? (
                <span className="text-ink-soft">くらべる食材を選んでください（{COMPARE_MAX}つまで）</span>
              ) : (
                <span className="line-clamp-2">
                  <span className="font-bold tabular-nums">{pickedFoods.length}つ：</span>
                  {pickedFoods.map((f) => f.displayName).join('・')}
                </span>
              )}
            </p>
            <button
              type="button"
              aria-haspopup="dialog"
              disabled={pickedFoods.length === 0}
              onClick={startCompare}
              className="min-h-11 shrink-0 rounded-full bg-coral px-4 text-sm font-bold text-ink-strong shadow-sm transition hover:bg-coral-dark disabled:opacity-50 disabled:hover:bg-coral"
            >
              {pickedFoods.length === 1 ? '近い食材とくらべる' : '並べてくらべる'}
            </button>
          </div>
        </div>
      )}
    </section>
  )
}
