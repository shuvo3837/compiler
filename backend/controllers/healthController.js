import { getToolchainAvailability } from '../services/toolchainService.js'

export async function healthController(req, res, next) {
  try {
    const toolchain = await getToolchainAvailability()
    res.json({
      status: 'ok',
      backendStatus: 'online',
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
      toolchainError: toolchain.error,
    })
  } catch (error) {
    next(error)
  }
}
