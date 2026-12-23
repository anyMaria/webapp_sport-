import { useEffect, useState } from 'react'
import { getVideoFile, onFileAdded } from '../data/opfs'

/** URL d'objet pour un fichier OPFS (lu par getFile, jamais en entier en mémoire). Révoquée au démontage. */
export function useOpfsUrl(path: string | undefined): { url: string | null; error: boolean } {
  const [state, setState] = useState<{ path?: string; url: string | null; error: boolean }>({ url: null, error: false })
  const [arrived, setArrived] = useState(0)
  // Fichier téléchargé pendant que l'écran est ouvert : on le relit.
  useEffect(() => (path ? onFileAdded(path, () => setArrived((n) => n + 1)) : undefined), [path])
  useEffect(() => {
    if (!path) return
    let revoked = false
    let created: string | null = null
    getVideoFile(path)
      .then((f) => {
        if (revoked) return
        created = URL.createObjectURL(f)
        setState({ path, url: created, error: false })
      })
      .catch(() => !revoked && setState({ path, url: null, error: true }))
    return () => {
      revoked = true
      if (created) URL.revokeObjectURL(created)
    }
  }, [path, arrived])
  return state.path === path ? { url: state.url, error: state.error } : { url: null, error: false }
}
