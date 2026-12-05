import { describe, expect, it, vi } from 'vitest'
import type { Dish, Food, Product } from '../domain/types'
import { catalogState, earlyCatalog, fetchWithRetry, mainFromParts, STORES_DATA_NAME, withMyData } from './catalog'
import { mergeProducts, withNullNutrients } from './products'

describe('お気に入りを足したカタログ', () => {
  it('登録した市販品を市販品に加え、元のカタログは変えない', () => {
    const base = { dishes: new Map(), foods: new Map(), products: new Map([['490', { jan: '490' } as Product]]) }
    const mine = { jan: 'my-1', name: 'バー' } as Product
    const c = withMyData(base, [], [mine])
    expect([...c.products.keys()]).toEqual(['490', 'my-1'])
    expect(base.products.size).toBe(1)
  })
})

describe('公式サイトの商品とほかの市販品をまとめる', () => {
  it('公式サイトの商品を先に並べ、同じJANは公式サイトの値を使う', () => {
    const official = [{ jan: 'seven-1', name: 'おにぎり' }, { jan: '490', name: '公式の値' }] as Product[]
    const others = [{ jan: '490', name: 'Open Food Facts の値' }, { jan: '491', name: 'ほか' }] as Product[]
    const m = mergeProducts(official, others)
    expect([...m.keys()]).toEqual(['seven-1', '490', '491'])
    expect(m.get('490')?.name).toBe('公式の値')
  })
  it('トップバリュの商品は JAN の部分で同じ商品とみなし、古い JAN も同じ商品を指す', () => {
    const tv = { jan: 'topvalu-4549414093889', name: '公式', basis: '100g' } as Product
    const off = { jan: '4549414093889', name: 'Open Food Facts', basis: '100g' } as Product
    const m = mergeProducts([tv], [off])
    expect(m.get('4549414093889')).toBe(tv)
    expect(new Set(m.values()).size).toBe(1)
  })
  it('表示の単位がちがうときは古い商品をそのまま残す', () => {
    const tv = { jan: 'topvalu-4549414093889', basis: 'serving' } as Product
    const off = { jan: '4549414093889', basis: '100g' } as Product
    expect(mergeProducts([tv], [off]).get('4549414093889')).toBe(off)
  })
})

describe('省いた栄養素を補う', () => {
  it('書かれていない栄養素は null にする', () => {
    const p = withNullNutrients({ jan: 'x', nutrients: { energyKcal: 100, protein: 1, fat: 2, carb: 3, salt: 0.1 } } as unknown as Product)
    expect(p.nutrients.energyKcal).toBe(100)
    expect(p.nutrients.calcium).toBeNull()
    expect(Object.keys(p.nutrients)).toHaveLength(Object.keys(withNullNutrients({ jan: 'y', nutrients: {} } as unknown as Product).nutrients).length)
  })
})

describe('読み終えたデータから、画面にわたす形を作る', () => {
  const other = { jan: '490', name: 'ほかの市販品', basis: '100g' } as Product
  const store = { jan: 'seven-1', name: 'お店の商品', basis: 'serving' } as Product
  const main = (failed: string[] = []) => ({
    catalog: { dishes: new Map(), foods: new Map(), products: mergeProducts([], [other]) },
    others: [other],
    productCategories: {},
    failed,
  })

  it('料理・食材を読み終えるまでは、読み込み中', () => {
    expect(catalogState(null, null)).toEqual({ status: 'loading' })
    // コンビニ・メーカーの商品だけ先に届いても、まだ出さない
    expect(catalogState(null, [store])).toEqual({ status: 'loading' })
  })

  it('コンビニ・メーカーの商品をまだ読んでいないときは、そのほかの市販品だけ（読み込めなかった扱いにしない）', () => {
    const s = catalogState(main(), null)
    expect(s).toMatchObject({ status: 'ready', failed: [], storesLoaded: false })
    expect(s.status === 'ready' && [...s.catalog.products.keys()]).toEqual(['490'])
  })

  it('読み終えたら、コンビニ・メーカーの商品を先にして足す', () => {
    const s = catalogState(main(), [store])
    expect(s).toMatchObject({ status: 'ready', failed: [], storesLoaded: true })
    expect(s.status === 'ready' && [...s.catalog.products.keys()]).toEqual(['seven-1', '490'])
  })

  it('全部を読み終えるまでは、先に読んだ分（コンビニ・外食チェーンなど）を足しておく（読み終えた扱いにはしない）', () => {
    const s = catalogState(main(), null, [store])
    expect(s).toMatchObject({ status: 'ready', failed: [], storesLoaded: false })
    expect(s.status === 'ready' && [...s.catalog.products.keys()]).toEqual(['seven-1', '490'])
  })

  it('読み込めなかったデータは、名前を failed に入れる（空のまま画面は出す）', () => {
    const s = catalogState(main(['料理']), 'failed')
    expect(s).toMatchObject({ status: 'ready', failed: ['料理', STORES_DATA_NAME], storesLoaded: true })
    expect(s.status === 'ready' && [...s.catalog.products.keys()]).toEqual(['490'])
  })
})

