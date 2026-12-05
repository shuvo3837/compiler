import React from 'react'
import { ChevronDown, Maximize2, RotateCcw } from 'lucide-react'

const RESULT_TABS = ['Output', 'Compilation Errors', 'Execution Errors', 'Compiler Logs']

export default function OutputPanel({ data, collapsed, onToggle, onClear, stdin = '', onStdinChange }) {
  const [tab, setTab] = React.useState('Output')
  React.useEffect(() => {
    if (data.error) {
      if (data['Compilation Errors']) setTab('Compilation Errors')
      else if (data['Execution Errors']) setTab('Execution Errors')
      return
    }
    // A new run started or finished: leave the Input tab to show its results.
    setTab(current => current === 'Input' ? 'Output' : current)
  }, [data])

  const tabs = onStdinChange ? ['Input', ...RESULT_TABS] : RESULT_TABS

  return (
    <section className={`output-panel ${collapsed ? 'collapsed' : ''}`}>
      <div className="output-heading">
        <div className="output-tabs">
          {tabs.map(name =>
            <button className={tab === name ? 'active' : ''} key={name} onClick={() => { setTab(name); if (collapsed) onToggle() }}>
              {name}{name === 'Input' && stdin ? ' •' : ''}
            </button>
          )}
        </div>
        <div><button title="Clear" onClick={onClear}><RotateCcw size={14} /></button><button title="Resize" onClick={onToggle}><Maximize2 size={14} /></button><button title="Collapse" onClick={onToggle}><ChevronDown size={14} /></button></div>
      </div>
      {!collapsed && tab === 'Input' && (
        <textarea className="terminal stdin-input" value={stdin} spellCheck={false}
          aria-label="Standard input for the program"
          placeholder="Standard input (stdin) sent to the program when you click Run code. One value per line."
          onChange={(event) => onStdinChange(event.target.value)} />
      )}
      {!collapsed && tab !== 'Input' && <pre className={data.error ? 'terminal error' : 'terminal'}>{data[tab] || data.output || 'Run code or show compiler steps to see results.'}</pre>}
    </section>
  )
}
