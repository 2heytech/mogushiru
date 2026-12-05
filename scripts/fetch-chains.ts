// 使い方: npx tsx scripts/fetch-chains.ts [mcdonalds|mos|misterdonut|matsuya|cocoichi|yoshinoya|sukiya ...]
// 外食チェーンの公式サイトにある栄養成分の一覧（ページの表・PDF）から、メニューの名前と栄養成分を読み取り、data/raw/chains/<チェーン>.json に書き出す。
// PDF は pdftotext（poppler-utils）で文字にする（吉野家・すき家は、単語ごとの位置 -bbox）。メニューの入れ替わりがあるので、月に1回の取り直しを想定（scripts/fetch-stores.ts と同じ）
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CHAINS, parseCocoichi, parseMatsuya, parseMcdonalds, parseMisterdonut, parseMos, parseSukiya, parseYoshinoya, uniqueItems, type ChainId, type ChainItem } from './lib/chains'

const USER_AGENT = 'Mozilla/5.0 (compatible; MogushiruBot/0.1; +https://github.com/2heytech/mogushiru)'
const WAIT_MS = 1000 // 1秒に1回まで
const fetchedAt = new Date().toISOString().slice(0, 10)
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const work = mkdtempSync(join(tmpdir(), 'chains-'))

async function get(url: string): Promise<Response> {
  await sleep(WAIT_MS)
  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT } })
  if (!res.ok) throw new Error(`${url}: ${res.status}`)
  return res
}

const html = async (url: string) => (await get(url)).text()

// PDF を取って、表の形のまま文字にする
async function pdfText(url: string): Promise<string> {
  const file = join(work, 'list.pdf')
  writeFileSync(file, Buffer.from(await (await get(url)).arrayBuffer()))
  return execFileSync('pdftotext', ['-layout', file, '-'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
}

// PDF を取って、単語ごとの位置（HTML）にする
async function pdfBbox(url: string): Promise<string> {
  const file = join(work, 'grid.pdf')
  writeFileSync(file, Buffer.from(await (await get(url)).arrayBuffer()))
  return execFileSync('pdftotext', ['-bbox', file, '-'], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] })
}

// 一覧のページにある PDF のリンク（pattern に合う最初のもの）
async function pdfLink(page: string, pattern: RegExp): Promise<string> {
  const text = await html(page)
  const href = [...text.matchAll(/href="([^"]+\.pdf)"/g)].map((m) => m[1]).find((h) => pattern.test(h))
  if (!href) throw new Error(`${page}: 栄養成分の PDF が見つかりません`)
  return new URL(href, page).toString()
}

const FETCH: Record<ChainId, () => Promise<ChainItem[]>> = {
  mcdonalds: async () => parseMcdonalds(await html(CHAINS.mcdonalds.list), fetchedAt),
  mos: async () => {
    const url = await pdfLink(CHAINS.mos.list, /nutrition\.pdf$/)
    return parseMos(await pdfText(url), url, fetchedAt)
  },
  misterdonut: async () => {
    const url = await pdfLink(CHAINS.misterdonut.list, /eiyou\.pdf$/)
    return parseMisterdonut(await pdfText(url), url, fetchedAt)
  },
  // ふつうの店の表（PA・SA 店などの表は使わない）
  matsuya: async () => {
    const url = await pdfLink(CHAINS.matsuya.list, /nutritional_matsuya\.pdf$/)
    return parseMatsuya(await pdfText(url), url, fetchedAt)
  },
  cocoichi: async () => {
    const url = await pdfLink(CHAINS.cocoichi.list, /nutrition\.pdf$/)
    return parseCocoichi(await pdfText(url), url, fetchedAt)
  },
  yoshinoya: async () => parseYoshinoya(await pdfBbox(CHAINS.yoshinoya.list), CHAINS.yoshinoya.list, fetchedAt),
  sukiya: async () => parseSukiya(await pdfBbox(CHAINS.sukiya.list), CHAINS.sukiya.list, fetchedAt),
}

const args = process.argv.slice(2).filter((a): a is ChainId => a in CHAINS)
const targets = args.length ? args : (Object.keys(CHAINS) as ChainId[])
mkdirSync('data/raw/chains', { recursive: true })
for (const chain of targets) {
  const items = uniqueItems(await FETCH[chain]())
  // 読み取れた数が少なすぎるときは、表の形が変わったとみなして、前のデータを残す
  if (items.length < 20) {
    console.warn(`${CHAINS[chain].name}: ${items.length}品しか読めませんでした。表の形が変わったかもしれないので、前のデータのままにします`)
    continue
  }
  writeFileSync(`data/raw/chains/${chain}.json`, JSON.stringify({ fetchedAt, items }, null, 1) + '\n')
  console.log(`${CHAINS[chain].name}: ${items.length}品`)
}
