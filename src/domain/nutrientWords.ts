import type { NutrientKey } from './types'
import { normalizeForSearch } from './search'

// 「食品を調べる」で成分の言葉を入れたとき（「鉄分」「たんぱく質が多い食べ物」）に、成分ランキングへの近道を出すための言葉。
// 成分ランキング（ranking.ts の RANKING_NUTRIENTS）にある成分だけ。商品の名前にもよく入る言葉（プロテイン など）は入れない
const WORDS: Partial<Record<NutrientKey, string[]>> = {
  protein: ['たんぱく質', '蛋白質', 'たんぱく', 'たんぱく質量'],
  fiber: ['食物繊維', '繊維質', '食物せんい'],
  calcium: ['カルシウム'],
  iron: ['鉄', '鉄分'],
  potassium: ['カリウム'],
  magnesium: ['マグネシウム'],
  zinc: ['亜鉛'],
  vitaminA: ['ビタミンA', 'ビタミンエー', 'レチノール'],
  vitaminD: ['ビタミンD', 'ビタミンディー'],
  vitaminE: ['ビタミンE', 'ビタミンイー'],
  vitaminB1: ['ビタミンB1'],
  vitaminB2: ['ビタミンB2'],
  niacin: ['ナイアシン'],
  vitaminB6: ['ビタミンB6'],
  folate: ['葉酸'],
  vitaminC: ['ビタミンC', 'ビタミンシー'],
  n3Fat: ['n-3系脂肪酸', 'n3系脂肪酸', 'オメガ3', 'オメガ3脂肪酸', 'ω3', 'ω-3'],
  n6Fat: ['n-6系脂肪酸', 'n6系脂肪酸', 'オメガ6', 'オメガ6脂肪酸', 'ω6', 'ω-6'],
  monoUnsatFat: ['一価不飽和脂肪酸'],
  polyUnsatFat: ['多価不飽和脂肪酸'],
  energyKcal: ['エネルギー', 'カロリー'],
  fat: ['脂質'],
  carb: ['炭水化物'],
  salt: ['食塩', '塩分', '食塩相当量'],
  satFat: ['飽和脂肪酸'],
  caffeine: ['カフェイン'],
}

// 正規化した成分の言葉 → 成分
const BY_WORD = new Map(Object.entries(WORDS).flatMap(([key, words]) => (words ?? []).map((w) => [normalizeForSearch(w), key as NutrientKey] as const)))

// 成分の言葉のうしろに付くことがある言葉（「鉄分が多い食べ物」「たんぱく質の多い食品ランキング」）。長いものから外す
const TAILS = ['ランキング', '食べ物', 'たべもの', '食品', '食材', '料理', 'おかず', 'が多い', 'の多い', 'が豊富な', 'が豊富', '豊富な', 'を多く含む', 'を含む', '多い', 'が高い', 'の高い', '高い', 'とれる', 'が取れる', 'がとれる', 'の']
  .map(normalizeForSearch)
  .sort((a, b) => b.length - a.length)

// 入れた言葉が成分の言葉なら、その成分（ちがえば null）。うしろに付いた「が多い食べ物」などは外して読む
export function nutrientFromQuery(query: string): NutrientKey | null {
  let text = normalizeForSearch(query)
  for (let changed = true; changed && text; ) {
    changed = false
    const hit = BY_WORD.get(text)
    if (hit) return hit
    for (const tail of TAILS) {
      if (text.length > tail.length && text.endsWith(tail)) {
        text = text.slice(0, -tail.length)
        changed = true
        break
      }
    }
  }
  return null
}
