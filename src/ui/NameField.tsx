import { useState } from 'react'
import { Check, Pencil } from 'lucide-react'
import { IconButton } from './Button'
import s from './ui.module.css'

/** Champ de nom : s'enregistre en quittant le champ ou avec Entrée. Vidé, il rend le nom d'origine. */
export function NameInput({ name, label, onSave, autoFocus = false, onDone }: { name: string; label: string; onSave: (name: string) => void; autoFocus?: boolean; onDone?: () => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <input
      className={s.nameInput} value={draft ?? name} aria-label={label} maxLength={80} autoFocus={autoFocus} enterKeyHint="done"
      onFocus={(e) => { if (autoFocus) e.currentTarget.select() }}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => { if (draft !== null && draft.trim() !== name) onSave(draft.trim()); setDraft(null); onDone?.() }}
      onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur() }}
    />
  )
}

/** Un titre qu'on renomme en touchant le crayon. */
export function Renamable({ name, label, onSave }: { name: string; label: string; onSave: (name: string) => void }) {
  const [editing, setEditing] = useState(false)
  return (
    <div className={s.renamable}>
      {editing
        ? <><NameInput name={name} label={label} onSave={onSave} autoFocus onDone={() => setEditing(false)} /><IconButton label="Enregistrer le nom"><Check size={20} aria-hidden="true" /></IconButton></>
        : <><h1>{name}</h1><IconButton label="Renommer" onClick={() => setEditing(true)}><Pencil size={18} aria-hidden="true" /></IconButton></>}
    </div>
  )
}
