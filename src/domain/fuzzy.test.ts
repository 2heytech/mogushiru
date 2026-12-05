import { describe, expect, it } from 'vitest'
import { editDistanceWithin, looseKey, romajiToKana, typoAllowance } from './fuzzy'
import { normalizeReading } from './search'

const loose = (s: string) => looseKey(normalizeReading(s))

describe('looseKey', () => {
  it('のばし棒・のばす音・のばさない書き方を同じにする', () => {
    expect(loose('ほーれんそー')).toBe(loose('ほうれんそう'))
    expect(loose('ほうれんそお')).toBe(loose('ほうれんそう'))
    expect(loose('ぎゅーにゅー')).toBe(loose('牛乳'))
    expect(loose('とーふ')).toBe(loose('とうふ'))
    expect(loose('ハンバグ')).toBe(loose('ハンバーグ'))
    expect(loose('まよねいず')).toBe(loose('マヨネーズ'))
  })

  it('小さい字は大きい字に、小さい「っ」は読まない', () => {
    expect(loose('しようゆ')).toBe(loose('しょうゆ'))
    expect(loose('ちよこれーと')).toBe(loose('チョコレート'))
    expect(loose('なとう')).toBe(loose('なっとう'))
    expect(loose('ぶろこりー')).toBe(loose('ブロッコリー'))
  })

  it('同じ音の字・記号をそろえる', () => {
    expect(loose('まよねーづ')).toBe(loose('マヨネーズ'))
    expect(loose('コカコーラ')).toBe(loose('コカ・コーラ'))
  })

  it('ちがう言葉は、ちがうまま', () => {
    expect(loose('さけ')).not.toBe(loose('さき'))
    expect(loose('かき')).not.toBe(loose('かぎ'))
  })
})

describe('romajiToKana', () => {
  it('ヘボン式・訓令式・ワープロのつづりを読む', () => {
    expect(romajiToKana('natto')).toBe('なっと')
    expect(romajiToKana('gyudon')).toBe('ぎゅどん')
    expect(romajiToKana('karaage')).toBe('からあげ')
    expect(romajiToKana('tonkatsu')).toBe('とんかつ')
    expect(romajiToKana('tonkatu')).toBe('とんかつ')
    expect(romajiToKana('chawanmushi')).toBe('ちゃわんむし')
    expect(romajiToKana('tyawanmusi')).toBe('ちゃわんむし')
    expect(romajiToKana('matcha')).toBe('まっちゃ')
  })

  it('ん の書き方', () => {
    expect(romajiToKana('ramen')).toBe('らめん')
    expect(romajiToKana("kin'yoku")).toBe('きんよく')
    expect(romajiToKana('konnyaku')).toBe('こんやく')
    expect(romajiToKana('tempura')).toBe('てんぷら')
    expect(romajiToKana('senbei')).toBe('せんべい')
  })

  it('大文字・全角・空白で区切った言葉', () => {
    expect(romajiToKana('NATTO')).toBe('なっと')
    expect(romajiToKana('ｓｕｓｈｉ')).toBe('すし')
    expect(romajiToKana('miso shiru')).toBe('みそ しる')
  })

  it('ローマ字で読めないものは null', () => {
    expect(romajiToKana('なっとう')).toBeNull()
    expect(romajiToKana('xyz')).toBeNull()
    expect(romajiToKana('qwerty')).toBeNull()
    expect(romajiToKana('7-11')).toBeNull()
    expect(romajiToKana('')).toBeNull()
  })
})

describe('editDistanceWithin', () => {
  it('ことばぜんたいとくらべる', () => {
    expect(editDistanceWithin('あぼがど', 'あぼかど', 1, true)).toBe(1)
    expect(editDistanceWithin('ぶろくり', 'ぶろこり', 1, true)).toBe(1)
    expect(editDistanceWithin('ぶろこり', 'ぶろこり', 1, true)).toBe(0)
    // 長さが max より多くちがえば、そこでやめる
    expect(editDistanceWithin('あ', 'あいうえお', 1, true)).toBe(2)
  })

  it('ことばの途中に入っているか', () => {
    expect(editDistanceWithin('ちよこれど', 'みるくちよこれと', 1)).toBe(1)
    expect(editDistanceWithin('ちよこれと', 'みるくちよこれと', 1)).toBe(0)
    expect(editDistanceWithin('かれら', 'みるくちよこれと', 1)).toBe(2)
  })
})

describe('typoAllowance', () => {
  it('短い言葉は打ちまちがいを許さない', () => {
    expect(typoAllowance(3)).toBe(0)
    expect(typoAllowance(4)).toBe(1)
    expect(typoAllowance(6)).toBe(1)
    expect(typoAllowance(7)).toBe(2)
  })
})
