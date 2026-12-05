import React from 'react'
import { ChevronDown, Maximize2, RotateCcw } from 'lucide-react'

export default function OutputPanel({ data, collapsed, onToggle, onClear }) {
  const [tab, setTab] = React.useState('Output')
  React.useEffect(() => {
    if (!data.error) return
    if (data['Compilation Errors']) setTab('Compilation Errors')
    else if (data['Execution Errors']) setTab('Execution Errors')
  }, [data])

  return (
    <section className={`output-panel ${collapsed ? 'collapsed' : ''}`}>
      <div className="output-heading">
        <div className="output-tabs">
          {['Output', 'Compilation Errors', 'Execution Errors', 'Compiler Logs'].map(name =>
            <button className={tab === name ? 'active' : ''} key={name} onClick={() => { setTab(name); if (collapsed) onToggle() }}>{name}</button>
          )}
        </div>
        <div><button title="Clear" onClick={onClear}><RotateCcw size={14} /></button><button title="Resize" onClick={onToggle}><Maximize2 size={14} /></button><button title="Collapse" onClick={onToggle}><ChevronDown size={14} /></button></div>
      </div>
      {!collapsed && <pre className={data.error ? 'terminal error' : 'terminal'}>{data[tab] || data.output || 'Run code or show compiler steps to see results.'}</pre>}
    </section>
  )
}