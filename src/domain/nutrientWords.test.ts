import { describe, expect, it } from 'vitest'
import { nutrientFromQuery } from './nutrientWords'
import { RANKING_NUTRIENTS } from './ranking'

describe('nutrientFromQuery', () => {
  it('成分の言葉を読む（カタカナ・ひらがな・全角半角のちがいは同じ）', () => {
    expect(nutrientFromQuery('鉄分')).toBe('iron')
    expect(nutrientFromQuery('鉄')).toBe('iron')
    expect(nutrientFromQuery('たんぱく質')).toBe('protein')
    expect(nutrientFromQuery('タンパク質')).toBe('protein')
    expect(nutrientFromQuery('ビタミンC')).toBe('vitaminC')
    expect(nutrientFromQuery('ﾋﾞﾀﾐﾝｃ')).toBe('vitaminC')
    expect(nutrientFromQuery('ビタミンB1')).toBe('vitaminB1')
    expect(nutrientFromQuery('食物繊維')).toBe('fiber')
    expect(nutrientFromQuery('塩分')).toBe('salt')
    expect(nutrientFromQuery('オメガ3')).toBe('n3Fat')
    expect(nutrientFromQuery('カロリー')).toBe('energyKcal')
  })

  it('うしろの「が多い食べ物」「ランキング」などは外して読む', () => {
    expect(nutrientFromQuery('鉄分が多い食べ物')).toBe('iron')
    expect(nutrientFromQuery('たんぱく質の多い食品ランキング')).toBe('protein')
    expect(nutrientFromQuery('カルシウム 食品')).toBe('calcium')
    expect(nutrientFromQuery('葉酸を多く含む食材')).toBe('folate')
    expect(nutrientFromQuery('亜鉛が豊富な食べ物')).toBe('zinc')
  })

  it('成分の言葉でなければ null（食品・商品の名前を成分と読まない）', () => {
    expect(nutrientFromQuery('鉄板焼き')).toBeNull()
    expect(nutrientFromQuery('鉄火巻き')).toBeNull()
    expect(nutrientFromQuery('プロテイン')).toBeNull()
    expect(nutrientFromQuery('カロリーメイト')).toBeNull()
    expect(nutrientFromQuery('塩')).toBeNull()
    expect(nutrientFromQuery('納豆')).toBeNull()
    expect(nutrientFromQuery('食べ物')).toBeNull()
    expect(nutrientFromQuery('')).toBeNull()
  })

  it('成分ランキングにある成分だけを返す', () => {
    const keys = new Set(RANKING_NUTRIENTS.map((n) => n.key))
    for (const word of ['鉄分', 'たんぱく質', 'ビタミンD', '飽和脂肪酸', 'カフェイン', 'n-3系脂肪酸', '一価不飽和脂肪酸', '炭水化物', '脂質']) {
      const key = nutrientFromQuery(word)
      expect(key, word).not.toBeNull()
      expect(keys.has(key!), word).toBe(true)
    }
  })
})
