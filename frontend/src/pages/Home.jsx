import { Link } from 'react-router-dom'
import { ArrowRight, Braces, Cpu, FileCode2, Gauge, Layers3, Terminal } from 'lucide-react'

const phases = ['Lexical', 'Syntax', 'Semantic', 'Intermediate Code', 'Optimization', 'Code Generation']

export default function Home() {
  return (
    <>
      <section className="hero">
        <div className="hero-copy">
          <span className="eyebrow"><span /> Online compiler workspace</span>
          <h1>Write, compile, and understand your code.</h1>
          <p>CodeCompileX combines a polished multi-language IDE with transparent compiler-phase visualization for C, C++, and Java.</p>
          <div className="hero-actions">
            <Link className="button button-primary" to="/compiler">Start coding <ArrowRight size={17} /></Link>
            <Link className="button button-secondary" to="/documentation">View documentation</Link>
          </div>
        </div>
        <div className="hero-preview">
          <div className="window-bar"><div><i /><i /><i /></div><span>main.cpp</span></div>
          <div className="code-preview"><code><b>1</b> #include <span className="pink">&lt;iostream&gt;</span></code><code><b>2</b></code><code><b>3</b> <span className="purple">int</span> <span className="blue">main</span>() {'{'}</code><code><b>4</b>   std::cout &lt;&lt; <span className="green">"Hello, CodeCompileX!"</span>;</code><code><b>5</b>   <span className="purple">return</span> <span className="orange">0</span>;</code><code><b>6</b> {'}'}</code></div>
          <div className="preview-output"><span>OUTPUT</span><p>Hello, CodeCompileX!</p></div>
        </div>
      </section>

      <section className="section" id="languages">
        <div className="section-heading"><span>Supported languages</span><h2>Built for the languages you use.</h2></div>
        <div className="language-grid">
          {[['C','C','c'],['C++','CPP','cpp'],['Java','Java','java']].map(([name, short, cls]) =>
            <div className="language-card" key={name}><div className={`language-icon ${cls}`}>{short}</div><div><h3>{name}</h3><p>Ready for extension-based detection</p></div></div>
          )}
        </div>
      </section>

      <section className="section">
        <div className="section-heading"><span>Platform features</span><h2>Everything needed for a focused coding session.</h2></div>
        <div className="feature-grid">
          <Feature icon={<Terminal />} title="Real IDE experience" text="Monaco editing, file tabs, syntax awareness, and browser-side file management." />
          <Feature icon={<Gauge />} title="Clear execution results" text="Separate compilation, execution, and compiler log areas keep diagnostics readable." />
          <Feature icon={<Layers3 />} title="Compiler visualization" text="Follow source code through six distinct compilation phases." />
          <Feature icon={<Cpu />} title="Backend-ready" text="Clean API integration preserves a strict frontend and compiler separation." />
        </div>
      </section>

      <section className="section">
        <div className="section-heading"><span>Six compiler phases</span><h2>See what happens beyond Run.</h2></div>
        <div className="phase-overview">
          {phases.map((phase, index) => <div className="phase-mini" key={phase}><b>{String(index + 1).padStart(2, '0')}</b><span>{phase}</span></div>)}
        </div>
      </section>

      <section className="cta-section">
        <div><span className="eyebrow"><FileCode2 size={15} /> Open workspace</span><h2>From source code to compiler insight.</h2></div>
        <Link className="button button-primary" to="/compiler">Launch CodeCompileX <ArrowRight size={17} /></Link>
      </section>
    </>
  )
}

function Feature({ icon, title, text }) {
  return <article className="feature-card"><span className="feature-icon">{icon}</span><h3>{title}</h3><p>{text}</p></article>
}
