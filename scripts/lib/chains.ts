// 外食チェーンの公式サイトの栄養成分の一覧（ページの表・PDF）から、メニューの名前と栄養成分を読み取る（scripts/fetch-chains.ts）。
// 保存するのは、メニューの名前・1食の量（書かれていれば）・栄養成分の数値・出典URL・取得日だけ（写真・説明文は使わない）
import { NUTRIENT_KEYS, type NutrientKey, type Nutrients, type Product } from '../../src/domain/types'
import { hasVerticalText, parseBbox, parseSizedTable, type GridColumns, type GridOptions, type GridRow } from './pdfGrid'

export type ChainId = 'mcdonalds' | 'mos' | 'misterdonut' | 'matsuya' | 'cocoichi' | 'yoshinoya' | 'sukiya'

// name：アプリに出す名前（ブランド名）。list：栄養成分の一覧のページ（PDF のときは、PDF を探すページ）
export const CHAINS = {
  mcdonalds: { name: 'マクドナルド', site: 'https://www.mcdonalds.co.jp/', list: 'https://www.mcdonalds.co.jp/quality/allergy_Nutrition/nutrient/' },
  mos: { name: 'モスバーガー', site: 'https://www.mos.jp/', list: 'https://www.mos.jp/menu/nutrition/' },
  misterdonut: { name: 'ミスタードーナツ', site: 'https://www.misterdonut.jp/', list: 'https://www.misterdonut.jp/m_menu/eiyou/' },
  matsuya: { name: '松屋', site: 'https://www.matsuyafoods.co.jp/matsuya/', list: 'https://www.matsuyafoods.co.jp/matsuya/safety/allergen.html' },
  cocoichi: { name: 'CoCo壱番屋', site: 'https://www.ichibanya.co.jp/', list: 'https://www.ichibanya.co.jp/menu/' },
  // 吉野家・すき家は、一覧の PDF のアドレスが決まっている
  yoshinoya: { name: '吉野家', site: 'https://www.yoshinoya.com/', list: 'https://www.yoshinoya.com/pdf/allergy/' },
  sukiya: { name: 'すき家', site: 'https://www.sukiya.jp/', list: 'https://images.zensho.co.jp/materials/sukiya/allergen/nutrition.pdf' },
} as const satisfies Record<ChainId, { name: string; site: string; list: string }>

// 1食あたりの表示（書かれていない成分は入れない）
export type ChainLabel = Partial<Record<NutrientKey, number>> & { energyKcal: number; protein: number; fat: number; carb: number; salt: number }

export type ChainItem = {
  chain: ChainId
  name: string
  category: string // アプリのカテゴリ（bento・sandwich・side・dessert・drink・seasoning など）
  url: string // 出典（一覧のページか PDF）
  label: ChainLabel
  grams?: number // 1食の重さ（書かれていれば）
  fetchedAt: string
}

const toNumber = (s: string): number | null => {
  const t = s.replace(/,/g, '').trim()
  if (t === '' || t === '-' || t === '－' || t === '―') return null
  const n = Number(t)
  return Number.isFinite(n) ? n : null
}

const decode = (s: string) =>
  s
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim()

// 名前のうしろの登録商標の印などを外す（「えびフィレオ®」→「えびフィレオ」）
export const cleanName = (s: string) =>
  s
    .replace(/[®™©]|&reg;|＆reg;|®︎/g, '')
    .replace(/[︎️]/g, '')
    .replace(/[\s\u3000]+/g, ' ')
    .trim()

// ---- マクドナルド：ページの表（栄養情報一覧） ----
// 列：エネルギー kcal・たんぱく質・脂質・飽和脂肪酸・炭水化物・糖類・食塩相当量（g）・備考。1食当たり
const MCD_KIND: Record<string, string> = { バーガー: 'sandwich', サイド: 'side', ドリンク: 'drink', バリスタ: 'drink' }
// サイド・マックカフェの中の甘いもの（バーガーの表の朝マフィン・ホットケーキは、バーガーのまま）
const SWEETS = /フルーリー|ソフトツイスト|サンデー|(?<!ス)(?<!シチュー)パイ|マカロン|ケーキ|スコーン|クッキー|マフィン|ワッフル|ドーナツ|プリン|ゼリー/
const mcdCategory = (kind: string, name: string) =>
  kind !== 'バーガー' && SWEETS.test(name) && !/ドリンク|ラテ|シェイク|フラッペ|スムージー/.test(name) ? 'dessert' : (MCD_KIND[kind] ?? 'side')

