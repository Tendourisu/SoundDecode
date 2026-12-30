import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
// The portable snapshot embeds one script and one stylesheet.
export default defineConfig(({ mode }) => ({
  base: mode === 'pages' ? './' : '/',
  define: { __SD_PAGES__: JSON.stringify(mode === 'pages') },
  plugins: [react()],
  build: {
    cssCodeSplit: false,
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
}))
