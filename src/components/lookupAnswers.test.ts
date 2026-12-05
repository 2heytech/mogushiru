import { describe, expect, it } from 'vitest'
import { loadSiteInputs } from '../../scripts/lib/siteInputs'
import { lookupIndex, searchLookup, type LookupKind } from './lookupCards'

// 「食品を調べる」の検索の答え合わせ（あいまい検索。2026-12）。配信用のデータ（public/data）でさがして、
// その種類の上から3つのどれかの名前に、答えの言葉が入っているかを見る。
// 市販品は毎月取り直して入れかわるので、食材（成分表）と料理だけで答え合わせをする（市販品は、店の名前で何か出るかだけ）
const { catalog } = loadSiteInputs()
const index = lookupIndex({ catalog, showAlcohol: true })

const top3 = (query: string, kind: LookupKind) =>
  searchLookup(index, query)
    .sections.find((s) => s.kind === kind)
    ?.hits.slice(0, 3)
    .map((h) => h.card.name) ?? []

// [さがす言葉, 種類, 上から3つのどれかの名前に入っている言葉]
type Answer = [query: string, kind: LookupKind, want: string]

// ふつうの書き方（あいまい検索を足しても、変わらないこと）
const PLAIN: Answer[] = [
  ['ごはん', 'food', 'ごはん（白米）'],
  ['食パン', 'food', '食パン'],
  ['卵', 'food', '卵（生）'],
  ['納豆', 'food', '納豆'],
  ['牛乳', 'food', '牛乳'],
  ['バナナ', 'food', 'バナナ'],
  ['鶏むね肉', 'food', '鶏むね肉'],
  ['鮭', 'food', '鮭（生）'],
  ['木綿豆腐', 'food', '木綿豆腐'],
  ['ブロッコリー', 'food', 'ブロッコリー'],
  ['さつまいも', 'food', 'さつまいも'],
  ['りんご', 'food', 'りんご'],
  ['キャベツ', 'food', 'キャベツ'],
  ['トマト', 'food', 'トマト'],
  ['にんじん', 'food', 'にんじん'],
  ['玉ねぎ', 'food', 'たまねぎ'],
  ['じゃがいも', 'food', 'じゃがいも'],
  ['豚バラ', 'food', '豚ばら肉'],
  ['牛もも', 'food', '牛もも肉'],
  ['さば', 'food', 'さば'],
  ['まぐろ', 'food', 'まぐろ'],
  ['ヨーグルト', 'food', 'ヨーグルト'],
  ['チーズ', 'food', 'チーズ'],
  ['アボカド', 'food', 'アボカド'],
  ['オートミール', 'food', 'オートミール'],
  ['ほうれん草', 'food', 'ほうれんそう'],
  ['ホウレンソウ', 'food', 'ほうれんそう'],
  ['とりむね', 'food', '鶏むね肉'],
  ['鶏胸肉', 'food', '鶏むね肉'],
  ['むね肉', 'food', '鶏むね肉'],
  ['ささみ', 'food', 'ささみ'],
  ['豚肉', 'food', '豚'],
  ['牛肉', 'food', '牛'],
  ['ひき肉', 'food', 'ひき肉'],
  ['鶏もも', 'food', '鶏もも肉'],
  ['ゆで卵', 'food', 'ゆで卵'],
  ['ツナ缶', 'food', 'ツナ缶'],
  ['鹿肉', 'food', '鹿肉'],
  ['しか肉', 'food', '鹿肉'],
  ['たまご', 'food', '卵'],
  ['玉子', 'food', '卵'],
  ['とうふ', 'food', '豆腐'],
  ['豆腐', 'food', '豆腐'],
  ['みそ汁', 'dish', 'みそ汁'],
  ['カレーライス', 'dish', 'カレーライス'],
  ['牛丼', 'dish', '牛丼'],
  ['ラーメン', 'dish', 'ラーメン'],
  ['うどん', 'dish', 'うどん'],
  ['餃子', 'dish', '餃子'],
  ['唐揚げ', 'dish', '唐揚げ'],
  ['ハンバーグ', 'dish', 'ハンバーグ'],
  ['親子丼', 'dish', '親子丼'],
  ['肉じゃが', 'dish', '肉じゃが'],
  ['ぶりの照り焼き', 'dish', 'ぶりの照り焼き'],
  ['さばの味噌煮', 'dish', 'さばの味噌煮'],
  ['さばみそ', 'dish', 'さばの味噌煮'],
  ['焼き鮭', 'dish', '焼き鮭'],
  ['目玉焼き', 'dish', '目玉焼き'],
  ['卵焼き', 'dish', '卵焼き'],
  ['冷奴', 'dish', '冷奴'],
  ['納豆ごはん', 'dish', '納豆ごはん'],
  ['おにぎり', 'dish', 'おにぎり'],
  ['サンドイッチ', 'dish', 'サンド'],
]

