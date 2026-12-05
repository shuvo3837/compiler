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
import { compileCode, runCode, getCompilerSteps, connectionError } from '../services/api'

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

  const run = async () => {
    if (!activeFile || !language) {
      setOutput({ error: true, 'Compilation Errors': 'Unsupported file extension. Use .c, .cpp, .cc, or .java.' })
      return
    }
    setRunning(true)
    setOutputCollapsed(false)
    setOutput({ output: 'Compiling and running...', 'Compiler Logs': 'Request sent to backend.' })
    try {
      const compileResponse = await compileCode(activeFile.name, activeFile.content)
      const compileData = compileResponse.data
      if (compileData.success === false) {
        setOutput({ error: true, 'Compilation Errors': compileData.compilationErrors || compileData.error || 'Compilation failed.', 'Compiler Logs': compileData.logs || '' })
        return
      }
      const runResponse = await runCode(activeFile.name, activeFile.content)
      const data = runResponse.data
      setOutput({
        output: data.output || data.stdout || '',
        'Compilation Errors': data.compilationErrors || '',
        'Execution Errors': data.executionErrors || data.stderr || '',
        'Compiler Logs': data.logs || '',
      })
    } catch (error) {
      setOutput({ error: true, 'Execution Errors': connectionError(error), 'Compiler Logs': error.response?.data ? JSON.stringify(error.response.data, null, 2) : String(error) })
    } finally {
      setRunning(false)
    }
  }

  const stop = () => {
    setRunning(false)
    setOutput({ output: 'Execution stop requested. No process is managed by the frontend.' })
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
          <OutputPanel data={output} collapsed={outputCollapsed} onToggle={() => setOutputCollapsed(value => !value)} onClear={clearOutput} />
        </section>
        <CompilerAnalysisPanel open={analysisOpen} phases={phases} loading={analysisLoading} onClose={() => setAnalysisOpen(false)} />
      </div>
    </div>
  )
}