export function parseMcdonalds(html: string, fetchedAt: string): ChainItem[] {
  const items: ChainItem[] = []
  for (const row of html.matchAll(/<tr[^>]*data-kind='([^']+)'[^>]*>([\s\S]*?)<\/tr>/g)) {
    const [, kind, body] = row
    const name = body.match(/<a [^>]*>([\s\S]*?)<\/a>/)
    const cells = [...body.matchAll(/<td(?: [^>]*)?>([\s\S]*?)<\/td>/g)].map((m) => decode(m[1]))
    // アレルギーの表（○ の並び）は数字でないので、ここで外れる
    const [energyKcal, protein, fat, satFat, carb, , salt] = cells.slice(1, 8).map(toNumber)
    if (!name || energyKcal === null || protein === null || fat === null || carb === null || salt === null) continue
    items.push({
      chain: 'mcdonalds',
      name: cleanName(decode(name[1])),
      category: mcdCategory(kind, cleanName(decode(name[1]))),
      url: CHAINS.mcdonalds.list,
      label: { energyKcal, protein, fat, carb, salt, ...(satFat !== null && satFat !== undefined ? { satFat } : {}) },
      fetchedAt,
    })
  }
  return items
}

// ---- PDF の表（pdftotext -layout で文字にしたもの） ----
// 1行が「名前 数字 数字 …」の形。columns は数字の並び（null の列は読まない）。
// 数字のない行は、見出し（区分）か、前の行の名前の続き・注意書き
const NUMBER = String.raw`-?\d{1,3}(?:,\d{3})*(?:\.\d+)?|-?\d+(?:\.\d+)?`

export type PdfColumns = (NutrientKey | 'grams' | null)[]

export type PdfRow = { name: string; values: Partial<Record<NutrientKey | 'grams', number>>; section: string; line: number }

export function parsePdfRows(text: string, columns: PdfColumns): PdfRow[] {
  const rows: PdfRow[] = []
  const n = columns.length
  const pattern = new RegExp(String.raw`^\s*(\S.*?)\s{2,}((?:(?:${NUMBER})\s+){${n - 1}}(?:${NUMBER}))(?=\s|$)`)
  let section = ''
  let lastName = ''
  text.split('\n').forEach((line, index) => {
    const m = line.match(pattern)
    if (!m) {
      const t = line.trim()
      if (!t || /^[※＊*]/.test(t)) return
      // 数字のない短い行は見出し（▼ドーナツ・【ハンバーガー】・トッピング など）。
      // 印のない行は、次の注意書きの行（＊… 数字）の名前にもなる
      if (!/\d/.test(t.replace(/[（(][^）)]*[）)]/g, '')) && t.length <= 30) {
        section = t.replace(/^[▼■●◆【\s]+|[】\s]+$/g, '')
        lastName = /^[▼■●◆【]/.test(t) ? '' : t
      } else if (!/\s{2,}/.test(t)) lastName = t
      return
    }
    let name = m[1].trim()
    // 「＊ポークソース、…の場合 1,255 …」のように、注意書きの行に数字があるときは、前の行の名前
    if (/^[※＊*]/.test(name)) name = lastName
    if (!name) return
    const values: PdfRow['values'] = {}
    m[2]
      .trim()
      .split(/\s+/)
      .forEach((s, i) => {
        const key = columns[i]
        const v = toNumber(s)
        if (key && v !== null) values[key] = v
      })
    // 表の左はしの縦書きの見出し（「牛／め／し」「サ／イ／ド」）が、1字ずつ名前の前に付くことがあるので外す
    name = name.replace(/^\S[ \u3000]+(?=\S)/u, '')
    rows.push({ name: cleanName(name), values, section, line: index })
    lastName = ''
  })
  return rows
}

const hasLabel = (v: PdfRow['values']): v is PdfRow['values'] & ChainLabel =>
  ['energyKcal', 'protein', 'fat', 'carb', 'salt'].every((k) => typeof v[k as NutrientKey] === 'number')

function rowsToItems(chain: ChainId, rows: PdfRow[], url: string, fetchedAt: string, category: (row: PdfRow) => string | null, rename = (row: PdfRow) => row.name): ChainItem[] {
  const items: ChainItem[] = []
  for (const row of rows) {
    const { grams, ...label } = row.values
    if (!hasLabel(label)) continue
    const c = category(row)
    if (c === null) continue
    items.push({ chain, name: rename(row), category: c, url, label, ...(grams ? { grams } : {}), fetchedAt })
  }
  return items
}

// 名前・見出しの言葉からカテゴリを決める（先に当たったもの）
const byWords = (rules: [RegExp, string][], fallback: string) => (text: string) => rules.find(([re]) => re.test(text))?.[1] ?? fallback

