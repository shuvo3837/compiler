// The real HTTP server with EXECUTION_PROVIDER=browser: /api/run only compiles
// (wasi-sdk Clang for C/C++, javac + launcher JAR for Java) and returns the build
// for the visitor's browser. Needs wasi-sdk and a JDK, as in the production image:
//   docker run --rm -v "$PWD/test:/app/test" unicompiler-backend node --test test/browser.integration.test.js
// Elsewhere the build tests are skipped.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { isSafeEntryName } from '../utils/zipArchive.js'

let api
let backend
let ready = false
const SKIP = 'wasi-sdk (WASI_SDK_PATH) and javac are required, as in the production image.'

before(async () => {
  Object.assign(process.env, {
    EXECUTION_PROVIDER: 'browser',
    RATE_LIMIT_PER_MINUTE: '1000',
    BROWSER_TIME_LIMIT_MS: '7000',
  })
  const { createApp } = await import('../server.js')
  backend = createApp().listen(0, '127.0.0.1')
  await new Promise((resolve) => backend.once('listening', resolve))
  api = `http://127.0.0.1:${backend.address().port}`
  const health = await (await fetch(`${api}/api/health`)).json()
  ready = health.executionConfigured === true
})

after(async () => {
  await new Promise((resolve) => backend?.close(resolve))
})

const run = async (filename, sourceCode, stdin = '') => {
  const response = await fetch(`${api}/api/run`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ filename, sourceCode, stdin }),
  })
  return { status: response.status, body: await response.json() }
}

/** Entry names of a stored (uncompressed) ZIP, read from its central directory. */
function zipEntries(buffer) {
  const names = []
  let offset = buffer.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]))
  const count = buffer.readUInt16LE(offset + 10)
  offset = buffer.readUInt32LE(offset + 16)
  for (let i = 0; i < count; i++) {
    const nameLength = buffer.readUInt16LE(offset + 28)
    const extra = buffer.readUInt16LE(offset + 30)
    const comment = buffer.readUInt16LE(offset + 32)
    names.push(buffer.toString('utf8', offset + 46, offset + 46 + nameLength))
    offset += 46 + nameLength + extra + comment
  }
  return names
}

test('health reports the browser provider', async () => {
  const health = await (await fetch(`${api}/api/health`)).json()
  assert.equal(health.executionProvider, 'browser')
  assert.equal(typeof health.wasiClangAvailable, 'boolean')
  const execution = await (await fetch(`${api}/api/health/execution`)).json()
  assert.deepEqual(execution, { executionProvider: 'browser', judge0: null })
})

test('C compiles to a WASI module that only imports WASI', async (t) => {
  if (!ready) { t.skip(SKIP); return }
  const { status, body } = await run('main.c', '#include <stdio.h>\nint main(void) { puts("hi"); return 0; }\n', 'ignored')
  assert.equal(status, 200)
  assert.equal(body.executionProvider, 'browser')
  assert.equal(body.compilationStatus, 'success')
  assert.equal(body.executionStatus, 'pending')
  assert.equal(body.stdout, '')
  assert.match(body.browserToolchain, /clang version \d+.*wasi-sdk.*wasm32-wasip1/)
  const build = body.browserExecution
  assert.equal(build.kind, 'wasi')
  assert.equal(build.format, 'wasm32-wasip1')
  assert.deepEqual(build.limits, { timeLimitMs: 7000, maxOutputBytes: 1024 * 1024, memoryLimitMb: 256 })
  const module = await WebAssembly.compile(Buffer.from(build.wasmBase64, 'base64'))
  const imports = WebAssembly.Module.imports(module)
  assert.ok(imports.length > 0)
  for (const entry of imports) assert.equal(entry.module, 'wasi_snapshot_preview1', entry.name)
  assert.ok(WebAssembly.Module.exports(module).some((entry) => entry.name === '_start'))
  // The memory limit is enforced by the linker (--max-memory).
  const memory = WebAssembly.Module.exports(module).find((entry) => entry.kind === 'memory')
  assert.ok(memory)
})

/** Ids of the sections of a WebAssembly binary (13 is the tag section of exception handling). */
function sectionIds(binary) {
  const ids = []
  let offset = 8
  const leb = () => {
    let value = 0
    let shift = 0
    let byte
    do { byte = binary[offset++]; value |= (byte & 0x7f) << shift; shift += 7 } while (byte & 0x80)
    return value >>> 0
  }
  while (offset < binary.length) {
    ids.push(binary[offset++])
    const size = leb() // read before adding: leb() moves offset past the size
    offset += size
  }
  return ids
}

