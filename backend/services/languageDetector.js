import path from 'node:path'
import { SUPPORTED_LANGUAGES } from '../config/compilerConfig.js'

export function detectLanguage(filename) {
  const extension = path.extname(filename).toLowerCase()
  return SUPPORTED_LANGUAGES[extension] || null
}
