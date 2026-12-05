export default function About() {
  return (
    <div className="inner-page">
      <div className="page-heading"><span>About</span><h1>Compiler education, made visible.</h1><p>CodeCompileX brings an online IDE and compiler pipeline visualization into a single project.</p></div>
      <div className="about-grid">
        <section><h2>Project overview</h2><p>CodeCompileX helps developers write C, C++, and Java programs while observing the major stages that transform source code into executable representations.</p></section>
        <section><h2>Objectives</h2><ul><li>Provide a clean browser-based code workspace</li><li>Make compiler phases understandable</li><li>Keep frontend and compiler responsibilities separate</li></ul></section>
      </div>
      <section className="tech-section"><h2>Technology stack</h2><div className="tech-list"><span>React</span><span>Vite</span><span>JavaScript</span><span>Monaco Editor</span><span>React Router</span><span>Axios</span></div></section>
      <section className="team-section"><h2>Project team</h2><div className="team-placeholder"><b>Team members</b><p>Names and roles can be added here by the project team.</p></div></section>
    </div>
  )
}
