import { describe, expect, it } from 'vitest'
import { readStaticSearch, STATIC_SEARCH_ID } from './staticSearch'

const docWith = (input: { value: string } | null, focused = false) => {
  const el = input ? { id: STATIC_SEARCH_ID, ...input } : null
  return {
    getElementById: (id: string) => (id === STATIC_SEARCH_ID ? (el as unknown as HTMLElement) : null),
    activeElement: (focused ? el : null) as unknown as Element,
  }
}

describe('最初の HTML の検索の欄を引きつぐ', () => {
  it('打った字と、打っている途中だったかを読む', () => {
    expect(readStaticSearch(docWith({ value: '納豆' }, true))).toEqual({ value: '納豆', focused: true })
    expect(readStaticSearch(docWith({ value: 'ごはん' }))).toEqual({ value: 'ごはん', focused: false })
  })

  it('欄のないページ・ブラウザの外では空', () => {
    expect(readStaticSearch(docWith(null))).toEqual({ value: '', focused: false })
    expect(readStaticSearch(undefined)).toEqual({ value: '', focused: false })
  })
})
