import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Bind to IPv4 loopback so both http://localhost:5173 and http://127.0.0.1:5173
// work on Windows (a plain "localhost" bind can end up IPv6-only). strictPort
// stops Vite from silently moving to another port that the backend's CORS
// allowlist does not include.
export default defineConfig({
  plugins: [react()],
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
  preview: { host: '127.0.0.1', port: 4173, strictPort: true },
})
