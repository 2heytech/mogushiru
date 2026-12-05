// 「メニュー名 ｜ 大きさ ｜ 数字 …」の表の PDF（吉野家・すき家）を、文字の位置から読む。
// これらの表は、1つのメニュー名のマスが、大きさ（並盛・大盛…）の何行かにまたがっている（マスの上下のまん中に名前がある）ので、
// 行ごとの文字（pdftotext -layout）では、どの行がどのメニューか分からない。pdftotext -bbox で、単語ごとの位置を読んで決める
import type { NutrientKey } from '../../src/domain/types'

export type BoxWord = { x: number; y: number; text: string } // y は文字の上下のまん中
export type BoxPage = { width: number; height: number; words: BoxWord[] }

const unescape = (s: string) =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')

// pdftotext -bbox の出力（HTML）を読む
export function parseBbox(html: string): BoxPage[] {
  const pages: BoxPage[] = []
  for (const p of html.matchAll(/<page width="([\d.]+)" height="([\d.]+)">([\s\S]*?)<\/page>/g)) {
    const words: BoxWord[] = []
    for (const w of p[3].matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)<\/word>/g)) {
      words.push({ x: Number(w[1]), y: (Number(w[2]) + Number(w[4])) / 2, text: unescape(w[5]).trim() })
    }
    pages.push({ width: Number(p[1]), height: Number(p[2]), words })
  }
  return pages
}

// 大きさの並び。同じメニューの行は、上から小さい順に並ぶ（並びがもどったら、次のメニュー）
const SIZE_RANK: Record<string, number> = {
  ミニ: 0,
  小盛: 1,
  ごはん少なめ: 1.5,
  並盛: 2,
  ご飯増量: 2.5,
  肉増量: 2.5,
  中盛: 3,
  アタマの大盛: 3.5,
  大盛: 4,
  特盛: 5,
  超特盛: 6,
  メガ: 7,
  肉2倍盛: 30,
  ごはんミニ肉2倍: 40,
  ごはん並肉2倍: 41,
  ごはん大盛肉2倍: 42,
  S: 50,
  M: 51,
  L: 52,
}
const KANJI_NUMBER: Record<string, number> = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5 }
const toHalf = (s: string) => s.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))

// 大きさの言葉の「なかま」と並び（なかまがちがえば、別のメニュー）。大きさでないもの（1皿・5ｇ）は null
export function sizeRank(size: string): { family: string; rank: number } | null {
  const s = toHalf(size)
  if (s in SIZE_RANK) return { family: SIZE_RANK[s] >= 50 ? 'cup' : 'bowl', rank: SIZE_RANK[s] }
  let m = s.match(/^(\d+)倍盛$/)
  if (m) return { family: 'bowl', rank: 10 + Number(m[1]) }
  m = s.match(/^([一二三四五])枚盛$/)
  if (m) return { family: 'slices', rank: KANJI_NUMBER[m[1]] }
  m = s.match(/^([一二三四五]|\d+)人前$/)
  if (m) return { family: 'people', rank: KANJI_NUMBER[m[1]] ?? Number(m[1]) }
  m = s.match(/^(\d+)(個|本|枚)$/)
  if (m) return { family: m[2], rank: Number(m[1]) }
  return null
}

// 1つの量を表す言葉（「1皿」「5ｇ」「1パック」）。名前のうしろにかっこで付ける
const isUnit = (s: string) => /^[0-9０-９]+(\.\d+)?\s*(個|本|皿|袋|杯|枚|包|パック|P|Ｐ|g|ｇ|ml|㎖|個包装)$/u.test(s)
export const unitGrams = (s: string): number | null => {
  const m = toHalf(s).match(/^(\d+(?:\.\d+)?)\s*[gｇ]$/)
  return m ? Number(m[1]) : null
}

const NUMBER = /^-?[0-9][0-9,]*(\.[0-9]+)?$/
// 注意書き（※…、「…ください。」）の行は名前にしない
const NOTE = /^[※＊*●]|お問い合わせ|ください|なります|アレルギー|店舗によ|含まれて/
const HAS_KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/u

export type GridColumns = (NutrientKey | null)[]
export type GridOptions = {
  columns: GridColumns // 数字の列（左から）
  nameX: number // メニュー名の列のはじまり（ページの幅に対する割合。これより左はカテゴリーの見出し）
  sizeX: number // 大きさの列のはじまり（同じく割合）
  dropSingle?: boolean // 1字だけの言葉を名前にしない（メニュー名の列に、縦書きの見出しが1字ずつ入る表）
}
export type GridRow = { name: string; menu: string; size: string | null; values: Partial<Record<NutrientKey, number>>; grams?: number; page: number }

type Line = { y: number; name: string; size: string }
type DataRow = Line & { values: Partial<Record<NutrientKey, number>> }

