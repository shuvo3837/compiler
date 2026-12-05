import { Braces, FileCode2, Layers3, Play } from 'lucide-react'

export default function Documentation() {
  return (
    <div className="inner-page">
      <div className="page-heading"><span>Documentation</span><h1>Using CodeCompileX</h1><p>A practical guide to compiling and exploring source code.</p></div>
      <div className="docs-layout">
        <aside><b>On this page</b><a href="#overview">Overview</a><a href="#languages">Languages</a><a href="#run">Run code</a><a href="#phases">Compiler phases</a></aside>
        <article className="docs-content">
          <section id="overview"><span className="doc-icon"><Braces /></span><h2>Overview</h2><p>CodeCompileX is an online IDE and compiler-phase viewer. Source code is edited in the browser and sent to the backend only when you choose to compile or visualize it.</p></section>
          <section id="languages"><span className="doc-icon"><FileCode2 /></span><h2>Automatic language detection</h2><p>CodeCompileX detects the language from the active filename: <code>.c</code>, <code>.cpp</code>, <code>.cc</code>, or <code>.java</code>. Unsupported extensions show an understandable editor warning.</p></section>
          <section id="run"><span className="doc-icon"><Play /></span><h2>Running code</h2><ol><li>Create or open a supported file.</li><li>Edit the source in the Monaco workspace.</li><li>Select Run Code.</li><li>Review output, compile errors, execution errors, and logs in the output panel.</li></ol></section>
          <section id="phases"><span className="doc-icon"><Layers3 /></span><h2>The six compiler phases</h2><p>Lexical and syntax analysis produce tokens and parsing results. Semantic analysis checks meaning and scope. Intermediate representation, optimization, and code generation expose later compiler stages. The interface shows only real backend-provided data; unavailable phases are marked clearly.</p></section>
        </article>
      </div>
    </div>
  )
}
