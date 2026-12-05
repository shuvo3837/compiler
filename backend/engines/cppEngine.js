import { CPP_FLAGS } from '../config/compilerConfig.js'
import { analyzeCpp } from '../compiler-analysis/adapters/cppAdapter.js'
import { createCEngine } from './cEngine.js'

const engine = createCEngine({ compiler: 'g++', flags: CPP_FLAGS, analyzer: analyzeCpp })

export const cppEngine = {
  ...engine,
  compiler: 'g++',
}