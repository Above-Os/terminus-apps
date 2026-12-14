// These servers run as PID 1. Stop accepting work on SIGTERM and allow
// active HTTP requests to finish without waiting on the realtime pool.
export function onShutdown(server) {
  const upgraded = new Set()
  if (server.listenerCount('upgrade')) server.prependListener('upgrade', (_request, socket) => {
    upgraded.add(socket)
    socket.once('close', () => upgraded.delete(socket))
  })
  process.once('SIGTERM', () => {
    const deadline = setTimeout(() => process.exit(1), 15000)
    deadline.unref()
    server.close(() => process.exit(0))
    for (const socket of upgraded) socket.destroy()
  })
}
