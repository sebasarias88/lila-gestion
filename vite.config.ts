import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { cloudflare } from '@cloudflare/vite-plugin'

export default defineConfig({
  base: './',
  plugins: [
    react(),
    tailwindcss(),
    // Runs the API Worker (assistant, Telegram) inside `pnpm dev`. Local dev never
    // connects to the Cloudflare account: the AI answers for real only once deployed.
    // With ASSISTANT_FAKE=on in .dev.vars the assistant gives a test reply locally.
    cloudflare({ remoteBindings: false }),
  ],
  resolve: { alias: { '@': '/src' } },
  build: { chunkSizeWarningLimit: 800 },
})
