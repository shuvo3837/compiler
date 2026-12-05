import { ChevronDown, FileCode2, Folder, FolderPlus, Plus, Trash2 } from 'lucide-react'

export default function FileExplorer({ files, activeId, onSelect, onCreateFile, onRename, onDelete, collapsed }) {
  return (
    <aside className={`file-explorer ${collapsed ? 'collapsed' : ''}`}>
      <div className="explorer-heading"><span><ChevronDown size={14} /> PROJECT</span><div><button title="New file" onClick={onCreateFile}><Plus size={15} /></button><button title="Folder creation is not supported yet" disabled><FolderPlus size={15} /></button></div></div>
      {!collapsed && <>
        <div className="folder-row"><ChevronDown size={13} /><Folder size={14} /><span>src</span></div>
        <div className="file-list">
          {files.map(file => (
            <button className={`file-row ${activeId === file.id ? 'active' : ''}`} key={file.id} onClick={() => onSelect(file.id)} onDoubleClick={() => onRename(file.id)}>
              <FileCode2 size={14} /><span>{file.name}</span>{file.dirty && <i title="Unsaved" />}<Trash2 className="delete-file" size={13} onClick={(event) => { event.stopPropagation(); onDelete(file.id) }} />
            </button>
          ))}
        </div>
      </>}
    </aside>
  )
}