describe('読み込みに失敗したら、もう1回だけ試す', () => {
  it('2回目で読めたら、その値を返す', async () => {
    const read = vi.fn<() => Promise<string | null>>().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce('ok')
    expect(await fetchWithRetry(read, 2, 0)).toBe('ok')
    expect(read).toHaveBeenCalledTimes(2)
  })

  it('1回目で読めたら、くり返さない', async () => {
    const read = vi.fn<() => Promise<string | null>>().mockResolvedValue('ok')
    expect(await fetchWithRetry(read, 2, 0)).toBe('ok')
    expect(read).toHaveBeenCalledTimes(1)
  })

  it('どちらもだめなら null（エラーを投げない。サーバーがエラーを返したときも同じ）', async () => {
    const read = vi.fn<() => Promise<string | null>>().mockResolvedValueOnce(null).mockRejectedValueOnce(new Error('offline'))
    expect(await fetchWithRetry(read, 2, 0)).toBeNull()
    expect(read).toHaveBeenCalledTimes(2)
  })
})

describe('料理・市販品・食材を1つずつ読み終えたとき', () => {
  const food = { id: '01088', displayName: 'ごはん' } as Food
  const dish = { id: 'natto', name: '納豆' } as Dish
  const other = { jan: '490', name: 'ほかの市販品', basis: '100g' } as Product

  it('食材を読み終えたら、料理・市販品を待たずに、読み終えた分だけでさがせる', () => {
    expect(earlyCatalog({ foods: undefined, dishes: [dish], products: undefined })).toBeNull()
    const early = earlyCatalog({ foods: [food], dishes: undefined, products: undefined })
    expect(early && [...early.foods.keys()]).toEqual(['01088'])
    expect(early?.dishes.size).toBe(0)
    expect(early?.products.size).toBe(0)
    const more = earlyCatalog({ foods: [food], dishes: [dish], products: { products: [other] } })
    expect(more && [...more.dishes.keys()]).toEqual(['natto'])
    expect(more && [...more.products.keys()]).toEqual(['490'])
  })

  it('コンビニ・外食チェーンなどの商品を先に読み終えていれば、それも先にさがせる', () => {
    const store = { jan: 'chain-mos-1', name: 'お店のメニュー', basis: 'serving' } as Product
    const early = earlyCatalog({ foods: [food], dishes: undefined, products: undefined }, [store])
    expect(early && [...early.products.keys()]).toEqual(['chain-mos-1'])
  })

  it('食材を読み込めなかったときは、先には出さない（3つそろってから、読み込めなかったものとして出す）', () => {
    expect(earlyCatalog({ foods: null, dishes: [dish], products: undefined })).toBeNull()
  })

  it('3つとも読み終えるまでは、まとめない。読み込めなかったものは名前を failed に入れる', () => {
    expect(mainFromParts({ foods: [food], dishes: [dish], products: undefined })).toBeNull()
    const main = mainFromParts({ foods: [food], dishes: null, products: { products: [other], categories: { snack: 'お菓子' } } })
    expect(main?.failed).toEqual(['料理'])
    expect(main?.productCategories).toEqual({ snack: 'お菓子' })
    expect(main && [...main.catalog.products.keys()]).toEqual(['490'])
    expect(mainFromParts({ foods: null, dishes: null, products: null })?.failed).toEqual(['料理', '市販品', '食材'])
  })
})
