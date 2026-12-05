import React from 'react'
import { Link } from 'react-router-dom'

export default class ErrorBoundary extends React.Component {
  state = { error: null }

  static getDerivedStateFromError(error) {
    return { error }
  }

  componentDidCatch(error, info) {
    console.error('Frontend route rendering failed:', error, info)
  }

  render() {
    if (!this.state.error) return this.props.children

    return (
      <section className="inner-page route-error" role="alert">
        <div className="page-heading">
          <span>Page error</span>
          <h1>This page could not be displayed.</h1>
          <p>{this.state.error.message || 'An unexpected rendering error occurred.'}</p>
        </div>
        <Link className="button button-primary" to="/">Return home</Link>
      </section>
    )
  }
}
