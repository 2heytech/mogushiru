import { looseKey } from './fuzzy'
import { looseRanker, normalizeForSearch, normalizeReading, normalizeWithMap, splitRanker, typoRanker } from './search'

// 「食品を調べる」の名前でさがすときの、言葉の読み方と一致の度合い。
// 料理を選ぶ画面の検索（search.ts の rankAcross）より広くさがす：
// - 空白で区切った言葉は、すべてに一致するものをさがす（「カレー レトルト」）
// - ふだんの言い方（しゃけ・シーチキン・お米 など）は、データの名前に読みかえてさがす
// - 画面に出る名前の一致を、読みがなや成分表の名前だけの一致より先にする

// 別の呼び名（入れた言葉 → いっしょにさがす言葉）。
// 食材の読み（foods.json の kana）にも別名は入っているが、料理・市販品にも効かせたいもの、成分表の名前とちがう言い方を足す
const SYNONYMS: Record<string, string[]> = {
  しゃけ: ['鮭'],
  シーチキン: ['ツナ缶', 'ツナマヨ'],
  オリーブオイル: ['オリーブ油'],
  ごまオイル: ['ごま油'],
  ポテチ: ['ポテトチップス'],
  米: ['ごはん'],
  お米: ['ごはん'],
  こめ: ['ごはん'],
  白ごはん: ['ごはん'],
  玉子: ['卵'],
  玉子焼き: ['卵焼き'],
  挽肉: ['ひき肉'],
  挽き肉: ['ひき肉'],
  ミンチ: ['ひき肉'],
  ウィンナー: ['ウインナー'],
  アボガド: ['アボカド'],
  スパゲティ: ['スパゲッティ'],
  スパゲティー: ['スパゲッティ'],
  スパゲッティー: ['スパゲッティ'],
  パスタ: ['スパゲッティ'],
  おむすび: ['おにぎり'],
  珈琲: ['コーヒー'],
  カップ麺: ['カップラーメン', 'カップヌードル'],
  カップめん: ['カップラーメン', 'カップヌードル'],
  味噌汁: ['みそ汁'],
  お味噌汁: ['みそ汁'],
  おみそ汁: ['みそ汁'],
  豚汁: ['とん汁'],
  唐揚げ: ['から揚げ'],
  からあげ: ['から揚げ'],
  // 店の呼び名（市販品のブランド名に読みかえる）
  ファミマ: ['ファミリーマート'],
  セブンイレブン: ['セブン-イレブン'],
  セブイレ: ['セブン-イレブン'],
  // 外食チェーンの呼び名（2026-12）
  マック: ['マクドナルド'],
  マクド: ['マクドナルド'],
  モス: ['モスバーガー'],
  ミスド: ['ミスタードーナツ'],
  ココイチ: ['CoCo壱番屋'],
  ココ壱: ['CoCo壱番屋'],
  吉牛: ['吉野家'],
  // 英語で入れたとき（ローマ字で読める言葉は fuzzy.ts の romajiToKana で読む）
  curry: ['カレー'],
  chicken: ['チキン', '鶏肉'],
  egg: ['卵'],
  eggs: ['卵'],
  rice: ['ごはん'],
  milk: ['牛乳'],
  beef: ['牛肉'],
  pork: ['豚肉'],
  salmon: ['鮭'],
  tuna: ['ツナ'],
  cheese: ['チーズ'],
  bread: ['パン'],
  coffee: ['コーヒー'],
  tea: ['お茶', '紅茶'],
  beer: ['ビール'],
  wine: ['ワイン'],
  protein: ['プロテイン'],
  yogurt: ['ヨーグルト'],
  yoghurt: ['ヨーグルト'],
  apple: ['りんご'],
  potato: ['じゃがいも'],
  pizza: ['ピザ'],
  sandwich: ['サンドイッチ'],
  hamburger: ['ハンバーガー'],
  burger: ['バーガー'],
  oatmeal: ['オートミール'],
  avocado: ['アボカド'],
  broccoli: ['ブロッコリー'],
  spinach: ['ほうれん草'],
  chocolate: ['チョコレート'],
  icecream: ['アイス'],
  juice: ['ジュース'],
  orange: ['オレンジ'],
  strawberry: ['いちご'],
  cabbage: ['キャベツ'],
  onion: ['玉ねぎ'],
  carrot: ['にんじん'],
  soup: ['スープ'],
  steak: ['ステーキ'],
  sausage: ['ソーセージ'],
  bacon: ['ベーコン'],
  ham: ['ハム'],
  shrimp: ['えび'],
  noodle: ['めん'],
  noodles: ['めん'],
  kimchi: ['キムチ'],
  kimuchi: ['キムチ'],
}

