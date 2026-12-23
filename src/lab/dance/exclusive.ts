/** Un seul test à la fois : en lancer un arrête celui qui tournait, sinon ils se gênent et faussent les mesures. */
let current: (() => void) | null = null

export function takeOver(stop: () => void): void {
  const before = current
  current = null
  before?.()
  current = stop
}