const DRINK = /コーヒー|珈琲|カフェ|ラテ|ティー|ティ$|ティ |紅茶|ジュース|ドリンク|シェイク|スムージー|ソーダ|コーラ|ジンジャー|ミルク$|ウーロン|烏龍|茶$|ラッシー|エード|ココア|ビール|ハイボール|サワー/

// モスバーガー：重量・エネルギー・たんぱく質・脂質・炭水化物・ナトリウム・カリウム・カルシウム・リン・鉄・ビタミンA・B1・B2・ナイアシン・C・D・E・コレステロール・食物繊維・食塩相当量。
// ナイアシンはナイアシン当量でないので入れない
export const MOS_COLUMNS: PdfColumns = [
  'grams',
  'energyKcal',
  'protein',
  'fat',
  'carb',
  null,
  'potassium',
  'calcium',
  null,
  'iron',
  'vitaminA',
  'vitaminB1',
  'vitaminB2',
  null,
  'vitaminC',
  'vitaminD',
  'vitaminE',
  null,
  'fiber',
  'salt',
]
const mosCategory = byWords(
  [
    [/ドリンク|コーヒー|ティー|ジュース|シェイク|カフェ/, 'drink'],
    [/デザート|スイーツ|ソフト|パフェ|ケーキ/, 'dessert'],
    [/サイド|ポテト|ナゲット|チキン|スープ|サラダ|ソース|ドレッシング/, 'side'],
  ],
  'sandwich',
)
export const parseMos = (text: string, url: string, fetchedAt: string) =>
  rowsToItems('mos', parsePdfRows(text, MOS_COLUMNS), url, fetchedAt, (row) => (DRINK.test(row.name) ? 'drink' : mosCategory(row.section)))

// ミスタードーナツ・松屋・CoCo壱番屋：エネルギー・たんぱく質・脂質・炭水化物・食塩相当量
export const BASIC_COLUMNS: PdfColumns = ['energyKcal', 'protein', 'fat', 'carb', 'salt']

const misdoCategory = byWords(
  [
    [/飲茶|ゴハン|チャーハン|麺|そば|スープ/, 'noodle'],
    [/コーヒー|カフェ|ティ(?!ック)|ドリンク|ジュース|ラテ|ココア|ミルク|スムージー|ソーダ/, 'drink'],
  ],
  'dessert',
)
export const parseMisterdonut = (text: string, url: string, fetchedAt: string) =>
  rowsToItems('misterdonut', parsePdfRows(text, BASIC_COLUMNS), url, fetchedAt, (row) =>
    /チャーハン|ゴハン/.test(row.name) ? 'bento' : /スープ/.test(row.name) ? 'side' : misdoCategory(row.section),
  )

const matsuyaCategory = byWords(
  [
    [/みそ汁|豚汁|生野菜|お新香|キムチ|玉子|納豆|サラダ|小鉢|冷奴|とろろ|のり|ごはん単品|ライス$/, 'side'],
    [/ドリンク|ビール|コーラ|茶$/, 'drink'],
  ],
  'bento',
)
export const parseMatsuya = (text: string, url: string, fetchedAt: string) =>
  rowsToItems('matsuya', parsePdfRows(text, BASIC_COLUMNS), url, fetchedAt, (row) => matsuyaCategory(row.name))

const cocoCategory = (row: PdfRow): string => {
  if (/ドレッシング|ソース|スパイス|卓上|福神漬|らっきょう/.test(row.name)) return 'seasoning'
  if (DRINK.test(row.name)) return 'drink'
  if (/デザート|アイス|ジェラート/.test(row.section + row.name)) return 'dessert'
  if (/トッピング/.test(row.section + row.name) || /サラダ|スープ|ナン|ライス$/.test(row.name)) return 'side'
  return 'bento'
}
export const parseCocoichi = (text: string, url: string, fetchedAt: string) =>
  rowsToItems('cocoichi', parsePdfRows(text, BASIC_COLUMNS), url, fetchedAt, cocoCategory, (row) =>
    // トッピングの見出しの下の「やさい」「納豆」などは、トッピングと分かるようにする
    /トッピング/.test(row.section) && !/トッピング/.test(row.name) ? `（トッピング）${row.name}` : row.name.replace(/^【トッピング】/, '（トッピング）'),
  )

// ---- 吉野家・すき家：1つのメニュー名に、大きさ（並盛・大盛…）の行がいくつも付く表（scripts/lib/pdfGrid.ts で読む） ----
// 列はどちらも、エネルギー・たんぱく質・脂質・炭水化物・食塩相当量（1食当たり）
const GRID_BASIC: GridColumns = ['energyKcal', 'protein', 'fat', 'carb', 'salt']