// のばす音（のばし棒で書く・書かない）
const LONG: Answer[] = [
  ['ほーれんそー', 'food', 'ほうれんそう'],
  ['ほうれんそお', 'food', 'ほうれんそう'],
  ['ぎゅーにゅー', 'food', '牛乳'],
  ['とーふ', 'food', '豆腐'],
  ['ちーず', 'food', 'チーズ'],
  ['こーひー', 'food', 'コーヒー'],
  ['コーヒ', 'food', 'コーヒー'],
  ['らーめん', 'dish', 'ラーメン'],
  ['ラメン', 'dish', 'ラーメン'],
  ['よーぐると', 'food', 'ヨーグルト'],
  ['ヨグルト', 'food', 'ヨーグルト'],
  ['ぎょーざ', 'dish', 'ぎょうざ'],
  ['かれーらいす', 'dish', 'カレーライス'],
  ['はんばーぐ', 'dish', 'ハンバーグ'],
  ['ハンバグ', 'dish', 'ハンバーグ'],
  ['ぶどー', 'food', 'ぶどう'],
  ['こーら', 'dish', 'コーラ'],
  ['そーせーじ', 'food', 'ソーセージ'],
  ['べーこん', 'food', 'ベーコン'],
  ['まよねーず', 'food', 'マヨネーズ'],
  ['まよねいず', 'food', 'マヨネーズ'],
  ['ちょこれーと', 'food', 'チョコレート'],
  ['あいすくりーむ', 'food', 'アイスクリーム'],
  ['ばなーな', 'food', 'バナナ'],
  ['ぱいなっぷる', 'food', 'パイナップル'],
  ['すぱげってぃ', 'food', 'スパゲッティ'],
  ['ぐらにゅーとう', 'food', 'グラニュー糖'],
  ['かりふらわー', 'food', 'カリフラワー'],
  ['ぴーなっつ', 'food', 'ピーナッツ'],
  ['あーもんど', 'food', 'アーモンド'],
]

// 小さい字を大きく書いたもの（「しようゆ」）
const SMALL: Answer[] = [
  ['しようゆ', 'food', 'しょうゆ'],
  ['ちよこれーと', 'food', 'チョコレート'],
  ['ぎゆうにゆう', 'food', '牛乳'],
  ['じやがいも', 'food', 'じゃがいも'],
  ['きやべつ', 'food', 'キャベツ'],
  ['ちやーはん', 'dish', 'チャーハン'],
  ['しゆうまい', 'dish', 'しゅうまい'],
]

// 「の」を入れたもの・言葉の順がちがうもの
const NO: Answer[] = [
  ['とりのむね肉', 'food', '鶏むね肉'],
  ['鮭のおにぎり', 'dish', '鮭おにぎり'],
  ['とりのからあげ', 'dish', '唐揚げ'],
  ['ぶたのしょうがやき', 'dish', '豚の生姜焼き'],
  ['おにぎり鮭', 'dish', '鮭おにぎり'],
  ['さば缶', 'food', 'さば水煮缶'],
]

