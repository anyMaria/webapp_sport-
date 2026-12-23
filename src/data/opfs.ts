/** Accès aux fichiers vidéo dans OPFS. Les fichiers ne sont jamais lus en entier en mémoire. */
export async function removeVideoFile(path: string): Promise<void> {
  try {
    await (await navigator.storage.getDirectory()).removeEntry(path)
  } catch {
    /* fichier déjà absent, ou stockage refusé : rien à retirer */
  }
}

/** Le navigateur accepte-t-il de ranger des fichiers ? Non en navigation privée. */
export async function canStoreFiles(): Promise<boolean> {
  try {
    await navigator.storage.getDirectory()
    return true
  } catch {
    return false
  }
}

export async function getVideoFile(path: string): Promise<File> {
  const root = await navigator.storage.getDirectory()
  return (await root.getFileHandle(path)).getFile()
}

/** Copie un fichier dans OPFS par flux, avec progression (0 à 1). Repli sur un worker si createWritable manque ou échoue. */
export async function writeVideoFile(file: File, name: string, onProgress?: (ratio: number) => void): Promise<void> {
  const root = await navigator.storage.getDirectory()
  const fh = await root.getFileHandle(name, { create: true })
  if ('createWritable' in fh) {
    try {
      await writeStream(fh, file, onProgress)
      return
    } catch (e) {
      // Plus de place : le worker n'y changerait rien.
      if ((e as Error).name === 'QuotaExceededError') throw e
    }
  }
  await writeInWorker(file, name, onProgress)
}

async function writeStream(fh: FileSystemFileHandle, file: File, onProgress?: (ratio: number) => void): Promise<void> {
  const writable = await (fh as FileSystemFileHandle & { createWritable(): Promise<WritableStream<Uint8Array>> }).createWritable()
  let done = 0
  const counter = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, ctl) {
      done += chunk.byteLength
      onProgress?.(file.size ? done / file.size : 1)
      ctl.enqueue(chunk)
    },
  })
  await (file.stream() as ReadableStream<Uint8Array>).pipeThrough(counter).pipeTo(writable)
}

async function writeInWorker(file: File, name: string, onProgress?: (ratio: number) => void): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const w = new Worker(new URL('./opfsWorker.ts', import.meta.url), { type: 'module' })
    w.onmessage = (e: MessageEvent<{ progress?: number; done?: boolean; error?: string }>) => {
      if (e.data.error) { w.terminate(); reject(new Error(e.data.error)) }
      else if (e.data.done) { w.terminate(); resolve() }
      else if (e.data.progress) onProgress?.(e.data.progress / file.size)
    }
    w.postMessage({ file, name })
  })
}

export interface StorageInfo {
  usage: number
  quota: number
  persisted: boolean
}

export async function readStorageInfo(): Promise<StorageInfo> {
  const est = (await navigator.storage?.estimate?.()) ?? {}
  const persisted = (await navigator.storage?.persisted?.()) ?? false
  return { usage: est.usage ?? 0, quota: est.quota ?? 0, persisted }
}

export async function requestPersist(): Promise<boolean> {
  return (await navigator.storage?.persist?.()) ?? false
}

export function formatBytes(n: number): string {
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)} Go`
  return `${Math.round(n / 1e6)} Mo`
}

/** Fichier OPFS écrit au fur et à mesure (enregistrement de la caméra). */
export interface FileWriter { write(b: Blob): Promise<void>; close(): Promise<void> }

export async function openFileWriter(name: string): Promise<FileWriter> {
  const fh = await (await navigator.storage.getDirectory()).getFileHandle(name, { create: true })
  if ('createWritable' in fh) {
    try {
      const w = await (fh as FileSystemFileHandle & { createWritable(): Promise<{ write(b: Blob): Promise<void>; close(): Promise<void> }> }).createWritable()
      return { write: (b) => w.write(b), close: () => w.close() }
    } catch {
      /* refusé : on passe par le worker */
    }
  }
  const worker = new Worker(new URL('./chunkWorker.ts', import.meta.url), { type: 'module' })
  const send = (msg: { open?: string; chunk?: ArrayBuffer }) => new Promise<void>((resolve, reject) => {
    // Les réponses reviennent dans l'ordre des demandes : une par message.
    waiting.push({ resolve, reject })
    worker.postMessage(msg, msg.chunk ? [msg.chunk] : [])
  })
  const waiting: { resolve: () => void; reject: (e: Error) => void }[] = []
  worker.onmessage = (e: MessageEvent<{ error?: string; name?: string }>) => {
    const w = waiting.shift()
    if (e.data.error) w?.reject(Object.assign(new Error(e.data.error), { name: e.data.name ?? 'Error' }))
    else w?.resolve()
  }
  worker.onerror = () => { for (const w of waiting.splice(0)) w.reject(new Error('Écriture impossible.')) }
  await send({ open: name })
  return {
    write: async (b) => send({ chunk: await b.arrayBuffer() }),
    close: async () => { try { await send({}) } finally { worker.terminate() } },
  }
}
