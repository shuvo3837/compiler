export function scheduleCleanup(cleanup, intervalMs) {
  const timer = setInterval(() => {
    cleanup().catch((error) => {
      console.error('Temporary workspace cleanup failed:', error.message)
    })
  }, intervalMs)
  timer.unref()
  return () => clearInterval(timer)
}
