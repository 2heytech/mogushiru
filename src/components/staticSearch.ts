// 最初の HTML に入れておく検索の欄（scripts/prerender.tsx が書き出すページの、アプリが動きだすまでの画面。StaticLayout.tsx の AppFallback）。
// 遅い回線でも、アプリのプログラムを待たずに欄が見えて、打ちはじめられる。
// アプリが動きだしたら、この欄に打った字と、打っている途中だったか（入力の場所があったか）を、アプリの欄に引きつぐ
export const STATIC_SEARCH_ID = 'static-search'

export type StaticSearch = { value: string; focused: boolean }

// ページ（document）のうち、ここで使うところ。ビルドのとき（ブラウザの外）にも読むファイルなので、ブラウザの型には頼らない
type PageLike = { getElementById: (id: string) => unknown; activeElement: unknown }

// アプリが最初の画面を作るとき（最初の HTML の中身が、まだ画面にあるうち）に読む。欄がなければ空
export function readStaticSearch(doc: PageLike | undefined = (globalThis as { document?: PageLike }).document): StaticSearch {
  const el = doc?.getElementById(STATIC_SEARCH_ID)
  if (typeof el !== 'object' || el === null || !('value' in el) || typeof el.value !== 'string') return { value: '', focused: false }
  return { value: el.value, focused: doc?.activeElement === el }
}

// はじめのページ（食品の検索）の欄の見た目。字の大きさは、スマホで16px（これより小さいと、iPhone で欄を押したときに画面が拡大される）。アプリの欄（FoodLookup.tsx）と、アプリが動きだすまでの欄（AppFallback）で同じにして、
// 入れかわるときに位置や大きさが変わらないようにする。
// 見出しと説明の文は画面に出さない（2026-12。どうさがせるかは、欄の下の例で見せる）。見出しは、読み上げと検索エンジンのために見えない形で置く
export const SEARCH_HERO_CLASS = 'pt-5 pb-1 sm:pt-8'
export const SEARCH_TITLE_CLASS = 'sr-only'
export const SEARCH_BOX_CLASS = 'relative w-full lg:max-w-2xl'
export const SEARCH_ICON_CLASS = 'pointer-events-none absolute top-1/2 left-4 h-6 w-6 -translate-y-1/2 text-coral-ink'
export const SEARCH_INPUT_CLASS =
  'min-h-14 w-full rounded-full border-2 border-coral/50 bg-white pr-4 pl-12 text-base shadow-md outline-none placeholder:text-ink-soft focus:border-coral sm:min-h-16 sm:text-lg'
