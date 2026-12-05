import { describe, expect, it } from 'vitest'
import { isFirstStoreProduct, joinStoreProducts, splitStoreProducts } from './storeSplit'

const items = ['maker-a', 'seven-1', '4900000000001', 'chain-mos-x', 'topvalu-2', 'lawson-3', '4900000000002'].map((jan) => ({ jan }))
const best = new Set(['4900000000002'])
const first = (p: { jan: string }) => isFirstStoreProduct(p, best)

describe('コンビニ・メーカーの商品を2つのファイルに分けて配る', () => {
  it('コンビニ3社・外食チェーン・売れ筋のメーカー品を先に配る', () => {
    const { first: head, rest } = splitStoreProducts(items, first)
    expect(head.products.map((p) => p.jan)).toEqual(['seven-1', 'chain-mos-x', 'lawson-3', '4900000000002'])
    expect(rest.products.map((p) => p.jan)).toEqual(['maker-a', '4900000000001', 'topvalu-2'])
  })

  it('2つを合わせると、もとの並びにもどる', () => {
    const { first: head, rest } = splitStoreProducts(items, first)
    expect(joinStoreProducts(head, rest)).toEqual(items)
    // はじめから先に配る商品のとき・全部先に配るとき・全部あとのとき
    for (const list of [[{ jan: 'seven-9' }, ...items], items.filter(first), items.filter((p) => !first(p))]) {
      const s = splitStoreProducts(list, first)
      expect(joinStoreProducts(s.first, s.rest)).toEqual(list)
    }
  })

  it('ちがう時に作ったファイルを組み合わせたときは、先のファイルのあとに並べる（止まらない）', () => {
    const old = splitStoreProducts(items.slice(0, 5), first)
    const now = splitStoreProducts(items, first)
    expect(joinStoreProducts(old.first, now.rest).map((p) => p.jan)).toEqual(['seven-1', 'chain-mos-x', 'maker-a', '4900000000001', 'topvalu-2'])
  })
})