// ローマ字（のばす音・小さい「っ」を書かないことが多い）
const ROMAJI: Answer[] = [
  ['natto', 'food', '納豆'],
  ['tofu', 'food', '豆腐'],
  ['gyudon', 'dish', '牛丼'],
  ['karaage', 'dish', '唐揚げ'],
  ['onigiri', 'dish', 'おにぎり'],
  ['ramen', 'dish', 'ラーメン'],
  ['sushi', 'dish', '寿司'],
  ['miso', 'food', 'みそ'],
  ['udon', 'dish', 'うどん'],
  ['tamago', 'food', '卵'],
  ['gohan', 'food', 'ごはん'],
  ['tonkatsu', 'dish', 'とんかつ'],
  ['yakitori', 'dish', '焼き鳥'],
  ['tempura', 'dish', '天ぷら'],
  ['okonomiyaki', 'dish', 'お好み焼き'],
  ['takoyaki', 'dish', 'たこ焼き'],
  ['edamame', 'food', '枝豆'],
  ['wakame', 'food', 'わかめ'],
  ['nori', 'food', 'のり'],
  ['kimchi', 'food', 'キムチ'],
  ['matcha', 'food', '抹茶'],
  ['mochi', 'food', 'もち'],
  ['gyoza', 'dish', 'ぎょうざ'],
  ['oyakodon', 'dish', '親子丼'],
  ['katsudon', 'dish', 'かつ丼'],
  ['sukiyaki', 'dish', 'すき焼き'],
  ['yakisoba', 'dish', '焼きそば'],
  ['nikujaga', 'dish', '肉じゃが'],
  ['chawanmushi', 'dish', '茶碗蒸し'],
  ['okayu', 'dish', 'おかゆ'],
  ['umeboshi', 'food', '梅干し'],
  ['daikon', 'food', 'だいこん'],
  ['ninjin', 'food', 'にんじん'],
  ['kabocha', 'food', 'かぼちゃ'],
  ['hourensou', 'food', 'ほうれんそう'],
  ['gyuunyuu', 'food', '牛乳'],
  ['NATTO', 'food', '納豆'],
]

// 英語
const ENGLISH: Answer[] = [
  ['curry', 'dish', 'カレー'],
  ['chicken', 'food', '鶏'],
  ['egg', 'food', '卵'],
  ['rice', 'food', 'ごはん'],
  ['milk', 'food', '牛乳'],
  ['apple', 'food', 'りんご'],
  ['salmon', 'food', '鮭'],
  ['tuna', 'food', 'ツナ'],
  ['cheese', 'food', 'チーズ'],
  ['yogurt', 'food', 'ヨーグルト'],
  ['avocado', 'food', 'アボカド'],
  ['broccoli', 'food', 'ブロッコリー'],
  ['spinach', 'food', 'ほうれんそう'],
  ['oatmeal', 'food', 'オートミール'],
  ['pizza', 'dish', 'ピザ'],
  ['coffee', 'food', 'コーヒー'],
  ['beer', 'dish', 'ビール'],
  ['banana', 'food', 'バナナ'],
]

// 打ちまちがい（1〜2字ちがい）
const TYPO: Answer[] = [
  ['あぼがど', 'food', 'アボカド'],
  ['とうもろこじ', 'food', 'とうもろこし'],
  ['ぶろっくりー', 'food', 'ブロッコリー'],
  ['ちょこれーど', 'food', 'チョコレート'],
  ['はんばーく', 'dish', 'ハンバーグ'],
  ['じゃかいも', 'food', 'じゃがいも'],
  ['まよねーす', 'food', 'マヨネーズ'],
]

describe('答え合わせ：上から3つのどれかに出る', () => {
  for (const [title, answers] of [
    ['ふつうの書き方', PLAIN],
    ['のばす音', LONG],
    ['小さい字', SMALL],
    ['「の」・言葉の順', NO],
    ['ローマ字', ROMAJI],
    ['英語', ENGLISH],
    ['打ちまちがい', TYPO],
  ] as const) {
    it.each(answers)(`${title}：「%s」で、%s に「%s」`, (query, kind, want) => {
      const names = top3(query, kind)
      expect(
        names.some((n) => n.includes(want)),
        names.join(' | ') || '（なし）',
      ).toBe(true)
    })
  }
})

