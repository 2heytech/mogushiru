import { Fragment, type ReactNode } from 'react'
import { VIEW_FEATURE, VIEW_PATH, type Feature, type View } from '../routes'
import { inAppLink } from './inAppLink'
import { UiIcon } from './UiIcon'

// アプリの上のメニュー（食品を調べる・栄養バランス・成分ランキング）。アプリ（App.tsx）と、アプリが動きだすまでの最初の HTML
// （StaticLayout.tsx の AppFallback）の両方で使う。最初の HTML にも同じ形で置いて、アプリが動きだしたときに下の中身が動かないようにする。
// onChange がないとき（最初の HTML）は、ふつうのリンク

// lg（ヘッダーに1段で並べる幅）は、「栄養の目安を設定」のボタンと並ぶので少し小さく
const ICON_CLASS = 'h-6 w-6 shrink-0 sm:h-9 sm:w-9 lg:h-7 lg:w-7 xl:h-9 xl:w-9'

// 上のメニュー（3つ）。title の | は狭い画面で折り返してよい位置。いつも上に並べて、いまどれを見ているかと、ほかに何があるかが分かるようにする。
// 名前は、幅320pxのスマホでも3つ並んで収まる短さにする（「1日の栄養バランスを確認」→「栄養バランス」など）。
// 「料理をアレンジ」は、ここには出さない：栄養バランスの中の画面にして、1日の食事・最初の画面から入る（その画面を見ているあいだは、
// 「栄養バランス」を選んだ形にする。routes.ts の VIEW_FEATURE）
// 並びは「食品を調べる」が先（トップ / が食品の検索。2026-12 の見直し）
const FEATURES: { view: Feature; icon: ReactNode; title: string; lead: string }[] = [
  { view: 'foods', icon: <UiIcon name="search" className={ICON_CLASS} />, title: '食品を|調べる', lead: '名前でさがして栄養素を見る' },
  { view: 'menu', icon: <UiIcon name="menu" className={ICON_CLASS} />, title: '栄養|バランス', lead: '朝・昼・晩の料理を選んで確かめる' },
  { view: 'ranking', icon: <UiIcon name="ranking" className={ICON_CLASS} />, title: '成分|ランキング', lead: '成分の多い食品を順に見る' },
]

// いま見ている画面のメニューか。そのメニューの画面そのもの（押しても移らない）なら 'page'、中の別の画面（料理をアレンジ）なら 'true'
const featureCurrent = (feature: Feature, view: View): 'page' | 'true' | undefined => (VIEW_FEATURE[view] !== feature ? undefined : view === feature ? 'page' : 'true')

// 広い画面（lg）ではロゴと「栄養の目安を設定」の間に1段で並べる小さな形
export function FeatureTabsCompact({ view, onChange }: { view: View; onChange?: (v: View) => void }) {
  return (
    <nav aria-label="機能の切り替え" className="flex gap-1.5 xl:gap-2">
      {FEATURES.map((f) => {
        const current = featureCurrent(f.view, view)
        const active = Boolean(current)
        return (
          <a
            key={f.view}
            href={VIEW_PATH[f.view]}
            aria-current={current}
            onClick={onChange && ((e) => inAppLink(e, () => onChange(f.view)))}
            title={f.lead}
            // いまいるメニューは、サンゴ色でぬる（ほかのタブと同じ見せ方。白いままだと、となりと見分けにくい）
            className={`flex min-h-12 items-center gap-1.5 rounded-full border-2 pr-3 pl-2 text-sm font-bold whitespace-nowrap transition xl:pr-4 ${
              active ? 'border-coral bg-coral text-ink-strong shadow-sm' : 'border-transparent bg-white/60 text-ink hover:bg-white'
            }`}
          >
            {f.icon}
            {f.title.replaceAll('|', '')}
          </a>
        )
      })}
    </nav>
  )
}

export function FeatureTabs({ view, onChange }: { view: View; onChange?: (v: View) => void }) {
  return (
    <nav aria-label="機能の切り替え" className="mb-3 grid grid-cols-3 gap-1.5 sm:mb-4 sm:gap-2 lg:hidden">
      {FEATURES.map((f) => {
        const current = featureCurrent(f.view, view)
        const active = Boolean(current)
        return (
          <a
            key={f.view}
            href={VIEW_PATH[f.view]}
            aria-current={current}
            onClick={onChange && ((e) => inAppLink(e, () => onChange(f.view)))}
            className={`block min-h-14 rounded-2xl border-2 px-0.5 py-1.5 text-center transition sm:min-h-16 sm:px-4 sm:py-2 sm:text-left ${
              active ? 'border-coral bg-coral text-ink-strong shadow-sm' : 'border-transparent bg-white/60 text-ink-soft hover:bg-white'
            }`}
          >
            {/* スマホは3つ並ぶので、アイコンの下に名前だけ。広い画面では横並びに説明も添える */}
            <span
              className={`flex flex-col items-center gap-0.5 text-2xs leading-[1.3] font-bold tracking-tight sm:flex-row sm:gap-1.5 sm:text-sm sm:tracking-normal lg:text-base lg:whitespace-nowrap ${active ? 'text-ink-strong' : 'text-ink'}`}
            >
              {f.icon}
              <span className="[word-break:keep-all]">
                {f.title.split('|').map((part, i) => (
                  <Fragment key={part}>
                    {i > 0 && <wbr />}
                    {part}
                  </Fragment>
                ))}
              </span>
            </span>
            <span className="mt-0.5 hidden text-xs leading-snug sm:block">{f.lead}</span>
          </a>
        )
      })}
    </nav>
  )
}
