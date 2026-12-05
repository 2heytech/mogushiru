// 食材のデータ（src/data/catalog.ts が読む）。はじめのページ（食品の検索）は、最初の HTML から読みはじめる（src/pages/sitePages.tsx の preload）。
// ビルドのとき（ブラウザの外）にも読むので、ここにはブラウザで動くものを置かない
export const FOODS_DATA_PATH = '/data/foods.json'