test('C++ without try/throw/catch is built without exceptions (runs in every browser)', async (t) => {
  if (!ready) { t.skip(SKIP); return }
  const { body } = await run('main.cpp', '#include <iostream>\n#include <vector>\nint main() { std::vector<int> v{1}; std::cout << v.at(0) << "\\n"; }\n')
  assert.equal(body.compilationStatus, 'success', body.compilationErrors)
  assert.equal(body.browserExecution.exceptions, false)
  const binary = Buffer.from(body.browserExecution.wasmBase64, 'base64')
  assert.ok(!sectionIds(binary).includes(13), 'no exception tags')
  await WebAssembly.compile(binary)
})

test('C++ with exceptions compiles to WebAssembly exception handling', async (t) => {
  if (!ready) { t.skip(SKIP); return }
  const source = '#include <iostream>\n#include <stdexcept>\nint main() {\n  try { throw std::runtime_error("x"); }\n  catch (const std::exception& e) { std::cout << e.what() << "\\n"; }\n}\n'
  const { body } = await run('main.cpp', source)
  assert.equal(body.compilationStatus, 'success', body.compilationErrors)
  assert.equal(body.browserExecution.exceptions, true)
  const binary = Buffer.from(body.browserExecution.wasmBase64, 'base64')
  assert.equal(binary.subarray(0, 4).toString('hex'), '0061736d')
  assert.ok(sectionIds(binary).includes(13), 'exception tags present')
})

test('Java compiles to a JAR with the launcher, including packages', async (t) => {
  if (!ready) { t.skip(SKIP); return }
  const { body } = await run('Hello.java', 'package demo.app;\npublic class Hello {\n  static class Inner {}\n  public static void main(String[] a) { System.out.println(new Inner()); }\n}\n')
  assert.equal(body.compilationStatus, 'success', body.compilationErrors)
  assert.match(body.browserToolchain, /javac .*--release 17.*CheerpJ/)
  const build = body.browserExecution
  assert.equal(build.kind, 'jvm')
  assert.equal(build.javaVersion, 17)
  assert.equal(build.launcherClass, 'unicompiler.runtime.JavaLauncher')
  assert.equal(build.mainClass, 'demo.app.Hello')
  const entries = zipEntries(Buffer.from(build.jarBase64, 'base64'))
  for (const name of ['unicompiler/runtime/JavaLauncher.class', 'demo/app/Hello.class', 'demo/app/Hello$Inner.class']) {
    assert.ok(entries.includes(name), `${name} in ${entries.join(', ')}`)
  }
})

test('compile errors are reported and nothing is built', async (t) => {
  if (!ready) { t.skip(SKIP); return }
  for (const [filename, source, pattern] of [
    ['bad.c', 'int main(void) { return x; }\n', /undeclared identifier 'x'/],
    ['bad.cpp', 'int main() { undefined_call(); }\n', /undeclared identifier 'undefined_call'/],
    ['Bad.java', 'public class Bad { public static void main(String[] a) { int x = "s"; } }\n', /incompatible types/],
  ]) {
    const { status, body } = await run(filename, source)
    assert.equal(status, 200)
    assert.equal(body.success, false)
    assert.equal(body.compilationStatus, 'failed')
    assert.equal(body.executionStatus, 'not_run')
    assert.equal(body.browserExecution, undefined)
    assert.match(body.compilationErrors, pattern)
    assert.doesNotMatch(body.compilationErrors, /unicompiler-workspaces/)
  }
})

test('C++ with <iostream> (precompiled in the image) reports its own errors and lines', async (t) => {
  if (!ready) { t.skip(SKIP); return }
  const ok = await run('io.cpp', '#include <iostream>\n#include <vector>\nint main() { std::vector<int> v{1, 2}; std::cout << v.size() << "\\n"; }\n')
  assert.equal(ok.body.compilationStatus, 'success', ok.body.compilationErrors)
  const bad = await run('io.cpp', '// comment\n#include <iostream>\nint main() {\n  std::cout << missing_name;\n}\n')
  assert.equal(bad.body.compilationStatus, 'failed')
  assert.match(bad.body.compilationErrors, /io\.cpp:4:16: error: use of undeclared identifier 'missing_name'/)
  assert.doesNotMatch(bad.body.compilationErrors, /pch|precompiled/i)
  // A program that does not include <iostream> does not get it.
  const without = await run('no.cpp', 'int main() { std::cout << 1; }\n')
  assert.equal(without.body.compilationStatus, 'failed')
  assert.match(without.body.compilationErrors, /use of undeclared identifier 'std'/)
})

test('JAR entry names are restricted to safe relative paths', () => {
  for (const name of ['a/B.class', 'unicompiler/runtime/JavaLauncher.class', 'Hello$Inner.class', 'META-INF/MANIFEST.MF']) {
    assert.equal(isSafeEntryName(name), true, name)
  }
  for (const name of ['', '/abs.class', '../x.class', 'a/../b.class', 'a//b.class', './a.class', 'a\\b.class', 'a b.class', 'x'.repeat(600)]) {
    assert.equal(isSafeEntryName(name), false, name)
  }
})
