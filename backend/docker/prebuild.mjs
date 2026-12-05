// Image build step (see Dockerfile): prepares files that make browser builds
// faster on a small CPU share. Both are optional; without them the server
// compiles exactly the same programs, only more slowly.
//
//   node docker/prebuild.mjs <output directory>
//
// 1. wasi-iostream.pch and wasi-iostream-eh.pch: <iostream> precompiled with the
//    exact C++ flags of config/compilerConfig.js, without and with exceptions. Parsing <iostream> is most of a C++ build
//    (about 35 of 39 s at 0.1 CPU). The server uses it only for programs that
//    include <iostream> themselves, so no program sees declarations it did not
//    include.
// 2. java-launcher/: unicompiler.runtime.JavaLauncher compiled once here
//    instead of on the first Java build after every start.
import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { WASI_CPP_EH_FLAGS, WASI_CPP_FLAGS } from '../config/compilerConfig.js'
import { environment } from '../config/environment.js'
import { JAVA_RELEASE } from '../services/browserBuildService.js'
import { resolveTool } from '../utils/processRunner.js'

const output = path.resolve(process.argv[2] || '/opt/unicompiler')
mkdirSync(output, { recursive: true })

const header = path.join(output, 'wasi-iostream.h')
writeFileSync(header, '#include <iostream>\n')
const clang = resolveTool('wasi-clang++', environment.wasiSdkPath)
for (const [flags, name] of [[WASI_CPP_FLAGS, 'wasi-iostream.pch'], [WASI_CPP_EH_FLAGS, 'wasi-iostream-eh.pch']]) {
  execFileSync(clang.command, [...clang.prefixArgs, ...flags, '-x', 'c++-header', header, '-o', path.join(output, name)], { stdio: 'inherit' })
}
// The header stays: Clang checks it whenever the PCH is used.

const launcherSource = fileURLToPath(new URL('../runtime/java/unicompiler/runtime/JavaLauncher.java', import.meta.url))
const launcherOutput = path.join(output, 'java-launcher')
rmSync(launcherOutput, { recursive: true, force: true })
execFileSync('javac', ['--release', JAVA_RELEASE, '-proc:none', '-encoding', 'UTF-8', '-d', launcherOutput, launcherSource], { stdio: 'inherit' })
console.log(`Prebuilt files written to ${output}`)
