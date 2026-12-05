import { descriptor as lexical } from './lexical/index.js'
import { descriptor as syntax } from './syntax/index.js'
import { descriptor as semantic } from './semantic/index.js'
import { descriptor as intermediate } from './intermediate/index.js'
import { descriptor as optimization } from './optimization/index.js'
import { descriptor as codeGeneration } from './code-generation/index.js'

export const COMPILER_PHASES = Object.freeze([
  lexical,
  syntax,
  semantic,
  intermediate,
  optimization,
  codeGeneration,
])

export function getPhaseDescriptor(phaseId) {
  return COMPILER_PHASES.find((phase) => phase.id === phaseId) || null
}
