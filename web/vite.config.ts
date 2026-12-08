import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': path.resolve(__dirname, './src') } },
  // `npm run dev` talks to `cargo run` on 7878.
  server: { proxy: { '/api': 'http://127.0.0.1:7878' } },
})
