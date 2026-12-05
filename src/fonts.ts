import fontsCssUrl from './fonts.css?url'

// アプリの画面の本文の書体（src/fonts.css）を読みはじめる。
// 書体のファイルは1画面で 700KB ほどあり、遅い回線では検索に使うデータの読み込みと取り合うので、食材のデータを読み終えてから読む
// （読めなかったときも。src/data/catalog.ts）。念のため、呼ばれなくても FONT_WAIT_MAX_MS たてば読む（main.tsx）。
// それまでは端末の丸ゴシック（なければふつうのゴシック。index.css の --font-sans）で出す
export const FONT_WAIT_MAX_MS = 8000

let started = false

export function loadFonts() {
  if (started) return
  started = true
  const link = document.createElement('link')
  link.rel = 'stylesheet'
  link.href = fontsCssUrl
  document.head.append(link)
}