const SYNONYM_MAP = new Map(Object.entries(SYNONYMS).map(([word, others]) => [normalizeForSearch(word), others]))

// 別の呼び名（入れた言葉は入れない）
export const synonymsOf = (word: string): string[] => SYNONYM_MAP.get(normalizeForSearch(word)) ?? []

// plain：書いたままの字でくらべる。reading：漢字の言葉をひらがなにそろえてくらべる（「鶏胸肉」「とりむね肉」で「鶏むね肉」）
type Rank = ReturnType<typeof splitRanker>

export type LookupQuery = {
  // 空白で区切った言葉ごとの、入れた言葉と別の呼び名（どれかに一致すればよい）。言葉はすべてに一致するものをさがす
  tokens: Rank[][]
  // 短い言葉をカタカナ・漢字で入れたとき、その字のまま（null なら確かめない）。下の「弱い一致」を見分けるのに使う
  strict: string | null
  // 打ちまちがいを許してさがすとき（near・typo）。メーカー・店の名前とはくらべない（「はんばーく」で、メーカーの「はくばく」の商品を出さない）
  typo?: boolean
}

// 一致の度合い（小さいほど良い）：
// 0 語と完全一致 / 1 語の先頭が一致 / 2 画面に出る名前の途中に含まれる /
// 3 名前の漢字をひらがなにそろえると途中に含まれる（「にく」で鶏むね肉） /
// 4 画面に出ない読みがな・別名・成分表の名前の途中にだけ含まれる（「しか」で脱脂加糖＝だっしかとう）
export const RANK_PREFIX = 1
export const RANK_READING_ONLY = 3
export const RANK_HIDDEN_ONLY = 4

// weak：短い言葉をカタカナ・漢字で入れたのに、画面に出る名前にはその字が入っていない一致。
// 「ツナ」で小松菜（こまつな）、「ツナ」でもつ鍋（もつなべ）のように、読みがなの途中にたまたま入っているだけのことが多いので、
// ほかに先頭からの一致があれば出さない（lookupCards.ts の searchLookup）
export type LookupMatch = { rank: number; weak: boolean }

const SEPARATOR = /[\s　、,，]+/

// 食品の名前ではない言葉（「鹿肉 カロリー」「牛肉 栄養」のように、検索サイトと同じ入れ方をする人がいる）。
// ほかに言葉があるときだけ読みとばす（「カロリー」だけならそのままさがす）
const NOISE = new Set(['栄養', '栄養素', '栄養価', '栄養成分', '成分', 'カロリー', 'かろりー', 'kcal', '比較', 'くらべる'].map((w) => normalizeForSearch(w)))
// 空白なしで後ろに付けたとき（「鹿肉の栄養」「鹿肉カロリー」）。そのままでは何も見つからないときにだけ外す（withoutNoiseSuffix）
const NOISE_SUFFIX = /(?:の)?(?:栄養素|栄養価|栄養成分|栄養|成分|カロリー)$/

// さがす言葉を空白などで区切る。食品の名前ではない言葉は、ほかに言葉があれば読みとばす
function queryWords(query: string): string[] {
  const words = query.split(SEPARATOR).filter((w) => normalizeForSearch(w))
  const named = words.filter((w) => !NOISE.has(normalizeForSearch(w)))
  return named.length > 0 ? named : words
}

// 1語の後ろに付いた「の栄養」「カロリー」などを外した言葉（外すものがない・外すと何も残らないときは null）
export function withoutNoiseSuffix(query: string): string | null {
  const words = queryWords(query)
  if (words.length !== 1) return null
  const rest = words[0].replace(NOISE_SUFFIX, '')
  return rest !== words[0] && normalizeForSearch(rest) ? rest : null
}
// カタカナ・漢字
const KATAKANA_OR_KANJI = /[ァ-ヺ㐀-鿿々]/
const STRICT_LENGTH = 2

// 字の種類（ひらがな・カタカナ）は変えずに、全角半角・大文字小文字・空白だけをそろえる
const sameScript = (s: string) => s.normalize('NFKC').toLowerCase().replace(/\s+/g, '')

// くらべ方：exact はふつう（書いたまま・漢字をひらがなにそろえる）、loose はゆるい読み（小さい字・のばす音・記号）、
// near は打ちまちがいを1〜2字まで許して語ぜんたいとくらべる、typo は語の途中もくらべる（search.ts の looseRanker・typoRanker）。
// loose・near・typo は、ふつうで見つからないときにだけ使う
export type LookupMode = 'exact' | 'loose' | 'near' | 'typo'
const RANKER: Record<LookupMode, (word: string) => Rank> = { exact: splitRanker, loose: looseRanker, near: (w) => typoRanker(w, true), typo: (w) => typoRanker(w) }

