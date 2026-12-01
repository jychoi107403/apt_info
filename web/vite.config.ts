import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// Cloudflare Pages 및 로컬 개발 서버 설정
export default defineConfig({
  plugins: [react(), tailwindcss()],
})
