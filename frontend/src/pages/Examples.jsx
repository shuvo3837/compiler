import { useNavigate } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'

export const examples = [
  { name: 'hello.c', language: 'C', code: '#include <stdio.h>\n\nint main(void) {\n    printf("Hello, C!\\n");\n    return 0;\n}\n' },
  { name: 'arithmetic.c', language: 'C', code: '#include <stdio.h>\n\nint main(void) {\n    int a = 12, b = 8;\n    printf("Sum: %d\\n", a + b);\n    return 0;\n}\n' },
  { name: 'hello.cpp', language: 'C++', code: '#include <iostream>\n\nint main() {\n    std::cout << "Hello, C++!" << std::endl;\n    return 0;\n}\n' },
  { name: 'conditions.cpp', language: 'C++', code: '#include <iostream>\n\nint main() {\n    int value = 42;\n    if (value > 0) std::cout << "Positive\\n";\n    return 0;\n}\n' },
  { name: 'Hello.java', language: 'Java', code: 'public class Hello {\n    public static void main(String[] args) {\n        System.out.println("Hello, Java!");\n    }\n}\n' },
  { name: 'Calculator.java', language: 'Java', code: 'public class Calculator {\n    public static void main(String[] args) {\n        int sum = 12 + 8;\n        System.out.println("Sum: " + sum);\n    }\n}\n' },
]

export default function Examples() {
  const navigate = useNavigate()
  const openExample = (example) => navigate('/compiler', { state: { example } })
  return (
    <div className="inner-page">
      <div className="page-heading"><span>Examples</span><h1>Start with a sample.</h1><p>Open a complete source file in the compiler workspace.</p></div>
      <div className="example-grid">
        {examples.map((example) => <article className="example-card" key={example.name}>
          <div className="example-bar"><span>{example.language}</span><b>{example.name}</b></div>
          <pre><code>{example.code}</code></pre>
          <button className="text-button" onClick={() => openExample(example)}>Open in editor <ArrowRight size={15} /></button>
        </article>)}
      </div>
    </div>
  )
}
