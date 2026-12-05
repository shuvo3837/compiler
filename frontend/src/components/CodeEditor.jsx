import Editor from '@monaco-editor/react'

export default function CodeEditor({ file, language, onChange }) {
  if (!file) return <div className="editor-empty">Create or open a file to begin.</div>
  return (
    <Editor height="100%" language={language || 'plaintext'} value={file.content} theme="vs-dark"
      onChange={(value) => onChange(value || '')}
      options={{ minimap: { enabled: true }, fontSize: 14, lineHeight: 21, lineNumbers: 'on', folding: true, bracketPairColorization: { enabled: true }, automaticLayout: true, scrollBeyondLastLine: false, padding: { top: 12 }, tabSize: 2 }}
    />
  )
}