// 1ページの表を、行（数字のならび）と、数字のない行（メニュー名だけの行など）に分ける
function readPage(page: BoxPage, opts: GridOptions): { rows: DataRow[]; free: Line[] } | null {
  const header = page.words.find((w) => /kca/i.test(w.text))
  if (!header) return null
  const tol = page.height * 0.0025
  const numbersX = header.x - page.width * 0.01
  const nameX = page.width * opts.nameX
  const sizeX = page.width * opts.sizeX
  const below = page.words.filter((w) => w.y > header.y + tol && w.text)

  // 日本語のページだけ（同じ PDF に英語・中国語・韓国語の表があることがある）
  const texts = below.filter((w) => w.x >= nameX && w.x < sizeX && !NUMBER.test(w.text) && [...w.text].length > 1)
  if (texts.length === 0 || texts.filter((w) => HAS_KANA.test(w.text)).length / texts.length < 0.3) return null

  // 数字を上下の位置でまとめて行にする
  const numbers = below.filter((w) => w.x >= numbersX && NUMBER.test(w.text)).sort((a, b) => a.y - b.y)
  const clusters: BoxWord[][] = []
  for (const w of numbers) {
    const last = clusters.at(-1)
    if (last && w.y - last[0].y <= tol) last.push(w)
    else clusters.push([w])
  }
  const n = opts.columns.length
  const rows: DataRow[] = []
  for (const c of clusters) {
    if (c.length < n) continue
    const y = c.reduce((s, w) => s + w.y, 0) / c.length
    const values: DataRow['values'] = {}
    c.sort((a, b) => a.x - b.x)
      .slice(0, n)
      .forEach((w, i) => {
        const key = opts.columns[i]
        if (key) values[key] = Number(w.text.replace(/,/g, ''))
      })
    rows.push({ y, values, name: '', size: '' })
  }

  // 数字の左の文字：行に付くもの（上下の位置が近い）と、数字のない行
  const words = below.filter((w) => w.x >= nameX && w.x < numbersX).sort((a, b) => a.y - b.y || a.x - b.x)
  const free: Line[] = []
  const lines = new Map<DataRow | Line, BoxWord[]>()
  for (const w of words) {
    const row = rows.find((r) => Math.abs(r.y - w.y) <= tol)
    let target: DataRow | Line | undefined = row
    if (!target) {
      target = free.find((l) => Math.abs(l.y - w.y) <= tol)
      if (!target) {
        target = { y: w.y, name: '', size: '' }
        free.push(target)
      }
    }
    lines.set(target, [...(lines.get(target) ?? []), w])
  }
  for (const [line, ws] of lines) {
    const sorted = ws.sort((a, b) => a.x - b.x)
    const name = sorted
      .filter((w) => w.x < sizeX && (!opts.dropSingle || [...w.text].length > 1))
      .map((w) => w.text)
      .join(' ')
    line.name = NOTE.test(name) ? '' : name
    line.size = sorted
      .filter((w) => w.x >= sizeX)
      .map((w) => w.text)
      .join('')
  }
  return { rows, free: free.filter((l) => l.name) }
}

// 1字ずつ縦に書いた見出し（「地域限定メニュー」）が、ページのどこかにあるか
export function hasVerticalText(page: BoxPage, text: string): boolean {
  const columns = new Map<number, BoxWord[]>()
  for (const w of page.words) {
    if ([...w.text].length !== 1) continue
    const key = Math.round(w.x / (page.width * 0.005))
    columns.set(key, [...(columns.get(key) ?? []), w])
  }
  return [...columns.values()].some((ws) =>
    ws
      .sort((a, b) => a.y - b.y)
      .map((w) => w.text)
      .join('')
      .includes(text),
  )
}

// 表のすべての行に、メニュー名と大きさを付ける。名前の分からない行は skipped に入れる（ログ用）
export function parseSizedTable(pages: BoxPage[], opts: GridOptions): { rows: GridRow[]; skipped: string[] } {
  const out: GridRow[] = []
  const skipped: string[] = []
  pages.forEach((page, pageIndex) => {
    const read = readPage(page, opts)
    if (!read) return
    const { rows, free } = read
    const gaps = rows
      .slice(1)
      .map((r, i) => r.y - rows[i].y)
      .sort((a, b) => a - b)
    const spacing = gaps[Math.floor(gaps.length / 2)] ?? page.height * 0.01
    // 大きさの並びで、同じメニューの行をまとめる
    const groups: DataRow[][] = []
    let prev: { family: string; rank: number; y: number } | null = null
    for (const row of rows) {
      const r = sizeRank(row.size)
      const same = r && prev && r.family === prev.family && r.rank > prev.rank && row.y - prev.y <= spacing * 2.2
      if (same) groups.at(-1)!.push(row)
      else groups.push([row])
      prev = r ? { ...r, y: row.y } : null
    }
    const used = new Set<Line>()
    for (const group of groups) {
      const top = group[0].y - spacing * 0.75
      const bottom = group.at(-1)!.y + spacing * 0.75
      // メニュー名：まとめた行の上下の中にある名前のうち、いちばん上のもの
      const candidates = [
        ...group.filter((r) => r.name).map((r) => ({ y: r.y, name: r.name, line: null as Line | null })),
        ...free.filter((l) => !used.has(l) && l.y >= top && l.y <= bottom).map((l) => ({ y: l.y, name: l.name, line: l as Line | null })),
      ].sort((a, b) => a.y - b.y)
      const menu = candidates[0]
      if (!menu) {
        skipped.push(`p${pageIndex + 1} y${Math.round(group[0].y)}: ${group.map((r) => r.size || '（大きさなし）').join('・')}`)
        continue
      }
      if (menu.line) used.add(menu.line)
      for (const row of group) {
        const size = row.size || null
        const grams = size ? unitGrams(size) : null
        const showSize = size && (sizeRank(size) || isUnit(size))
        out.push({
          name: showSize ? `${menu.name}（${size}）` : menu.name,
          menu: menu.name,
          size,
          values: row.values,
          ...(grams ? { grams } : {}),
          page: pageIndex + 1,
        })
      }
    }
  })
  return { rows: out, skipped }
}
