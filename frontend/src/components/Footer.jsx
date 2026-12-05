import { Code2 } from 'lucide-react'

export default function Footer() {
  return (
    <footer className="footer">
      <div className="brand"><span className="brand-mark"><Code2 size={18} /></span><span>CodeCompileX</span></div>
      <p>Online compilation and compiler education in one workspace.</p>
      {/* Required by the CheerpJ Community licence (Java programs run on CheerpJ in the browser). */}
      <span className="footer-muted">Java programs run in your browser. <a href="https://cheerpj.com" target="_blank" rel="noreferrer">Built with CheerpJ</a></span>
    </footer>
  )
}
