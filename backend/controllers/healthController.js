import { environment } from '../config/environment.js'
import { checkJudge0Languages, judge0Configured } from '../services/judge0Service.js'
import { getToolchainAvailability } from '../services/toolchainService.js'

export function liveController(req, res) {
  res.json({ status: 'ok', backendStatus: 'online' })
}

export async function executionHealthController(req, res, next) {
  try {
    if (environment.executionProvider !== 'judge0') {
      return res.json({ executionProvider: environment.executionProvider, judge0: null })
    }
    res.json({ executionProvider: 'judge0', judge0: await checkJudge0Languages() })
  } catch (error) {
    next(error)
  }
}

export async function healthController(req, res, next) {
  try {
    const toolchain = await getToolchainAvailability()
    res.json({
      status: 'ok',
      backendStatus: 'online',
      environment: environment.nodeEnvironment,
      toolchainMode: environment.toolchainMode,
      executionProvider: environment.executionProvider,
      executionConfigured: environment.executionProvider === 'judge0'
        ? judge0Configured()
        : environment.executionProvider === 'browser'
          ? toolchain.wasiClang.available && toolchain.wasiClang.supported
            && toolchain.javaCompiler.available && toolchain.javaCompiler.supported
          : toolchain.sandboxAvailable,
      sandboxAvailable: toolchain.sandboxAvailable,
      compilerAvailability: {
        gcc: toolchain.gcc.available && toolchain.gcc.supported,
        gpp: toolchain.gpp.available && toolchain.gpp.supported,
        clang: toolchain.clang.available && toolchain.clang.supported,
        clangpp: toolchain.clangpp.available && toolchain.clangpp.supported,
        javaCompiler: toolchain.javaCompiler.available && toolchain.javaCompiler.supported,
      },
      compilerInstalled: {
        gcc: toolchain.gcc.available,
        gpp: toolchain.gpp.available,
        clang: toolchain.clang.available,
        clangpp: toolchain.clangpp.available,
        javaCompiler: toolchain.javaCompiler.available,
      },
      compilerSupport: {
        gcc: toolchain.gcc.supported,
        gpp: toolchain.gpp.supported,
        clang: toolchain.clang.supported,
        clangpp: toolchain.clangpp.supported,
        javaCompiler: toolchain.javaCompiler.supported,
      },
      gccVersion: toolchain.gcc.version,
      gppVersion: toolchain.gpp.version,
      clangVersion: toolchain.clang.version,
      clangppVersion: toolchain.clangpp.version,
      javaCompilerAvailable: toolchain.javaCompiler.available && toolchain.javaCompiler.supported,
      javaRuntimeAvailable: toolchain.java.available && toolchain.java.supported,
      javaVersion: toolchain.java.version,
      wasiClangAvailable: toolchain.wasiClang.available && toolchain.wasiClang.supported,
      wasiClangVersion: toolchain.wasiClang.version,
      toolchainError: toolchain.error,
    })
  } catch (error) {
    next(error)
  }
}
