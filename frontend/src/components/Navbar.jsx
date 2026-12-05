import { useState } from 'react'
import { NavLink, Link } from 'react-router-dom'
import { Code2, Menu, X } from 'lucide-react'

export default function Navbar() {
  const [menuOpen, setMenuOpen] = useState(false)
  const links = [
    ['/', 'Home'],
    ['/compiler', 'Compiler'],
    ['/documentation', 'Documentation'],
    ['/examples', 'Examples'],
    ['/about', 'About'],
  ]
  return (
    <header className="navbar">
      <Link className="brand" to="/" aria-label="CodeCompileX home">
        <span className="brand-mark"><Code2 size={20} /></span>
        <span>CodeCompileX</span>
      </Link>
      <nav className={menuOpen ? 'mobile-open' : ''} aria-label="Primary navigation">
        {links.map(([to, label]) => (
          <NavLink key={to} end={to === '/'} to={to}
            className={({ isActive }) => isActive ? 'nav-link active' : 'nav-link'}
            onClick={() => setMenuOpen(false)}>
            {label}
          </NavLink>
        ))}
      </nav>
      <button className="nav-menu-toggle" type="button" aria-label={menuOpen ? 'Close navigation' : 'Open navigation'}
        aria-expanded={menuOpen} onClick={() => setMenuOpen(open => !open)}>
        {menuOpen ? <X size={18} /> : <Menu size={18} />}
      </button>
      <Link className="button button-primary nav-cta" to="/compiler">Open compiler</Link>
    </header>
  )
}
