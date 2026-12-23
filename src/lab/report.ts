import { readLog, readRecord, TESTS } from './ui'

const yn = (b: boolean) => (b ? 'oui' : 'non')

export function envInfo(): [string, string][] {
  const nav = navigator as Navigator & { standalone?: boolean; audioSession?: unknown }
  const standalone = nav.standalone === true || matchMedia('(display-mode: standalone)').matches
  return [
    ['App installée (écran d’accueil)', yn(standalone)],
    ['Navigateur', navigator.userAgent],
    ['audioSession', yn('audioSession' in navigator)],
    ['Wake Lock', yn('wakeLock' in navigator)],
    ['speechSynthesis', yn('speechSynthesis' in window)],
    ['OPFS (getDirectory)', yn(!!navigator.storage?.getDirectory)],
    ['requestVideoFrameCallback', yn('requestVideoFrameCallback' in HTMLVideoElement.prototype)],
    ['Réseau', navigator.onLine ? 'en ligne' : 'hors ligne'],
  ]
}

const VERDICT_TXT = { ok: 'RÉUSSI', mixed: 'MITIGÉ', ko: 'ÉCHEC' } as const

export function buildReport(title = 'Résultats phase 0', tests = TESTS): string {
  const out = [`# ${title} (${new Date().toLocaleString('fr-FR')})`, '']
  for (const [k, v] of envInfo()) out.push(`- ${k} : ${v}`)
  out.push('')
  for (const t of tests) {
    const r = readRecord(t.id)
    out.push(`## ${t.title}`, `Verdict : ${r.verdict ? VERDICT_TXT[r.verdict] : 'non testé'}`, r.note ? `Remarque : ${r.note}` : '', ...readLog(t.id).map((l) => `  ${l}`), '')
  }
  return out.join('\n')
}
