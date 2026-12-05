import { Octagon, Play, Sparkles, Trash2 } from 'lucide-react'
import { detectLanguage } from '../services/languageDetector'

export default function Toolbar({ file, running, onRun, onStop, onClear, onSteps }) {
  const language = file ? detectLanguage(file.name) : null
  return (
    <div className="editor-toolbar">
      <div className="toolbar-file"><span>{file?.name || 'No file open'}</span><b>{language?.label || 'Unsupported'}</b></div>
      <div className="toolbar-actions">
        <button className="icon-button" title="Clear output" onClick={onClear}><Trash2 size={16} /></button>
        <button className="button button-danger" onClick={onStop} disabled={!running}><Octagon size={15} /> Stop</button>
        <button className="button button-primary" onClick={onRun} disabled={!file || running}><Play size={15} fill="currentColor" /> Run code</button>
        <button className="button button-secondary" onClick={onSteps} disabled={!file}><Sparkles size={15} /> Show all compiler steps</button>
      </div>
    </div>
  )
}