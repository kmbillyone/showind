import { createRoot } from 'react-dom/client'
import * as maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import App from './App'
import { LanguageProvider } from './lib/LanguageProvider'
import { ThemeProvider } from './lib/ThemeProvider'

maplibregl.setWorkerUrl(maplibreWorkerUrl)

createRoot(document.getElementById('root') as HTMLElement).render(
  <ThemeProvider>
    <LanguageProvider>
      <App />
    </LanguageProvider>
  </ThemeProvider>,
)
