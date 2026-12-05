import { MINIMUM_TOOL_VERSIONS, TOOLCHAIN_IMAGE } from '../config/compilerConfig.js'
import { runHostProcess, runTool } from '../utils/processRunner.js'
import { AppError } from '../utils/appError.js'

let availabilityCache = null
let cacheExpiresAt = 0
let availabilityPromise = null

function commandText(result) {
  return `${result.stdout}${result.stderr}`.trim()
}

export function parseMajorVersion(version) {
  const match = version.match(/(?:^|[^0-9])(\d+)\.\d+/)
  return match ? Number(match[1]) : null
}

function compilerStatus(result, key) {
  const version = result.exitCode === 0 ? commandText(result) : null
  const majorVersion = version ? parseMajorVersion(version) : null
  const minimumMajorVersion = MINIMUM_TOOL_VERSIONS[key]
  return {
    available: result.exitCode === 0,
    supported: result.exitCode === 0 && majorVersion !== null && majorVersion >= minimumMajorVersion,
    version,
    majorVersion,
    minimumMajorVersion,
  }
}

async function checkAvailability() {
  const empty = {
    sandboxAvailable: false,
    gcc: compilerStatus({ exitCode: 127 }, 'gcc'),
    gpp: compilerStatus({ exitCode: 127 }, 'gpp'),
    javaCompiler: compilerStatus({ exitCode: 127 }, 'javaCompiler'),
    java: compilerStatus({ exitCode: 127 }, 'java'),
    clang: compilerStatus({ exitCode: 127 }, 'clang'),
    clangpp: compilerStatus({ exitCode: 127 }, 'clangpp'),
    error: null,
  }

  try {
    const daemon = await runHostProcess(['info', '--format', '{{.ServerVersion}}'], {
      timeoutMs: 3_000,
      maxOutputBytes: 4_096,
    })
    if (daemon.exitCode !== 0) {
      empty.error = commandText(daemon) || 'Docker daemon is unavailable.'
      return empty
    }

    const image = await runHostProcess([
      'image', 'inspect', '--format', '{{.Id}}', TOOLCHAIN_IMAGE,
    ], { timeoutMs: 3_000, maxOutputBytes: 4_096 })
    if (image.exitCode !== 0) {
      empty.sandboxAvailable = true
      empty.error = `Required local toolchain image "${TOOLCHAIN_IMAGE}" is not installed.`
      return empty
    }

    empty.sandboxAvailable = true
    await Promise.all([
      ['gcc', 'gcc', ['--version']],
      ['gpp', 'g++', ['--version']],
      ['javaCompiler', 'javac', ['-version']],
      ['java', 'java', ['--version']],
      ['clang', 'clang', ['--version']],
      ['clangpp', 'clang++', ['--version']],
    ].map(async ([key, tool, args]) => {
      try {
        const result = await runTool(tool, args, null, { timeoutMs: 4_000, maxOutputBytes: 8_192 })
        empty[key] = compilerStatus(result, key)
      } catch {
        empty[key] = compilerStatus({ exitCode: 127 }, key)
      }
    }))
  } catch (error) {
    empty.error = error.message
  }
  const unsupported = Object.entries(empty)
    .filter(([key, status]) => MINIMUM_TOOL_VERSIONS[key] && status.available && !status.supported)
    .map(([key, status]) => `${key} ${status.version} (minimum major ${status.minimumMajorVersion})`)
  if (!empty.error && unsupported.length) {
    empty.error = `Unsupported compiler/tool versions: ${unsupported.join(', ')}.`
  }
  return empty
}

export async function getToolchainAvailability({ refresh = false } = {}) {
  if (!refresh && availabilityCache && cacheExpiresAt > Date.now()) return availabilityCache
  if (!availabilityPromise) {
    availabilityPromise = checkAvailability()
      .then((result) => {
        availabilityCache = result
        cacheExpiresAt = Date.now() + 5_000
        return result
      })
      .finally(() => {
        availabilityPromise = null
      })
  }
  return availabilityPromise
}

export async function requireCompiler(language) {
  const availability = await getToolchainAvailability()
  const toolKey = language.compiler === 'g++' ? 'gpp'
    : language.compiler === 'javac' ? 'javaCompiler'
      : 'gcc'
  if (!availability.sandboxAvailable || !availability[toolKey].available) {
    throw new AppError(503, 'COMPILER_UNAVAILABLE',
      availability.error || `The required ${language.compiler} compiler is not available in the isolated toolchain.`)
  }
  if (!availability[toolKey].supported) {
    throw new AppError(503, 'UNSUPPORTED_COMPILER_VERSION',
      `${language.compiler} version ${availability[toolKey].version} is unsupported; major version ${availability[toolKey].minimumMajorVersion} or newer is required.`)
  }
  return availability
}

export function clearToolchainCache() {
  availabilityCache = null
  cacheExpiresAt = 0
  availabilityPromise = null
}
