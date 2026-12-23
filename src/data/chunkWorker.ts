/// Écrit un fichier OPFS morceau par morceau : repli si createWritable n'existe pas sur Safari.
interface Handle { truncate(n: number): void; write(b: ArrayBuffer, o: { at: number }): number; flush(): void; close(): void }
const ctx = self as unknown as {
  onmessage: ((e: MessageEvent<{ open?: string; chunk?: ArrayBuffer }>) => void) | null
  postMessage(msg: unknown): void
}
let handle: Handle | null = null
let at = 0
let queue: Promise<unknown> = Promise.resolve()

ctx.onmessage = (e) => {
  const { open, chunk } = e.data
  queue = queue.then(async () => {
    if (open) {
      const root = await navigator.storage.getDirectory()
      handle = await (await root.getFileHandle(open, { create: true })).createSyncAccessHandle()
      handle.truncate(0)
    } else if (chunk) at += handle!.write(chunk, { at })
    else { handle!.flush(); handle!.close() }
    ctx.postMessage({ ok: true })
  }).catch((err: Error) => ctx.postMessage({ error: err.message, name: err.name }))
}

export {}
