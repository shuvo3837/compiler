import React from 'react'
import { useLocation } from 'react-router-dom'
import { X } from 'lucide-react'
import FileExplorer from '../components/FileExplorer'
import CodeEditor from '../components/CodeEditor'
import Toolbar from '../components/Toolbar'
import OutputPanel from '../panels/OutputPanel'
import CompilerAnalysisPanel from '../panels/CompilerAnalysisPanel'
import { starterFiles } from '../services/fileService'
import { detectLanguage } from '../services/languageDetector'
import { runCode, getCompilerSteps, connectionError, executionHealth } from '../services/api'
import { prepareJavaWorker, runInBrowser } from '../services/browserExecution'

export default function IDEWorkspace() {
  const location = useLocation()
  const [files, setFiles] = React.useState(starterFiles)
  const [activeId, setActiveId] = React.useState(starterFiles[0].id)
  const [running, setRunning] = React.useState(false)
  const [outputCollapsed, setOutputCollapsed] = React.useState(false)
  const [explorerCollapsed, setExplorerCollapsed] = React.useState(false)
  const [analysisOpen, setAnalysisOpen] = React.useState(false)
  const [analysisLoading, setAnalysisLoading] = React.useState(false)
  const [phases, setPhases] = React.useState([])
  const [output, setOutput] = React.useState({ output: 'Editor ready. Run code or show compiler steps to begin.' })
  const [stdin, setStdin] = React.useState('')
  const abortRef = React.useRef(null)
  // The backend's execution provider (browser, docker or judge0), learnt early so
  // that Java can start loading CheerpJ while the backend compiles.
  const providerRef = React.useRef(null)

  React.useEffect(() => {
    // Also wakes a sleeping free-tier backend before the first Run.
    executionHealth()
      .then(response => { providerRef.current = response.data?.executionProvider || providerRef.current })
      .catch(() => {})
    return () => abortRef.current?.abort()
  }, [])

  React.useEffect(() => {
    const example = location.state?.example
    if (!example) return
    const exampleId = `example-${example.name}`
    setFiles(current => {
      const existing = current.some(file => file.id === exampleId)
      const file = { id: exampleId, name: example.name, content: example.code, dirty: false, folder: 'src' }
      return existing
        ? current.map(item => item.id === exampleId ? file : item)
        : [...current, file]
    })
    setActiveId(exampleId)
  }, [location.state])

  const activeFile = files.find(file => file.id === activeId) || null
  const language = activeFile ? detectLanguage(activeFile.name) : null

  const updateContent = (content) => {
    setFiles(current => current.map(file => file.id === activeId ? { ...file, content, dirty: file.content !== content } : file))
  }

  const createFile = () => {
    const name = window.prompt('File name, including extension', 'new.c')
    if (!name) return
    if (!detectLanguage(name)) { window.alert('Unsupported extension. Use .c, .cpp, .cc, or .java.') ; return }
    const file = { id: `${name}-${Date.now()}`, name, content: '', dirty: false, folder: 'src' }
    setFiles(current => [...current, file])
    setActiveId(file.id)
  }

  const deleteFile = (id) => {
    setFiles(current => {
      const remaining = current.filter(file => file.id !== id)
      if (id === activeId) setActiveId(remaining[0]?.id || null)
      return remaining
    })
  }

  const renameFile = (id) => {
    const file = files.find(item => item.id === id)
    const name = window.prompt('Rename file', file?.name)
    if (!name) return
    if (!detectLanguage(name)) { window.alert('Unsupported extension. Use .c, .cpp, .cc, or .java.') ; return }
    setFiles(current => current.map(item => item.id === id ? { ...item, name, dirty: true } : item))
  }

  const closeTab = (id) => {
    const remaining = files.filter(file => file.id !== id)
    setFiles(remaining)
    if (id === activeId) setActiveId(remaining[0]?.id || null)
  }

  const clearOutput = () => setOutput({ output: 'Output cleared.' })

  // Shows a result the backend produced itself (compilation failure, or the docker/judge0 providers).
  const showServerResult = (data) => {
    const compileFailed = data.compilationStatus === 'failed'
    const runFailed = data.executionStatus === 'failed'
    const status = compileFailed
      ? 'Compilation failed; the program was not run.'
      : `Program ${runFailed ? 'failed' : 'finished'}${data.exitCode != null ? ` with exit code ${data.exitCode}` : ''}${data.runtimeError ? ` (${data.runtimeError})` : ''}.`
    const stdoutText = data.output || data.stdout || ''
    const stderrText = data.executionErrors || data.stderr || ''
    const details = [
      status,
      data.browserToolchain && `Compiler: ${data.browserToolchain}`,
      data.executionProvider && !compileFailed && `Executed by: ${data.executionProvider}`,
      data.timeSeconds != null && `CPU time: ${data.timeSeconds} s`,
      data.memoryKb != null && `Memory: ${data.memoryKb} KB`,
      data.outputTruncated && 'Output was truncated at the size limit.',
      data.logs,
    ].filter(Boolean).join('\n')
    setOutput({
      error: compileFailed || runFailed,
      output: `${stdoutText}${stdoutText && !stdoutText.endsWith('\n') ? '\n' : ''}${stdoutText ? '\n' : ''}[${status}]`,
      'Compilation Errors': data.compilationErrors || '',
      'Execution Errors': stderrText || (runFailed ? status : ''),
      'Compiler Logs': details,
    })
  }

  // EXECUTION_PROVIDER=browser: the backend compiled the program; run it here.
  const runBuildInBrowser = async (data, signal, preparedWorker) => {
    const build = data.browserExecution
    const java = build.kind === 'jvm'
    const runtimeName = java ? 'Java 17 on CheerpJ (Built with CheerpJ, https://cheerpj.com)' : 'WebAssembly (WASI)'
    const compilerLogs = [
      `Compiler: ${data.browserToolchain}`,
      `Runtime: your browser, ${runtimeName}`,
      data.compilationLogs && `Compiler messages:\n${data.compilationLogs}`,
    ].filter(Boolean).join('\n')
    const waiting = java
      ? 'Starting Java in your browser... The first run downloads the Java runtime (CheerpJ) and can take 10-20 seconds.'
      : 'Running in your browser...'
    setOutput({ output: waiting, 'Compiler Logs': compilerLogs })

    // Show output while the program runs, redrawing at most every 50 ms.
    let live = ''
    let redraw = null
    const result = await runInBrowser(build, stdin, {
      signal,
      preparedWorker,
      onOutput: (fd, text) => {
        live += text
        redraw ??= setTimeout(() => {
          redraw = null
          setOutput({ output: live, 'Compiler Logs': compilerLogs })
        }, 50)
      },
    })
    clearTimeout(redraw)

    const seconds = (result.limits.timeLimitMs / 1000).toFixed(result.limits.timeLimitMs % 1000 ? 1 : 0)
    const statusText = {
      exited: `Program finished with exit code ${result.exitCode}`,
      runtime_error: `Program failed: ${result.runtimeError}`,
      timeout: `Time limit exceeded: the program was stopped after ${seconds} s`,
      output_limit: `Output limit exceeded: the program was stopped after ${result.limits.maxOutputBytes} bytes of output`,
      stopped: 'Stopped by you',
      error: `The program could not run in your browser: ${result.runtimeError}`,
    }[result.status] || `Program ended (${result.status})`
    const status = `${statusText}.`
    const failed = result.status !== 'exited' || result.exitCode !== 0
    const stdoutText = result.stdout
    setOutput({
      error: failed && result.status !== 'stopped',
      output: `${stdoutText}${stdoutText && !stdoutText.endsWith('\n') ? '\n' : ''}${stdoutText ? '\n' : ''}[${status}]`,
      'Compilation Errors': '',
      'Execution Errors': result.stderr || (failed && result.status !== 'stopped' ? status : ''),
      'Compiler Logs': [
        status,
        compilerLogs,
        result.durationMs != null && `Run time: ${result.durationMs} ms (wall clock, measured in your browser)`,
        result.outputTruncated && 'Output was truncated at the size limit.',
      ].filter(Boolean).join('\n'),
    })
  }

  const run = async () => {
    if (!activeFile || !language) {
      setOutput({ error: true, 'Compilation Errors': 'Unsupported file extension. Use .c, .cpp, .cc, or .java.' })
      return
    }
    const controller = new AbortController()
    abortRef.current = controller
    setRunning(true)
    setOutputCollapsed(false)
    setOutput({ output: 'Compiling...', 'Compiler Logs': 'Request sent to backend.' })
    // With browser execution, start loading CheerpJ while the backend compiles.
    let preparedWorker = language.id === 'java' && providerRef.current === 'browser' ? prepareJavaWorker() : null
    try {
      // /api/run compiles the program and reports compilation errors itself.
      const { data } = await runCode(activeFile.name, activeFile.content, stdin, { signal: controller.signal })
      if (data.executionProvider) providerRef.current = data.executionProvider
      if (data.executionProvider === 'browser' && data.compilationStatus === 'success' && data.browserExecution) {
        const worker = preparedWorker
        preparedWorker = null
        await runBuildInBrowser(data, controller.signal, worker)
      } else {
        showServerResult(data)
      }
    } catch (error) {
      if (controller.signal.aborted) {
        setOutput({ output: providerRef.current === 'browser'
          ? 'Stopped before the program started.'
          : 'Stopped waiting for the backend. A program already running on the server ends at its time limit.' })
      } else {
        setOutput({ error: true, 'Execution Errors': connectionError(error), 'Compiler Logs': error.response?.data ? JSON.stringify(error.response.data, null, 2) : String(error) })
      }
    } finally {
      preparedWorker?.terminate()
      if (abortRef.current === controller) abortRef.current = null
      setRunning(false)
    }
  }

  const stop = () => {
    abortRef.current?.abort()
  }

  const showSteps = async () => {
    if (!activeFile || !language) {
      setOutput({ error: true, 'Compilation Errors': 'Unsupported file extension. Use .c, .cpp, .cc, or .java.' })
      return
    }
    setAnalysisOpen(true)
    setAnalysisLoading(true)
    setPhases([])
    try {
      const response = await getCompilerSteps(activeFile.name, activeFile.content)
      setPhases(Array.isArray(response.data?.phases) ? response.data.phases : [])
    } catch (error) {
      setPhases([])
      setOutput({ error: true, 'Execution Errors': connectionError(error), 'Compiler Logs': 'Compiler-step request failed.' })
    } finally {
      setAnalysisLoading(false)
    }
  }

  return (
    <div className="workspace">
      <div className="workspace-body">
        <FileExplorer files={files} activeId={activeId} onSelect={setActiveId}
          onCreateFile={createFile} onRename={renameFile}
          onDelete={deleteFile} collapsed={explorerCollapsed} />
        <section className="editor-column">
          <Toolbar file={activeFile} running={running} onRun={run} onStop={stop} onClear={clearOutput} onSteps={showSteps} />
          <div className="editor-tabs">
            {files.filter(file => file.id === activeId).map(file =>
              <button className="editor-tab active" key={file.id}>{file.name}{file.dirty && <i />}<X size={13} onClick={() => closeTab(file.id)} /></button>
            )}
          </div>
          <div className="editor-main"><CodeEditor file={activeFile} language={language?.monaco} onChange={updateContent} /></div>
          <OutputPanel data={output} collapsed={outputCollapsed} onToggle={() => setOutputCollapsed(value => !value)} onClear={clearOutput} stdin={stdin} onStdinChange={setStdin} />
        </section>
        <CompilerAnalysisPanel open={analysisOpen} phases={phases} loading={analysisLoading} onClose={() => setAnalysisOpen(false)} />
      </div>
    </div>
  )
}