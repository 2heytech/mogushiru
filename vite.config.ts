import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs'
import { defineConfig, type Plugin } from 'vite'
import { isFirstStoreProduct, splitStoreProducts, STORES_FIRST_PATH, STORES_REST_PATH } from './src/data/storeSplit.ts'

// コンビニ・メーカーの商品（public/data/store-products.json）を、先に読む分とあとから読む分の2つに分けて配る（src/data/storeSplit.ts）。
// 分けたファイルはリポジトリに入れず、ビルドのたびに作る（開発用のサーバーでは、たのまれたときに作る）。
// 全部のファイルも、ページの書き出し・テスト・毎月の取り直しの確かめのために、そのまま配る
function storeProductsSplit(): Plugin {
  const split = () => {
    const { products } = JSON.parse(readFileSync('public/data/store-products.json', 'utf8')) as { products: { jan: string }[] }
    const best = new Set((JSON.parse(readFileSync('data/makers/labels.json', 'utf8')) as { items: { jan: string }[] }).items.map((i) => i.jan))
    return splitStoreProducts(products, (p) => isFirstStoreProduct(p, best))
  }
  const files = () => {
    const { first, rest } = split()
    return { [STORES_FIRST_PATH]: JSON.stringify(first), [STORES_REST_PATH]: JSON.stringify(rest) }
  }
  return {
    name: 'store-products-split',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = req.url?.split('?')[0] ?? ''
        if (path !== STORES_FIRST_PATH && path !== STORES_REST_PATH) return next()
        res.setHeader('Content-Type', 'application/json')
        res.end(files()[path])
      })
    },
    generateBundle() {
      for (const [path, source] of Object.entries(files())) this.emitFile({ type: 'asset', fileName: path.slice(1), source })
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss(), storeProductsSplit()],
})