function gridToItems(chain: ChainId, rows: GridRow[], url: string, fetchedAt: string, category: (row: GridRow) => string): ChainItem[] {
  const items: ChainItem[] = []
  for (const row of rows) {
    if (!hasLabel(row.values)) continue
    const name = cleanName(row.name)
    items.push({ chain, name, category: category({ ...row, menu: cleanName(row.menu) }), url, label: row.values, ...(row.grams ? { grams: row.grams } : {}), fetchedAt })
  }
  return items
}

// 丼・定食などの食事、つけあわせ、調味料、飲み物。決まらないものは、つけあわせ
const GYUDON_SEASONING = /(ソース|ドレッシング|マヨネーズ)$|しょうゆ|からし|山椒|七味|紅生姜|ケチャップ|パック酢|パックラー油|ふりかけ|だれ$|オイル$|ガムシロップ|シュガー|フレッシュ/
const GYUDON_MEAL = /丼|皿|重|定食|膳|朝食|カレー(?!ルー)|ハヤシ|鍋|チゲ|油そば|らーめん|ファミリーパック|Wセット|うな牛|お子様(?!ジュース)/
const gyudonCategory = (row: GridRow): string => {
  const name = row.menu
  if (/ゼリー$|ゼリー（/.test(name)) return 'dessert'
  // コーヒーフレッシュ・ガムシロップは、飲み物でなく調味料
  if (GYUDON_SEASONING.test(name)) return 'seasoning'
  if (DRINK.test(name) || /すきすきセット|ジュース|コーラ|カルピス|ファンタ|ミニッツメイド|ココア|シェイク|ラテ|茶$|煌/.test(name)) return 'drink'
  return GYUDON_MEAL.test(name) ? 'bento' : 'side'
}

// 吉野家：日本語・英語・中国語・韓国語の表がある（日本語の表だけ読む。pdfGrid.ts）。地域限定メニューのページは入れない
export const YOSHINOYA_GRID: GridOptions = { columns: GRID_BASIC, nameX: 0.074, sizeX: 0.218, dropSingle: true }
export function parseYoshinoya(bbox: string, url: string, fetchedAt: string): ChainItem[] {
  const pages = parseBbox(bbox).filter((p) => !hasVerticalText(p, '地域限定'))
  return gridToItems('yoshinoya', parseSizedTable(pages, YOSHINOYA_GRID).rows, url, fetchedAt, gyudonCategory)
}

// すき家：左はしのカテゴリーの列は読まない
export const SUKIYA_GRID: GridOptions = { columns: GRID_BASIC, nameX: 0.16, sizeX: 0.345 }
export const parseSukiya = (bbox: string, url: string, fetchedAt: string): ChainItem[] =>
  gridToItems('sukiya', parseSizedTable(parseBbox(bbox), SUKIYA_GRID).rows, url, fetchedAt, gyudonCategory)

// 同じ名前のもの（地域・店ごとの表で重なるもの）は、はじめのものだけ
export function uniqueItems(items: ChainItem[]): ChainItem[] {
  const seen = new Set<string>()
  return items.filter((i) => !seen.has(i.name) && Boolean(seen.add(i.name)))
}

// 商品番号：チェーンと名前から作る（毎月取り直しても同じ番号になる。最近見た食品・お気に入りが続けて使えるように）
export function chainCode(name: string): string {
  let h = 0x811c9dc5
  for (const c of name) {
    h ^= c.codePointAt(0)!
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(36)
}

// アプリの市販品の形にする。jan は「chain-<チェーン>-<番号>」（市販品の「お店」の分け方は「外食チェーン」）。値は1食あたり
export function toChainProduct(item: ChainItem): Product {
  const nutrients = {} as Nutrients
  for (const k of NUTRIENT_KEYS) nutrients[k] = null
  Object.assign(nutrients, item.label)
  // お酒のメニューは入れていないので、アルコールは 0
  nutrients.alcohol = 0
  return {
    jan: `chain-${item.chain}-${chainCode(item.name)}`,
    name: item.name,
    brand: CHAINS[item.chain].name,
    category: item.category,
    basis: 'serving',
    // 重さが書かれていれば「1食（211.2g）」。なければ画面では「1食」
    ...(item.grams ? { servingLabel: `1食（${item.grams}g）` } : {}),
    nutrients,
    source: { name: CHAINS[item.chain].name, url: item.url, fetchedAt: item.fetchedAt },
  }
}
