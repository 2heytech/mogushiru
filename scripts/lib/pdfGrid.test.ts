import { describe, expect, it } from 'vitest'
import { hasVerticalText, parseBbox, parseSizedTable, sizeRank, unitGrams, type GridOptions } from './pdfGrid'

// pdftotext -bbox の形の、架空の表（数字も架空）
const word = (x: number, y: number, text: string) => `<word xMin="${x}" yMin="${y - 4}" xMax="${x + 20}" yMax="${y + 4}">${text}</word>`
const numbers = (y: number, values: number[]) => values.map((v, i) => word(305 + i * 55, y, String(v))).join('\n')
const page = (words: string[]) => `<page width="600.000000" height="800.000000">\n${words.join('\n')}\n</page>`

const header = [word(300, 100, '(kcal)'), word(214, 90, 'サイズ')]
const JAPANESE = page([
  ...header,
  // テスト丼：3行（ミニ・並盛・大盛）。名前は、まん中の行と同じ高さ
  word(214, 120, 'ミニ'),
  numbers(120, [400, 10.1, 12.2, 60.3, 1.4]),
  word(214, 132, '並盛'),
  word(100, 132, 'テスト丼'),
  numbers(132, [600, 15.1, 18.2, 90.3, 2.1]),
  word(214, 144, '大盛'),
  numbers(144, [800, 20.1, 24.2, 120.3, 2.8]),
  // テスト皿：2行。名前は、行と行のあいだ
  word(214, 156, '並盛'),
  numbers(156, [300, 14.1, 20.2, 5.3, 1.7]),
  word(100, 162, 'テスト皿'),
  word(214, 168, '大盛'),
  numbers(168, [400, 18.1, 26.2, 7.3, 2.2]),
  // 1行だけのもの（量の言葉つき）
  word(100, 180, 'テストサラダ'),
  word(214, 180, '1皿'),
  numbers(180, [20, 1.1, 0.2, 3.3, 0.4]),
  // 注意書き・左はしの縦書きの見出し・名前のない行
  word(100, 192, '※テストの注意書きです'),
  word(60, 120, 'テ'),
  word(60, 136, 'ス'),
  word(60, 152, 'ト'),
  numbers(204, [10, 0.1, 0.1, 0.1, 0.1]),
])
// 英語の表（読まない）
const ENGLISH = page([...header, word(100, 120, 'Test Bowl'), word(214, 120, 'M'), numbers(120, [600, 15, 18, 90, 2])])
const OPTIONS: GridOptions = { columns: ['energyKcal', 'protein', 'fat', 'carb', 'salt'], nameX: 0.16, sizeX: 0.345 }

describe('pdfGrid：大きさの行がいくつもある表を、文字の位置から読む', () => {
  it('同じメニューの行（大きさが小さい順）に、まん中にある名前を付ける。注意書きと見出しは名前にしない', () => {
    const { rows, skipped } = parseSizedTable(parseBbox(`<doc>${JAPANESE}${ENGLISH}</doc>`), OPTIONS)
    expect(rows.map((r) => r.name)).toEqual(['テスト丼（ミニ）', 'テスト丼（並盛）', 'テスト丼（大盛）', 'テスト皿（並盛）', 'テスト皿（大盛）', 'テストサラダ（1皿）'])
    expect(rows[1].values).toEqual({ energyKcal: 600, protein: 15.1, fat: 18.2, carb: 90.3, salt: 2.1 })
    expect(rows[3].menu).toBe('テスト皿')
    // 名前の分からない行は入れずに知らせる。英語のページは読まない
    expect(skipped).toHaveLength(1)
  })

  it('大きさの並び：並びがもどったら別のメニュー。量の言葉（1皿・5ｇ）は大きさではない', () => {
    expect(sizeRank('並盛')!.rank).toBeLessThan(sizeRank('大盛')!.rank)
    expect(sizeRank('アタマの大盛')!.rank).toBeLessThan(sizeRank('大盛')!.rank)
    expect(sizeRank('ごはん少なめ')!.rank).toBeLessThan(sizeRank('並盛')!.rank)
    expect(sizeRank('メガ')!.rank).toBeLessThan(sizeRank('ごはんミニ肉２倍')!.rank)
    expect(sizeRank('２倍盛')).toEqual({ family: 'bowl', rank: 12 })
    expect(sizeRank('三人前')).toEqual({ family: 'people', rank: 3 })
    expect(sizeRank('２個')).toEqual({ family: '個', rank: 2 })
    expect(sizeRank('1皿')).toBeNull()
    expect(unitGrams('5ｇ')).toBe(5)
    expect(unitGrams('1パック')).toBeNull()
  })

  it('1字ずつ縦に書いた見出しを見つける', () => {
    const [p] = parseBbox(page([word(60, 100, '地'), word(61, 120, '域'), word(60, 140, '限'), word(60, 160, '定'), word(300, 100, '(kcal)')]))
    expect(hasVerticalText(p, '地域限定')).toBe(true)
    expect(hasVerticalText(p, '沖縄')).toBe(false)
  })
})
