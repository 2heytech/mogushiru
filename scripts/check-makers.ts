// 使い方: npx tsx scripts/check-makers.ts [取ったページを保存するフォルダ]
// data/makers/*.json の商品ページを取り直し、記録したエネルギーの値がまだページに載っているかを確かめる
// （リニューアルや終売でページが変わった商品を見つけ、表示を見直すため）
// 値をあとから読み込むページ（山崎製パン）は、ここでは見つからないと出るのでブラウザで確かめる
// パッケージ画像から読んだ商品（丸美屋）はページに文字の値がないので、ページがまだあることだけを確かめる
// 自動取得を拒否するサイトの商品（サントリー・アサヒ・ケロッグ・ハーゲンダッツ。note に「ブラウザで取得」）はここでは取り直せないので、件数だけ出してブラウザで確かめる
// 約9,000ページで数時間かかるので、サイトごとに並べて取り（1サイト1秒に1回）、フォルダを指定すると取ったページを保存して、
// 途中で止まっても同じフォルダで動かし直せば続きから取る。混んでいる（429・5xx）ときは間をあけて取り直す（SLOW=2 などで間をのばせる）。
// 3ページ続けて取れないサイト（メンテナンス中など）は残りを取りに行かず「取得できない」と出すので、あとで同じフォルダで動かし直す
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { readMakerLabels } from './lib/makers'

const USER_AGENT = 'Mozilla/5.0 (compatible; MogushiruBot/0.1; +https://github.com/2heytech/mogushiru)'
const WAIT_MS = 1000
const SLOW = Number(process.env.SLOW ?? 1) || 1
const RETRY_WAITS_MS = [5_000, 20_000, 60_000].map((ms) => ms * SLOW)
const GIVE_UP_AFTER = 3
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

const cache = process.argv[2]
if (cache) mkdirSync(cache, { recursive: true })

type Page = { status: number; text: string } | { error: string }

// 一時的なつまずき（混雑・サーバーの不調）。保存せず、次に動かしたときにもう一度取る
const isTemporary = (status: number) => status === 429 || status >= 500

async function getPage(url: string, wait: () => Promise<void>): Promise<Page> {
  const path = cache ? join(cache, url.replace(/^https?:\/\//, '').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 200) + '.json') : ''
  if (path && existsSync(path)) return JSON.parse(readFileSync(path, 'utf8')) as Page
  let page: Page = { error: '' }
  for (let attempt = 0; attempt <= RETRY_WAITS_MS.length; attempt++) {
    if (attempt > 0) await sleep(RETRY_WAITS_MS[attempt - 1])
    await wait()
    try {
      const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT } })
      // 全角の数字・単位（「３１２ｋｃａｌ」）もそろえて探す
      page = { status: res.status, text: (await res.text()).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').normalize('NFKC') }
      if (!isTemporary(res.status)) break
    } catch (e) {
      page = { error: (e as Error).message }
    }
  }
  if (path && 'status' in page && !isTemporary(page.status)) writeFileSync(path, JSON.stringify(page))
  return page
}

const all = readMakerLabels()
const browserOnly = all.filter((item) => /ブラウザで取得/.test(item.note ?? ''))
const items = all.filter((item) => !browserOnly.includes(item))
// 一覧表のページなど、同じページの商品はまとめて1回だけ取り直す
const byUrl = new Map<string, typeof items>()
for (const item of items) byUrl.set(item.url.split('#')[0], [...(byUrl.get(item.url.split('#')[0]) ?? []), item])
// サイトごとに分けて、サイトどうしは並べて取る
const byHost = new Map<string, string[]>()
for (const url of byUrl.keys()) {
  const host = new URL(url).host
  byHost.set(host, [...(byHost.get(host) ?? []), url])
}

const problems = new Map<(typeof items)[number], string>()
let done = 0
await Promise.all(
  [...byHost.values()].map(async (urls) => {
    let last = 0
    const wait = async () => {
      await sleep(Math.max(0, last + WAIT_MS - Date.now()))
      last = Date.now()
    }
    // メンテナンス中などで続けて取れないサイトは、残りのページを取りに行かない（1ページに1分半ほど待つので、何百ページもあると半日かかる）
    let failedInRow = 0
    let lastFailure = ''
    for (const url of urls) {
      const page: Page = failedInRow >= GIVE_UP_AFTER ? { error: `${lastFailure}。同じサイトで${GIVE_UP_AFTER}ページ続けて取れなかったので取りに行っていない` } : await getPage(url, wait)
      const temporary = 'error' in page || isTemporary(page.status)
      if (temporary && failedInRow < GIVE_UP_AFTER) lastFailure = 'error' in page ? page.error : `HTTP ${page.status}`
      failedInRow = temporary ? failedInRow + 1 : 0
      for (const item of byUrl.get(url) ?? []) {
        if ('error' in page) {
          problems.set(item, `取得できない（${page.error}）`)
          continue
        }
        const ok = page.status >= 200 && page.status < 300
        if (/パッケージ画像.*から読取/.test(item.note ?? '')) {
          if (!ok) problems.set(item, `HTTP ${page.status}`)
          continue
        }
        // 「350kcal」のほか、表の見出しが「エネルギー(kcal)」で値が別のセルにある形も探す
        const value = String(item.energyKcal).replace('.', '\\.')
        const found =
          new RegExp(`(^|[^0-9.])${value}\\s*kcal`, 'i').test(page.text) ||
          (/kcal/i.test(page.text) && new RegExp(`(エネルギー|熱量)[\\s\\S]{0,400}(^|[^0-9.])${value}($|[^0-9.])`).test(page.text))
        if (!ok || !found) problems.set(item, ok ? 'エネルギーの値が見つからない' : `HTTP ${page.status}`)
      }
      if (++done % 500 === 0) console.error(`${done}/${byUrl.size}ページ`)
    }
  }),
)
// 出す順は data/makers の並びのまま
const changed = items.filter((item) => problems.has(item)).map((item) => `${item.jan} ${item.name}: ${problems.get(item)}（${item.url}）`)
console.log(changed.length ? `見直しが必要 ${changed.length}品:\n${changed.join('\n')}` : `${items.length}品すべて、ページの値は変わっていません`)
if (browserOnly.length) console.log(`ブラウザで確かめる品（自動取得を拒否するサイト）: ${browserOnly.length}品`)
