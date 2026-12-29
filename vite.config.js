import { defineConfig } from 'vite'
import basicSsl from '@vitejs/plugin-basic-ssl'

// https in development, because phones block the camera on plain http
export default defineConfig(({ command }) => ({
  plugins: command === 'serve' && !process.env.NO_SSL ? [basicSsl()] : [],
  build: { target: 'es2022', chunkSizeWarningLimit: 4000, rollupOptions: { input: ['index.html', 'create.html', 'print.html'] } },
}))
