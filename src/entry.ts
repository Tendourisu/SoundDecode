const route = new URLSearchParams(location.search)
if (
  document.getElementById('library-snapshot') ||
  route.has('playlist') ||
  (route.has('view') && !['priority', 'sessions'].includes(route.get('view')!)) ||
  (!route.has('view') && /^#(job-|\d{6,})/.test(location.hash))
) {
  void import('./main').then((m) => m.mountLibrary())
} else {
  void import('./Sessions').then(async (m) => {
    if (location.port === '4318' && !(await (await fetch('/api/status')).json()).multitrack) {
      const current = new URL(location.href)
      current.port = '4319'
      location.replace(current.href)
    } else m.mountSessions()
  })
}
