import { Code2 } from 'lucide-react'

export default function Footer() {
  return (
    <footer className="footer">
      <div className="brand"><span className="brand-mark"><Code2 size={18} /></span><span>UniCompiler</span></div>
      <p>Online compilation and compiler education in one workspace.</p>
      <span className="footer-muted">Frontend interface · Backend integration ready</span>
    </footer>
  )
}
