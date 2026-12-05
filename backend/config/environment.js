import 'dotenv/config'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const configDirectory = path.dirname(fileURLToPath(import.meta.url))
export const BACKEND_ROOT = path.resolve(configDirectory, '..')

function positiveInteger(value, fallback) {
  const parsed = Number.parseInt(value, 10)
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback
}

// The Vite dev server (5173) and `vite preview` (4173) may be opened through
// either loopback name; browsers treat localhost and 127.0.0.1 as different origins.
export const DEFAULT_CORS_ORIGINS = Object.freeze([
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:4173',
  'http://127.0.0.1:4173',
])

export function parseCorsOrigins(value) {
  const origins = (value || '')
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean)
  return origins.length ? origins : [...DEFAULT_CORS_ORIGINS]
}

export const environment = Object.freeze({
  port: positiveInteger(process.env.PORT, 3001),
  nodeEnvironment: process.env.NODE_ENV || 'development',
  corsOrigins: parseCorsOrigins(process.env.CORS_ORIGINS),
})
