import { describe, expect, it } from 'vitest'
import { BASIC_COLUMNS, chainCode, parseCocoichi, parseMatsuya, parseMcdonalds, parseMisterdonut, parseMos, parsePdfRows, toChainProduct, uniqueItems } from './chains'

// テスト用の架空のメニューと値（実際の各社の値ではない）
const DAY = '2026-12-05'

describe('マクドナルド：ページの表', () => {
  const row = (kind: string, name: string, cells: string[], hidden = false) =>
    `<tr ${hidden ? "class='hidden' " : ''}data-kind='${kind}'>
<td class='p-2'>
<a href='/products/9999/' class='font-normal'>${name}</a>
</td>
${cells.map((c) => `<td>${c}</td>`).join('\n')}
</tr>`

  it('栄養の表の行を読み、アレルギーの表（○ の並び）は読まない', () => {
    const html = [
      row('バーガー', 'テストバーガー®', ['400', '20.0', '15.5', '6.10', '45.0', '8', '2.3', '']),
      row('サイド', 'テストポテト(M)', ['300', '4.0', '15.0', '1.50', '38.0', '0', '0.8', ''], true),
      row('バリスタ', 'テストマカロン', ['80', '1.5', '4.0', '1.00', '9.5', '7', '0.0', ''], true),
      row('ドリンク', 'テストコーラ(S)', ['100', '0.0', '0.0', '0', '25.0', '', '0.0', ''], true),
      row('バーガー', 'テストバーガー®', ['○', '○', '', '', '', '', '', '']),
    ].join('\n')
    const items = parseMcdonalds(html, DAY)
    expect(items.map((i) => [i.name, i.category])).toEqual([
      ['テストバーガー', 'sandwich'],
      ['テストポテト(M)', 'side'],
      ['テストマカロン', 'dessert'],
      ['テストコーラ(S)', 'drink'],
    ])
    expect(items[0].label).toEqual({ energyKcal: 400, protein: 20, fat: 15.5, satFat: 6.1, carb: 45, salt: 2.3 })
    // 糖類が空でも読む
    expect(items[3].label.carb).toBe(25)
  })
})

