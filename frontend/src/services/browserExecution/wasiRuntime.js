// A small WASI (preview 1) host for C/C++ programs compiled by wasi-sdk.
//
// It provides what wasi-libc programs need: standard input from a string,
// standard output and error, clocks, random numbers, sleep (poll_oneoff) and
// exit. There is no file system and no network: open() and similar calls fail
// as they would for a program with no access rights. It has no dependencies,
// so it runs in a Web Worker and in Node.js (for tests).

export const ERRNO = Object.freeze({
  SUCCESS: 0, BADF: 8, INVAL: 28, NOENT: 44, NOSYS: 52, SPIPE: 70, NOTCAPABLE: 76,
})

const FILETYPE_CHARACTER_DEVICE = 2
const RIGHT_FD_SEEK = 1n << 2n
const RIGHT_FD_TELL = 1n << 5n
// Standard streams are character devices without seek/tell rights, so wasi-libc
// treats them as terminals: stdout is line-buffered and output appears promptly.
const STDIO_RIGHTS = 0xFFFFFFFFFFFFFFFFn & ~(RIGHT_FD_SEEK | RIGHT_FD_TELL)
const EVENTTYPE_CLOCK = 0
const EVENTTYPE_FD_READ = 1
const EVENTTYPE_FD_WRITE = 2
const SUBCLOCKFLAG_ABSTIME = 1

/** Thrown by proc_exit to unwind out of the program. */
export class ProcessExit extends Error {
  constructor(code) {
    super(`exit ${code}`)
    this.code = code
  }
}

/** Thrown when the program writes more than the output limit. */
export class OutputLimitExceeded extends Error {
  constructor(limit) {
    super(`Output exceeded the ${limit} byte limit.`)
    this.limit = limit
  }
}

/**
 * @param {object} options
 * @param {Uint8Array} [options.stdin] all standard input, available from the start
 * @param {(fd: number, text: string) => void} options.onOutput receives decoded stdout (1) / stderr (2) text
 * @param {number} [options.maxOutputBytes]
 * @param {string[]} [options.args]
 */