// 英語の言葉で、別の呼び名（カレー など）があるもの。ローマ字としては読まない（「rice」を「りせ」と読まない）
export const isEnglishWord = (word: string): boolean => /^[a-z]+$/i.test(word.trim()) && synonymsOf(word).length > 0

// ゆるい読みにすると変わる書き方（のばし棒・小さい字・記号など）が入っていて、ゆるい読みでも3字以上あるか
// （「まっく」は「まく」になり、まくわうり などに当たるので使わない）
export const hasLooseSpelling = (query: string): boolean =>
  queryWords(query).some((w) => {
    const n = normalizeReading(w)
    const loose = looseKey(n)
    return loose !== n && [...loose].length >= 3
  })

function tokenRankers(word: string, mode: LookupMode = 'exact'): Rank[] {
  return [word, ...synonymsOf(word)].map((w) => RANKER[mode](w))
}

// 何も入っていなければ null
export function parseLookupQuery(query: string, mode: LookupMode = 'exact'): LookupQuery | null {
  const words = queryWords(query)
  if (words.length === 0) return null
  // 英語の言葉（tuna）は、読みかえた言葉（ツナ）で確かめる
  const english = words.length === 1 && isEnglishWord(words[0]) ? synonymsOf(words[0]) : []
  const only = words.length === 1 && mode === 'exact' ? sameScript(english.length === 1 ? english[0] : words[0]) : null
  return {
    tokens: words.map((w) => tokenRankers(w, mode)),
    strict: only !== null && [...only].length <= STRICT_LENGTH && KATAKANA_OR_KANJI.test(only) ? only : null,
    ...(mode === 'near' || mode === 'typo' ? { typo: true } : {}),
  }
}

// 「とりのむね肉」「鮭のおにぎり」の「の」を外した言葉（1語で、「の」が言葉の途中にあるときだけ。なければ null）
export function withoutNo(query: string): string | null {
  const words = queryWords(query)
  if (words.length !== 1) return null
  const chars = [...words[0]]
  if (chars.length < 3) return null
  const rest = chars.filter((c, i) => !(c === 'の' && i > 0 && i < chars.length - 1)).join('')
  return rest !== words[0] ? rest : null
}

// 店の呼び名（セブン・ファミマ など）。2つ以上の言葉のうち、店の名前は「しぼりこみ」の言葉として読む（lookupCards.ts の searchLookup）
const STORE_WORDS: Record<string, string> = Object.fromEntries(
  (
    [
      [['セブン', 'セブンイレブン', 'セブン-イレブン', 'セブイレ', '7-11', 'セブンプレミアム'], 'セブン-イレブン'],
      [['ファミマ', 'ファミリーマート'], 'ファミリーマート'],
      [['ローソン'], 'ローソン'],
      [['トップバリュ', 'イオン'], 'トップバリュ'],
      [['マクドナルド', 'マック', 'マクド'], 'マクドナルド'],
      [['モスバーガー', 'モス'], 'モスバーガー'],
      [['ミスタードーナツ', 'ミスド'], 'ミスタードーナツ'],
      [['松屋'], '松屋'],
      [['CoCo壱番屋', 'ココイチ', 'ココ壱', '壱番屋'], 'CoCo壱番屋'],
      [['吉野家', '吉牛', 'よしのや'], '吉野家'],
      [['すき家', 'すきや'], 'すき家'],
    ] as const
  ).flatMap(([words, label]) => words.map((w) => [normalizeForSearch(w), label])),
)

// 店の名前の言葉なら、その店の呼び名（セブン → セブン-イレブン）。ちがえば null
export const storeOf = (word: string): string | null => STORE_WORDS[normalizeForSearch(word)] ?? null

// 2つの言葉の両方に一致するものをさがす（1つの言葉で見つからないときに、言葉を2つに分けてさがす用）
export function andQuery(a: string, b: string): LookupQuery {
  return { tokens: [tokenRankers(a), tokenRankers(b)], strict: null }
}

const NO_MATCH = 9