describe('PDF の表（pdftotext -layout の文字）', () => {
  it('「名前 数字…」の行を読む。3けた区切りのコンマ、注意書きの行の数字は前の行の名前', () => {
    const text = [
      '                      テストメニュー',
      '                                       (kcal)       (g)     (g)            (g)         (g)',
      'テストカレー                                   1,234       30.5         40.0       150.0       4.5',
      'テストカツカレー',
      '＊ライス量「普通」の場合                 1,500      35.0         60.0       160.0       5.0',
      '※ 注意書き 2026年12月1日現在',
    ].join('\n')
    const rows = parsePdfRows(text, BASIC_COLUMNS)
    expect(rows.map((r) => [r.name, r.values.energyKcal, r.values.salt])).toEqual([
      ['テストカレー', 1234, 4.5],
      ['テストカツカレー', 1500, 5],
    ])
    expect(rows[0].section).toBe('テストメニュー')
  })

  it('表の左はしの縦書きの見出しの字は、名前に入れない', () => {
    const rows = parsePdfRows('牛 テスト牛めし（並盛）                  600          18.0   25.0    85.0   3.0   ○   －', BASIC_COLUMNS)
    expect(rows[0].name).toBe('テスト牛めし（並盛）')
  })

  it('モスバーガー：重さと、ミネラル・ビタミン・食物繊維も読む（ナイアシンは当量でないので読まない）', () => {
    const text = [
      '【ハンバーガー】',
      'テストバーガー                                 200.5     400   15.0   18.0    40.0   900     300    40   150   1.5     30    0.10    0.10     2.5      9     0.2     1.0     30     3.0    2.3',
      '【ドリンク】',
      'テストシェイク                                 180.0     200    3.0    6.0    34.0   100     200   140   100   0.0     10    0.05    0.20     0.1      0     0.0     0.5     20     0.4    0.3',
    ].join('\n')
    const items = parseMos(text, 'https://example.com/mos.pdf', DAY)
    expect(items.map((i) => [i.name, i.category, i.grams])).toEqual([
      ['テストバーガー', 'sandwich', 200.5],
      ['テストシェイク', 'drink', 180],
    ])
    expect(items[0].label).toEqual({
      energyKcal: 400,
      protein: 15,
      fat: 18,
      carb: 40,
      potassium: 300,
      calcium: 40,
      iron: 1.5,
      vitaminA: 30,
      vitaminB1: 0.1,
      vitaminB2: 0.1,
      vitaminC: 9,
      vitaminD: 0.2,
      vitaminE: 1,
      fiber: 3,
      salt: 2.3,
    })
  })

  it('ミスタードーナツ：▼の見出しで、ドーナツ・飲茶・ドリンクに分ける', () => {
    const text = [
      '▼テストドーナツ',
      '  テストリング                                     220     1.5   12.0   25.0   0.5',
      '  テストスティック                                 140     2.0    5.0   20.0   0.5',
      '▼飲茶',
      '  テスト汁そば                                     400    15.0   12.0   55.0   5.0',
      '▼カフェオレ',
      '  テストカフェオレ 【マグカップ】                     70     1.5    3.0    8.0   0.1',
    ].join('\n')
    expect(parseMisterdonut(text, 'https://example.com/m.pdf', DAY).map((i) => [i.name, i.category])).toEqual([
      ['テストリング', 'dessert'],
      ['テストスティック', 'dessert'],
      ['テスト汁そば', 'noodle'],
      ['テストカフェオレ 【マグカップ】', 'drink'],
    ])
  })

  it('松屋：定食・丼は bento、みそ汁・玉子などは side', () => {
    const text = ['  テスト定食                  900          30.0   35.0    110.0   5.0   ○', '  テストみそ汁                  30          2.0   1.0    3.0   1.5   －'].join('\n')
    expect(parseMatsuya(text, 'https://example.com/y.pdf', DAY).map((i) => [i.name, i.category])).toEqual([
      ['テスト定食', 'bento'],
      ['テストみそ汁', 'side'],
    ])
  })

  it('CoCo壱番屋：トッピングの見出しの下の名前には「（トッピング）」を付け、ソース類は調味料', () => {
    const text = [
      'テストカレー                                      700       11.0         18.0       126.0       3.4',
      '                        トッピング',
      'やさい                                            80          1.8          1.8      15.5       0.1',
      '【トッピング】テストチーズ                           98          6.4          7.9          0.7       0.5',
      'テストドレッシング（25ｍｌ当り）                      60          0.5          6.0          1.0       0.8',
    ].join('\n')
    expect(parseCocoichi(text, 'https://example.com/c.pdf', DAY).map((i) => [i.name, i.category])).toEqual([
      ['テストカレー', 'bento'],
      ['（トッピング）やさい', 'side'],
      ['（トッピング）テストチーズ', 'side'],
      ['（トッピング）テストドレッシング（25ｍｌ当り）', 'seasoning'],
    ])
  })
})

describe('アプリの市販品の形にする', () => {
  it('jan は chain-<チェーン>-<名前から作る番号>。値は1食あたり、重さがあれば「1食（…g）」', () => {
    const [item] = parseMos(
      'テストバーガー                                 200.5     400   15.0   18.0    40.0   900     300    40   150   1.5     30    0.10    0.10     2.5      9     0.2     1.0     30     3.0    2.3',
      'https://example.com/mos.pdf',
      DAY,
    )
    const p = toChainProduct(item)
    expect(p.jan).toBe(`chain-mos-${chainCode('テストバーガー')}`)
    expect(p).toMatchObject({ name: 'テストバーガー', brand: 'モスバーガー', category: 'sandwich', basis: 'serving', servingLabel: '1食（200.5g）' })
    expect(p.nutrients.energyKcal).toBe(400)
    expect(p.nutrients.alcohol).toBe(0)
    expect(p.nutrients.magnesium).toBeNull()
    expect(p.source).toEqual({ name: 'モスバーガー', url: 'https://example.com/mos.pdf', fetchedAt: DAY })
  })

  it('番号は名前が同じなら毎回同じ。同じ名前のメニューは1つにまとめる', () => {
    expect(chainCode('テストバーガー')).toBe(chainCode('テストバーガー'))
    expect(chainCode('テストバーガー')).not.toBe(chainCode('テストチーズバーガー'))
    const rows = parseMatsuya(['  テスト定食                  900          30.0   35.0    110.0   5.0', '  テスト定食                  950          31.0   36.0    111.0   5.1'].join('\n'), 'https://example.com/y.pdf', DAY)
    expect(uniqueItems(rows).map((i) => i.label.energyKcal)).toEqual([900])
  })
})