export function createWasiHost({
  stdin = new Uint8Array(0),
  onOutput,
  maxOutputBytes = 1024 * 1024,
  args = ['program'],
  now = () => performance.now(),
  randomFill = (bytes) => crypto.getRandomValues(bytes),
}) {
  let memory = null
  let stdinOffset = 0
  let outputBytes = 0
  const startedAt = now()
  const decoders = { 1: new TextDecoder('utf-8'), 2: new TextDecoder('utf-8') }
  const pending = { 1: '', 2: '' }

  const view = () => new DataView(memory.buffer)
  const bytes = () => new Uint8Array(memory.buffer)
  const encoder = new TextEncoder()
  const encodedArgs = args.map((arg) => encoder.encode(`${arg}\0`))

  // Every fd_write is forwarded at once: the C library already buffers, so a write
  // here is the program flushing, and it must reach the page even if the program
  // then loops forever. The page throttles how often it redraws.
  function flush() {
    for (const fd of [1, 2]) {
      if (pending[fd]) {
        onOutput(fd, pending[fd])
        pending[fd] = ''
      }
    }
  }

  function finish() {
    for (const fd of [1, 2]) pending[fd] += decoders[fd].decode()
    flush()
  }

  function iovecs(iovs, count) {
    const dv = view()
    const list = []
    for (let i = 0; i < count; i++) {
      list.push({ ptr: dv.getUint32(iovs + i * 8, true), len: dv.getUint32(iovs + i * 8 + 4, true) })
    }
    return list
  }

  function writeStdio(fd, chunk) {
    const room = maxOutputBytes - outputBytes
    const accepted = chunk.length > room ? chunk.subarray(0, Math.max(room, 0)) : chunk
    outputBytes += accepted.length
    pending[fd] += decoders[fd].decode(accepted, { stream: true })
    if (accepted.length < chunk.length) {
      finish()
      throw new OutputLimitExceeded(maxOutputBytes)
    }
    flush()
  }

  function nowNanoseconds(clockId) {
    if (clockId === 0) return BigInt(Date.now()) * 1_000_000n // realtime
    // monotonic, process and thread CPU time: elapsed time since start
    // (the browser offers no per-thread CPU clock).
    return BigInt(Math.round((now() - (clockId === 1 ? 0 : startedAt)) * 1e6))
  }

  function busyWaitUntil(deadlineMs) {
    // No blocking sleep is available without cross-origin isolation, so wait
    // actively. The worker runs nothing else, and the time limit still applies.
    while (now() < deadlineMs) { /* wait */ }
  }

  function writeFilestat(ptr, filetype) {
    const dv = view()
    for (let offset = 0; offset < 64; offset += 8) dv.setBigUint64(ptr + offset, 0n, true)
    dv.setUint8(ptr + 16, filetype)
    dv.setBigUint64(ptr + 24, 1n, true)
  }

  const isStdio = (fd) => fd === 0 || fd === 1 || fd === 2

  const implementations = {
    args_sizes_get(argcPtr, bufSizePtr) {
      const dv = view()
      dv.setUint32(argcPtr, encodedArgs.length, true)
      dv.setUint32(bufSizePtr, encodedArgs.reduce((sum, arg) => sum + arg.length, 0), true)
      return ERRNO.SUCCESS
    },
    args_get(argvPtr, bufPtr) {
      const dv = view()
      let offset = bufPtr
      encodedArgs.forEach((arg, index) => {
        dv.setUint32(argvPtr + index * 4, offset, true)
        bytes().set(arg, offset)
        offset += arg.length
      })
      return ERRNO.SUCCESS
    },
    environ_sizes_get(countPtr, sizePtr) {
      const dv = view()
      dv.setUint32(countPtr, 0, true)
      dv.setUint32(sizePtr, 0, true)
      return ERRNO.SUCCESS
    },
    environ_get() { return ERRNO.SUCCESS },
    clock_res_get(clockId, resultPtr) {
      view().setBigUint64(resultPtr, clockId === 0 ? 1_000_000n : 1_000n, true)
      return ERRNO.SUCCESS
    },
    clock_time_get(clockId, precision, resultPtr) {
      if (clockId > 3) return ERRNO.INVAL
      view().setBigUint64(resultPtr, nowNanoseconds(clockId), true)
      return ERRNO.SUCCESS
    },
    fd_write(fd, iovs, iovsLength, writtenPtr) {
      if (fd !== 1 && fd !== 2) return ERRNO.BADF
      let written = 0
      for (const { ptr, len } of iovecs(iovs, iovsLength)) {
        // Copy: the program may reuse its buffer, and memory may grow later.
        writeStdio(fd, bytes().slice(ptr, ptr + len))
        written += len
      }
      view().setUint32(writtenPtr, written, true)
      return ERRNO.SUCCESS
    },
    fd_read(fd, iovs, iovsLength, readPtr) {
      if (fd !== 0) return ERRNO.BADF
      let read = 0
      for (const { ptr, len } of iovecs(iovs, iovsLength)) {
        const chunk = stdin.subarray(stdinOffset, stdinOffset + len)
        bytes().set(chunk, ptr)
        stdinOffset += chunk.length
        read += chunk.length
        if (chunk.length < len) break
      }
      view().setUint32(readPtr, read, true)
      return ERRNO.SUCCESS
    },
    fd_close(fd) { return isStdio(fd) ? ERRNO.SUCCESS : ERRNO.BADF },
    fd_sync(fd) { return isStdio(fd) ? ERRNO.SUCCESS : ERRNO.BADF },
    fd_datasync(fd) { return isStdio(fd) ? ERRNO.SUCCESS : ERRNO.BADF },
    fd_seek(fd) { return isStdio(fd) ? ERRNO.SPIPE : ERRNO.BADF },
    fd_tell(fd) { return isStdio(fd) ? ERRNO.SPIPE : ERRNO.BADF },
    fd_fdstat_get(fd, ptr) {
      if (!isStdio(fd)) return ERRNO.BADF
      const dv = view()
      dv.setUint8(ptr, FILETYPE_CHARACTER_DEVICE)
      dv.setUint16(ptr + 2, 0, true)
      dv.setBigUint64(ptr + 8, STDIO_RIGHTS, true)
      dv.setBigUint64(ptr + 16, 0n, true)
      return ERRNO.SUCCESS
    },
    fd_fdstat_set_flags(fd) { return isStdio(fd) ? ERRNO.SUCCESS : ERRNO.BADF },
    fd_filestat_get(fd, ptr) {
      if (!isStdio(fd)) return ERRNO.BADF
      writeFilestat(ptr, FILETYPE_CHARACTER_DEVICE)
      return ERRNO.SUCCESS
    },
    // No preopened directories: the program has no file system access.
    fd_prestat_get() { return ERRNO.BADF },
    fd_prestat_dir_name() { return ERRNO.BADF },
    path_open() { return ERRNO.NOTCAPABLE },
    path_filestat_get() { return ERRNO.NOTCAPABLE },
    poll_oneoff(inPtr, outPtr, subscriptions, eventsPtr) {
      const dv = view()
      let wakeAt = Infinity
      const clocks = []
      const ready = []
      for (let i = 0; i < subscriptions; i++) {
        const base = inPtr + i * 48
        const userdata = dv.getBigUint64(base, true)
        const tag = dv.getUint8(base + 8)
        if (tag === EVENTTYPE_CLOCK) {
          const clockId = dv.getUint32(base + 16, true)
          const timeout = dv.getBigUint64(base + 24, true)
          const flags = dv.getUint16(base + 40, true)
          const nowNs = nowNanoseconds(clockId)
          const remainingNs = flags & SUBCLOCKFLAG_ABSTIME ? timeout - nowNs : timeout
          const deadline = now() + Number(remainingNs > 0n ? remainingNs : 0n) / 1e6
          clocks.push({ userdata, deadline })
          wakeAt = Math.min(wakeAt, deadline)
        } else {
          const fd = dv.getUint32(base + 16, true)
          ready.push({ userdata, tag, fd })
        }
      }
      // Standard streams never block: input is all present, output is accepted.
      const events = ready.map(({ userdata, tag, fd }) => {
        const okFd = tag === EVENTTYPE_FD_READ ? fd === 0 : fd === 1 || fd === 2
        const available = tag === EVENTTYPE_FD_READ ? Math.max(stdin.length - stdinOffset, 0) : 65536
        return { userdata, error: okFd ? ERRNO.SUCCESS : ERRNO.BADF, type: tag === EVENTTYPE_FD_READ ? EVENTTYPE_FD_READ : EVENTTYPE_FD_WRITE, nbytes: BigInt(available) }
      })
      if (!events.length && clocks.length) {
        flush()
        busyWaitUntil(wakeAt)
        for (const clock of clocks) {
          if (clock.deadline <= now()) events.push({ userdata: clock.userdata, error: ERRNO.SUCCESS, type: EVENTTYPE_CLOCK, nbytes: 0n })
        }
      }
      events.forEach((event, index) => {
        const base = outPtr + index * 32
        for (let offset = 0; offset < 32; offset += 8) dv.setBigUint64(base + offset, 0n, true)
        dv.setBigUint64(base, event.userdata, true)
        dv.setUint16(base + 8, event.error, true)
        dv.setUint8(base + 10, event.type)
        dv.setBigUint64(base + 16, event.nbytes, true)
      })
      dv.setUint32(eventsPtr, events.length, true)
      return ERRNO.SUCCESS
    },
    proc_exit(code) { throw new ProcessExit(code) },
    sched_yield() { return ERRNO.SUCCESS },
    random_get(ptr, length) {
      for (let offset = 0; offset < length; offset += 65536) {
        const size = Math.min(65536, length - offset)
        const chunk = new Uint8Array(size)
        randomFill(chunk)
        bytes().set(chunk, ptr + offset)
      }
      return ERRNO.SUCCESS
    },
  }

  return {
    /** Import object for a compiled module: every WASI import is present (unknown ones return ENOSYS). */
    imports(module) {
      const wasi = {}
      const unsupported = []
      for (const entry of WebAssembly.Module.imports(module)) {
        if (entry.module === 'wasi_snapshot_preview1' && entry.kind === 'function') {
          wasi[entry.name] = implementations[entry.name] || (() => ERRNO.NOSYS)
        } else {
          unsupported.push(`${entry.module}.${entry.name}`)
        }
      }
      if (unsupported.length) {
        throw new Error(`The program needs features that are not available in the browser: ${unsupported.join(', ')}`)
      }
      return { wasi_snapshot_preview1: wasi }
    },
    /** Run _start. Resolves to the exit code; output-limit and traps are thrown after the output is flushed. */
    start(instance) {
      memory = instance.exports.memory
      try {
        instance.exports._start()
        return 0
      } catch (error) {
        if (error instanceof ProcessExit) return error.code
        throw error
      } finally {
        finish()
      }
    },
    get outputBytes() { return outputBytes },
  }
}

/** A readable description of a WebAssembly trap or engine error, phrased like a native crash. */
export function describeTrap(error) {
  // A C++ exception that no catch handled leaves the module as a WebAssembly exception.
  if (typeof WebAssembly.Exception === 'function' && error instanceof WebAssembly.Exception) {
    return 'uncaught C++ exception (the program was terminated, as std::terminate would do)'
  }
  const message = String(error?.message || error)
  if (error instanceof RangeError || /call stack/i.test(message)) return 'stack overflow (call stack exhausted)'
  if (/unreachable/i.test(message)) return 'abort() was called (or an uncaught C++ exception terminated the program)'
  if (/out of bounds/i.test(message)) return 'invalid memory access (out of bounds)'
  if (/divide by zero|division by zero/i.test(message)) return 'integer division by zero'
  if (/integer overflow/i.test(message)) return 'integer overflow in a conversion or division'
  return message
}
