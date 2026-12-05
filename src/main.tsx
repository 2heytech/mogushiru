import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { ErrorBoundary } from './components/ErrorBoundary'
import { FONT_WAIT_MAX_MS, loadFonts } from './fonts'

// 本文の書体は、食材のデータを読み終えてから読む（src/fonts.ts）。データの読み込みが止まっていても、しばらくしたら読む
setTimeout(loadFonts, FONT_WAIT_MAX_MS)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
)
