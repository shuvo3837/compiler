export function detectLanguage(filename) {
  if (typeof filename !== 'string') return null
  const extension = filename.includes('.') ? filename.trim().split('.').pop().toLowerCase().trim() : ''
  const languages = {
    c: { id: 'c', label: 'C', monaco: 'c' },
    cpp: { id: 'cpp', label: 'C++', monaco: 'cpp' },
    cc: { id: 'cpp', label: 'C++', monaco: 'cpp' },
    java: { id: 'java', label: 'Java', monaco: 'java' },
  }
  return languages[extension] || null
}
