import { Link } from 'react-router-dom'

export default function NotFound() {
  return (
    <div className="inner-page">
      <div className="page-heading">
        <span>404 · Page not found</span>
        <h1>That page does not exist.</h1>
        <p>Use the navigation above or return to the CodeCompileX homepage.</p>
      </div>
      <Link className="button button-primary" to="/">Back to home</Link>
    </div>
  )
}
