// あいまい検索のための、言葉のゆるい読み・ローマ字・打ちまちがい（「食品を調べる」の検索。lookupQuery.ts・lookupCards.ts）。
// ふつうの検索（search.ts）で見つからないときに、順にためす。外のライブラリは使わない

// ---- ゆるい読み ----

// 小さい字は大きい字に（「しようゆ」「ぎゆうにゆう」と打っても、しょうゆ・ぎゅうにゅう）。小さい「っ」は読まない（「なとう」「natto」でも納豆）
const SMALL: Record<string, string> = { ぁ: 'あ', ぃ: 'い', ぅ: 'う', ぇ: 'え', ぉ: 'お', ゃ: 'や', ゅ: 'ゆ', ょ: 'よ', ゎ: 'わ', ゕ: 'か', ゖ: 'け', っ: '' }
// 同じ音の字
const SAME_SOUND: Record<string, string> = { ゔ: 'ぶ', ぢ: 'じ', づ: 'ず', を: 'お', ゐ: 'い', ゑ: 'え' }
// のばす音・記号は読まない（「ほーれんそう」「コカ・コーラ」）
const MARKS = /[ー〜~・･\-‐‑–—―－_.,，、。'"’`!！?？()（）［］[\]「」『』【】<>＜＞&＆/／:：;；*＊+＋=＝#＃%％@＠^｀|｜\\]/g

// かなの母音（あ段・い段・う段・え段・お段）
const VOWEL: Record<string, string> = {}
const ROWS: [string, string][] = [
  ['a', 'あかがさざただなはばぱまやらわ'],
  ['i', 'いきぎしじちぢにひびぴみり'],
  ['u', 'うくぐすずつづぬふぶぷむゆるゔ'],
  ['e', 'えけげせぜてでねへべぺめれ'],
  ['o', 'おこごそぞとどのほぼぽもよろを'],
]
for (const [v, chars] of ROWS) for (const c of chars) VOWEL[c] = v

// 前の字の母音をのばすだけの字（「ほうれんそう」の「う」、「とけい」の「い」）。読まないことにして、
// のばし棒で書いたもの（ほーれんそー）・のばさずに書いたもの（ほれんそ）とそろえる
const LENGTHENS: Record<string, string[]> = { う: ['o', 'u'], お: ['o'], い: ['e', 'i'], え: ['e'], あ: ['a'] }

// 検索用に正規化した言葉（search.ts の normalizeReading のあと）を、ゆるい読みにする。
// 小さい字・同じ音の字・のばす音・記号のちがいを気にせずに、同じ言葉かどうかを見るためのもの（画面には出さない）
export function looseKey(normalized: string): string {
  const chars = [...normalized.replace(MARKS, '')].map((c) => SMALL[c] ?? SAME_SOUND[c] ?? c).join('')
  let out = ''
  let vowel: string | undefined
  for (const c of chars) {
    if (vowel && LENGTHENS[c]?.includes(vowel)) continue
    out += c
    vowel = VOWEL[c]
  }
  return out
}

// ---- ローマ字 ----

// ローマ字（ヘボン式・訓令式・ワープロのつづり）をひらがなに。長いつづりから当てる
const ROMAJI: Record<string, string> = {}
const add = (table: Record<string, string>) => Object.assign(ROMAJI, table)
const VOWELS = 'aiueo'
const kanaRow = (consonant: string, kana: string) => Object.fromEntries([...VOWELS].map((v, i) => [consonant + v, kana[i]]).filter(([, k]) => k && k !== '_'))
add(kanaRow('', 'あいうえお'))
add(kanaRow('k', 'かきくけこ'))
add(kanaRow('g', 'がぎぐげご'))
add(kanaRow('s', 'さしすせそ'))
add(kanaRow('z', 'ざじずぜぞ'))
add(kanaRow('t', 'たちつてと'))
add(kanaRow('d', 'だぢづでど'))
add(kanaRow('n', 'なにぬねの'))
add(kanaRow('h', 'はひふへほ'))
add(kanaRow('b', 'ばびぶべぼ'))
add(kanaRow('p', 'ぱぴぷぺぽ'))
add(kanaRow('m', 'まみむめも'))
add(kanaRow('y', 'や_ゆ_よ'))
add(kanaRow('r', 'らりるれろ'))
add(kanaRow('l', 'らりるれろ'))
add(kanaRow('w', 'わ___を'))
add({ wo: 'を', ca: 'か', ci: 'し', cu: 'く', ce: 'せ', co: 'こ', qu: 'く' })
add({ shi: 'し', chi: 'ち', tsu: 'つ', fu: 'ふ', ji: 'じ', ti: 'ち', tu: 'つ', hu: 'ふ', si: 'し', zi: 'じ', di: 'ぢ', du: 'づ' })
const youon = (consonant: string, i: string) => add({ [`${consonant}a`]: `${i}ゃ`, [`${consonant}u`]: `${i}ゅ`, [`${consonant}o`]: `${i}ょ`, [`${consonant}e`]: `${i}ぇ` })
for (const [c, i] of [
  ['ky', 'き'],
  ['gy', 'ぎ'],
  ['sh', 'し'],
  ['sy', 'し'],
  ['zy', 'じ'],
  ['jy', 'じ'],
  ['j', 'じ'],
  ['ch', 'ち'],
  ['ty', 'ち'],
  ['cy', 'ち'],
  ['dy', 'ぢ'],
  ['ny', 'に'],
  ['hy', 'ひ'],
  ['by', 'び'],
  ['py', 'ぴ'],
  ['my', 'み'],
  ['ry', 'り'],
] as const)
  youon(c, i)
add({ fa: 'ふぁ', fi: 'ふぃ', fe: 'ふぇ', fo: 'ふぉ', va: 'ゔぁ', vi: 'ゔぃ', vu: 'ゔ', ve: 'ゔぇ', vo: 'ゔぉ', thi: 'てぃ', dhi: 'でぃ', twu: 'とぅ', tsa: 'つぁ', wi: 'うぃ', we: 'うぇ', je: 'じぇ', she: 'しぇ', che: 'ちぇ' })
const ROMAJI_KEYS = Object.keys(ROMAJI).sort((a, b) => b.length - a.length)
const CONSONANT = /^[bcdfghjklmpqrstvwxyz]$/

// 英字だけの言葉を、ローマ字として読んだひらがな（読めない字がまじっていれば null）。「natto」→「なっと」、「gyudon」→「ぎゅどん」。
// 英語の言葉（curry・chicken など）は、ここではなく lookupQuery.ts の別の呼び名で読む
export function romajiToKana(query: string): string | null {
  const text = query
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim()
  if (!/^[a-z' -]+$/.test(text) || !/[aiueo]/.test(text)) return null
  const words: string[] = []
  for (const word of text.split(/[\s-]+/).filter(Boolean)) {
    let out = ''
    let i = 0
    while (i < word.length) {
      const c = word[i]
      const next = word[i + 1]
      if (c === "'") {
        i++
        continue
      }
      // ん：nn・n'・子音の前・言葉の終わりの n
      if (c === 'n' && (next === 'n' || next === "'" || next === undefined || (CONSONANT.test(next) && next !== 'y'))) {
        out += 'ん'
        i += next === 'n' || next === "'" ? 2 : 1
        continue
      }
      // m を ん と書くつづり（kombu・tempura）
      if (c === 'm' && (next === 'b' || next === 'p' || next === 'm')) {
        out += 'ん'
        i++
        continue
      }
      // っ：同じ子音が2つ（tt・kk・ss など）と tch
      if (CONSONANT.test(c) && (next === c || (c === 't' && next === 'c'))) {
        out += 'っ'
        i++
        continue
      }
      const key = ROMAJI_KEYS.find((k) => word.startsWith(k, i))
      if (!key) return null
      out += ROMAJI[key]
      i += key.length
    }
    words.push(out)
  }
  return words.join(' ')
}

// ---- 打ちまちがい ----

// 長さ a の言葉 q が、文字列 t のどこかに、何字のちがい（ぬけ・よけい・入れかわり）で入っているか（max より多ければ max + 1）。
// t ぜんぶとくらべるときは whole を true に
export function editDistanceWithin(q: string, t: string, max: number, whole = false): number {
  const a = [...q]
  const b = [...t]
  if (whole && Math.abs(a.length - b.length) > max) return max + 1
  if (a.length - b.length > max) return max + 1
  // prev[j]：q の i 字目までを、t の j 字目で終わるところに合わせるのに要る数。途中から始めてよいときは、1行目をぜんぶ 0 にする
  let prev = Array.from({ length: b.length + 1 }, (_, j) => (whole ? j : 0))
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]
    let rowMin = i
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      const v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost)
      cur.push(v)
      if (v < rowMin) rowMin = v
    }
    if (rowMin > max) return max + 1
    prev = cur
  }
  const best = whole ? prev[b.length] : Math.min(...prev)
  return Math.min(best, max + 1)
}

// 打ちまちがいとして許す字の数（ゆるい読みの長さで決める）。短い言葉は、ちがう食べものになりやすいので許さない
export const typoAllowance = (looseLength: number): number => (looseLength < 4 ? 0 : looseLength < 7 ? 1 : 2)
