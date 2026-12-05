import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { Catalog } from '../domain/nutrition'
import { NUTRIENT_KEYS, type Food, type Nutrients } from '../domain/types'
import { FoodLookup } from './FoodLookup'
import type { LookupState } from './lookupCards'

// テスト用の架空の食材（値は実データではない）
const n = (over: Partial<Nutrients> = {}): Nutrients => ({ ...(Object.fromEntries(NUTRIENT_KEYS.map((k) => [k, 0])) as Nutrients), ...over })
const food = (id: string, name: string, displayName: string, kana: string): Food => ({ id, name, displayName, kana, group: '11', per100g: n({ energyKcal: 200 }) })
const catalog: Catalog = {
  foods: new Map([food('90001', 'しか　肉　生', 'しか 肉 生', 'しか/にく'), food('90002', 'うし　肉　生', 'うし 肉 生', 'うし/にく')].map((f) => [f.id, f])),
  dishes: new Map(),
  products: new Map(),
  myDishes: new Map(),
}

const noop = () => {}
const render = (state: Partial<LookupState> = {}) =>
  renderToStaticMarkup(
    <FoodLookup
      catalog={catalog}
      loading={null}
      showAlcohol
      state={{ query: '', kind: 'all', facet: null, sort: 'default', ...state }}
      onState={noop}
      recent={[]}
      onClearRecent={noop}
      onOpen={noop}
      onCompare={noop}
      onRanking={noop}
    />,
  )

describe('はじめのページ（食品の検索）', () => {
  it('さがす前は、説明の文を置かず、さがし方の例を見せる', () => {
    const html = render()
    expect(html).toContain('さがし方の例')
    expect(html).toContain('「ファミチキ」でさがす')
    expect(html).toContain('「ほうれんそう」でさがす')
    expect(html).not.toContain('食材だけをさがしたいときは')
    expect(html).not.toContain('押すと栄養素が見られます')
    // 見出しは見えない形で置く（読み上げと検索エンジン用）
    expect(html).toMatch(/<h1[^>]*class="sr-only"[^>]*>食品の栄養素を検索<\/h1>/)
  })

  it('さがす前は、種類の切り替えと「食材をくらべる」の入口を出さない。種類から選ぶ入口は、とじておく', () => {
    const html = render()
    expect(html).not.toContain('aria-label="さがす種類"')
    expect(html).not.toContain('食材をくらべる')
    expect(html).not.toContain('くらべる</button>')
    expect(html).toMatch(/<details[^>]*>.*種類から選ぶ/)
  })

  it('種類を決めているときは、さがす前でも切り替えを出す（「すべて」にもどせる）', () => {
    expect(render({ kind: 'food' })).toContain('aria-label="さがす種類"')
  })

  it('さがしたあとは、種類の切り替えと、食材の見出しの「くらべる」を出す', () => {
    const html = render({ query: '肉' })
    expect(html).toContain('aria-label="さがす種類"')
    expect(html).toMatch(/<button[^>]*aria-pressed="false"[^>]*>.*?くらべる<\/button>/)
    expect(html).not.toContain('さがし方の例')
  })
})