describe('答え合わせ：出しかた', () => {
  it('打ちまちがいを許して出したときは、そう知らせる', () => {
    expect(searchLookup(index, 'ぶろっくりー').near).toBe(true)
    // ふつうに見つかるときは知らせない
    expect(searchLookup(index, 'ブロッコリー').near).toBeUndefined()
    expect(searchLookup(index, 'ほーれんそー').near).toBeUndefined()
  })

  it('打ちまちがいを許すときも、メーカーの名前とはくらべない（「はんばーく」で、メーカーの「はくばく」の商品を出さない）', () => {
    const products = searchLookup(index, 'はんばーく').sections.find((s) => s.kind === 'product')?.hits ?? []
    // 外食チェーンの「ハンバーガー」は打ちまちがいの近さで出てよい
    expect(products.length).toBeGreaterThan(0)
    expect(products.every((h) => /ハンバ|はんば/.test(h.card.name))).toBe(true)
  })

  it('「鮭」で、日本酒（よみの「おさけ」）を出さない', () => {
    expect(top3('鮭', 'dish')).not.toContain('日本酒（1合）')
    expect(searchLookup(index, '鮭').sections.find((s) => s.kind === 'dish')?.hits.some((h) => h.card.name.startsWith('日本酒'))).toBe(false)
  })

  it('店の呼び名（ファミマ・セブン・ローソン・マック・ミスド・ココイチ など）で、その店の商品が出る', () => {
    for (const store of ['ファミマ', 'セブン', 'セブンイレブン', 'ローソン', 'マック', 'まっく', 'マクド', 'モス', 'ミスド', '松屋', 'ココイチ', '吉野家', '吉牛', 'すき家']) {
      expect(searchLookup(index, store).sections.find((s) => s.kind === 'product')?.hits.length ?? 0, store).toBeGreaterThan(0)
    }
    // 「まっく」を、あいまい検索で まくわうり にしない
    expect(searchLookup(index, 'まっく').sections.find((s) => s.kind === 'food')).toBeUndefined()
    // 店の名前だけなら、名前の途中に入っているだけの料理（「モス」で ハモすき）は出さない
    expect(searchLookup(index, 'モス').sections.map((s) => s.kind)).toEqual(['product'])
  })

  it('外食チェーンのメニューは、店の呼び名と品名でさがせる', () => {
    const top = (q: string) =>
      searchLookup(index, q)
        .sections.find((s) => s.kind === 'product')
        ?.hits.slice(0, 5)
        .map((h) => h.card.name) ?? []
    expect(top('マクド ナゲット').some((n) => n.includes('チキンマックナゲット'))).toBe(true)
    expect(top('ぽんでりんぐ').some((n) => n.includes('ポン・デ・リング'))).toBe(true)
    expect(top('松屋 牛めし').some((n) => n.includes('牛めし'))).toBe(true)
    expect(top('ココイチ ロースカツ').some((n) => n.includes('ロースカツ'))).toBe(true)
    // 吉野家・すき家は「牛丼（並盛）」のように大きさごと
    expect(top('吉野家 牛丼')[0]).toMatch(/^牛丼（/)
    expect(top('すき家 ねぎ玉牛丼').every((n) => n.startsWith('ねぎ玉牛丼（'))).toBe(true)
  })

  it('意味のない言葉では、何も出さない（あいまい検索で、関係のないものを出さない）', () => {
    for (const q of ['ほげほげ', 'あああああ', 'qwerty', 'かきくけこ', 'あいうえお', 'さしすせそ', 'ぬるぽ']) {
      expect(searchLookup(index, q).sections, q).toEqual([])
    }
  })
})