function rankOne(rank: Rank, visible: string[], readings: string[]): number | null {
  const v = rank.plain(...visible)
  // ひらがなにそろえた名前と、画面に出ない読みがな・別名。語と同じ・語の先頭からなら、名前の一致と同じに扱う（「鶏胸肉」で「鶏むね肉」）。
  // 途中に入っているだけなら、名前の一致にしない（「うどん」で牛丼＝ぎゅうどん）
  const folded = rank.reading(...visible)
  const hidden = Math.min(rank.plain(...readings) ?? NO_MATCH, rank.reading(...readings) ?? NO_MATCH)
  const strong = Math.min(v ?? NO_MATCH, folded ?? NO_MATCH, hidden)
  if (strong <= RANK_PREFIX) return strong
  if (v !== null) return 2
  if (folded !== null) return RANK_READING_ONLY
  return hidden < NO_MATCH ? RANK_HIDDEN_ONLY : null
}

// 短い言葉をカタカナ・漢字で入れたとき、画面に出る名前にその字のまま入っているか（そうでない入れ方のときは、いつも true）。
// 「馬」で、別名に馬鈴薯のあるじゃがいもより、馬肉を先に並べるのに使う（lookupCards.ts）
export function hasLiteral(q: LookupQuery, visible: string[]): boolean {
  const strict = q.strict
  return strict === null || visible.some((s) => sameScript(s).includes(strict))
}

// 2つ以上の言葉を入れたとき、その1つずつ（すべてに一致するものがないときに、どれかに一致するものをさがす用）。1語なら空
export function eachWord(query: string): string[] {
  const words = queryWords(query)
  return words.length > 1 ? words : []
}

// visible：画面に出る名前。readings：読みがな・別名・成分表の名前（画面には出ない）
export function matchLookup(q: LookupQuery, visible: string[], readings: string[]): LookupMatch | null {
  let worst = 0
  for (const alternatives of q.tokens) {
    let best: number | null = null
    for (const rank of alternatives) {
      const r = rankOne(rank, visible, readings)
      if (r !== null && (best === null || r < best)) best = r
      if (best === 0) break
    }
    if (best === null) return null
    if (best > worst) worst = best
  }
  return { rank: worst, weak: worst > RANK_PREFIX && !hasLiteral(q, visible) }
}

// 1つの言葉で何も見つからないときに試す、言葉の分け方（「さば缶」→「さば」と「缶」）。
// 後ろを短く切るものから。どちらも2文字以上（か漢字1字）になる分け方を先にためす
const SPLIT_MIN_LENGTH = 3
const SPLIT_MAX_TRIES = 6

// 分けたあとの言葉として使えるか：2字以上か、漢字1字（「鮭」「缶」「肉」）。のばし棒・小さい字・「ん」から始まるものは言葉にならない（「ちょこれ」「ーど」）
export const wordLike = (s: string): boolean => !/^[ーっゃゅょぁぃぅぇぉんッャュョァィゥェォン]/u.test(s) && ([...s].length >= 2 || /^\p{Script=Han}$/u.test(s))

export function splitCandidates(query: string): [string, string][] {
  const words = queryWords(query)
  if (words.length !== 1) return []
  const chars = [...sameScript(words[0])]
  if (chars.length < SPLIT_MIN_LENGTH) return []
  const splits: [string, string][] = []
  for (let i = chars.length - 1; i >= 1; i--) splits.push([chars.slice(0, i).join(''), chars.slice(i).join('')])
  return [...splits.filter(([a, b]) => wordLike(a) && wordLike(b)), ...splits.filter(([a, b]) => !(wordLike(a) && wordLike(b)))].slice(0, SPLIT_MAX_TRIES)
}

// ---- 候補の名前の中の、検索語と同じところ（太く見せる） ----

// さがしている言葉（区切って正規化したもの）
export function lookupWords(query: string): string[] {
  return queryWords(query).map(normalizeReading).filter(Boolean)
}

// name の中で words のどれかと同じところを [はじめ, おわり) の並びで返す（ひらがな・カタカナ、全角・半角、大文字・小文字のちがいは同じとみなす）。
// 読みがなや別の呼び名で一致したところは、名前の中にないので返さない
export function highlightRanges(name: string, words: string[]): [number, number][] {
  const { text, start, end } = normalizeWithMap(name)
  const ranges: [number, number][] = []
  for (const w of words) {
    if (!w) continue
    for (let from = text.indexOf(w); from !== -1; from = text.indexOf(w, from + w.length)) ranges.push([start[from], end[from + w.length - 1]])
  }
  // 重なり・となり合わせをまとめる
  ranges.sort((a, b) => a[0] - b[0])
  const merged: [number, number][] = []
  for (const r of ranges) {
    const last = merged.at(-1)
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1])
    else merged.push([r[0], r[1]])
  }
  return merged
}
