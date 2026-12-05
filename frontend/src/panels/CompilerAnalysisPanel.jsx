import { ChevronDown, Download, LoaderCircle } from 'lucide-react'

const phaseNames = [
  ['Lexical Analysis', 'Scanner'], ['Syntax Analysis', 'Parser'], ['Semantic Analysis', 'Type & scope'],
  ['Intermediate Code', 'IR generation'], ['Code Optimization', 'Optimization'], ['Code Generation', 'Target code'],
]

export default function CompilerAnalysisPanel({ open, phases, loading, onClose }) {
  if (!open) return null
  return (
    <aside className="analysis-panel">
      <div className="analysis-heading"><div><b>Compiler analysis</b><span>{loading ? 'Processing' : 'Backend results'}</span></div><button onClick={onClose}><ChevronDown size={16} /></button></div>
      <div className="phase-tabs">
        {phaseNames.map(([name, subtitle], index) => {
          const phase = phases?.[index]
          const status = loading ? 'Processing' : phase?.status || 'Not Available'
          return (
            <article className={`phase-card status-${status.toLowerCase().replace(' ', '-')}`} key={name}>
              <div className="phase-card-head"><b>{index + 1}</b><div><h3>{name}</h3><span>{subtitle}</span></div><Status status={status} /></div>
              {status === 'Processing' && <div className="phase-loading"><LoaderCircle size={16} className="spin" /> Waiting for backend</div>}
              {phase && status !== 'Processing' && (
                <div className="phase-body">
                  {phase.content ? <pre>{typeof phase.content === 'string' ? phase.content : JSON.stringify(phase.content, null, 2)}</pre> : <p>No phase content was supplied by the backend.</p>}
                  {phase.error && <p className="phase-error">{phase.error}</p>}
                  {phase.outputFile && <button className="download-button" onClick={() => downloadPhase(phase)}><Download size={14} /> {phase.outputFile.name || 'Download output'}</button>}
                </div>
              )}
              {!phase && status !== 'Processing' && <div className="phase-body"><p>No phase content was supplied by the backend.</p></div>}
            </article>
          )
        })}
      </div>
    </aside>
  )
}

function Status({ status }) {
  return <span className="phase-status"><i />{status}</span>
}

function downloadPhase(phase) {
  const content = typeof phase.outputFile.content === 'string'
    ? phase.outputFile.content
    : JSON.stringify(phase.outputFile.content || phase.content || '', null, 2)
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = phase.outputFile.name || 'compiler-output.txt'
  anchor.click()
  URL.revokeObjectURL(url)
}
