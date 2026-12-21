'use client'

import { useMemo, useState } from 'react'
import { spendValue } from '@/lib/categorize'
import { listGroups, merchantGrouping, suggestGroups, type MerchantGroupEdit } from '@/lib/merchant-groups'
import { merchantKey, merchantLabel } from '@/lib/similar'
import type { TransactionData } from '@/lib/wallet-data'
import { keepMerchantsSeparate, restoreMerchantGroup, saveMerchantGroup, type ActionResult } from './actions'
import Dropdown from './Dropdown'
import { useMoney } from './money'
import { Icon } from './ui'

type Act = (action: () => Promise<ActionResult>, onSuccess?: () => void) => void

/** A group being edited: its name and bank names, and the bank names it had when you started. */
type Draft = { name: string; members: string[]; previous: string[] }

/** The words two or more names start with, e.g. "Costco" for "Costco Whse" and "Costco Gas". */
function sharedStart(labels: string[]) {
  const words = labels.map(label => label.split(' '))
  const shared: string[] = []
  for (let i = 0; i < words[0].length; i++) {
    if (words.every(list => list[i]?.toLowerCase() === words[0][i].toLowerCase())) shared.push(words[0][i])
    else break
  }
  return shared.join(' ') || labels[0]
}

/**
 * Merchant groups: several bank names shown as one merchant, with one total, on the Overview and
 * in the Merchant filter. Lists your groups and the built-in ones, suggests names that look
 * like one merchant, and lets you rename, regroup or ungroup. Never touches categories.
 */
export default function MerchantGroups({ transactions, edits, keptSeparate, focus, notice, act, pending, onClose }: {
  transactions: TransactionData[]
  edits: MerchantGroupEdit[]
  keptSeparate: string[]
  /** Opened from one merchant: its bank names and name, to edit (or to start a group with). */
  focus: { keys: string[]; name: string } | null
  notice: { type: 'ok' | 'error'; text: string } | null
  act: Act
  pending: boolean
  onClose: () => void
}) {
  const money = useMoney()
  const grouping = useMemo(() => merchantGrouping(edits), [edits])

  // Every bank name with spending, biggest first.
  const merchants = useMemo(() => {
    const map = new Map<string, { label: string; total: number }>()
    for (const t of transactions) {
      const value = spendValue(t)
      const key = merchantKey(t.merchant || t.description)
      if (value <= 0 || !key) continue
      const entry = map.get(key) ?? { label: merchantLabel(t.merchant || t.description), total: 0 }
      entry.total += value
      map.set(key, entry)
    }
    return new Map([...map.entries()].sort((a, b) => b[1].total - a[1].total))
  }, [transactions])
  const labelOf = (key: string) => merchants.get(key)?.label ?? key.replace(/\b\w/g, letter => letter.toUpperCase())
  const totalOf = (keys: string[]) => keys.reduce((total, key) => total + (merchants.get(key)?.total ?? 0), 0)

  const groups = listGroups(edits, [...merchants.keys()])
  const suggestions = suggestGroups([...merchants.keys()], edits, new Set(keptSeparate))

  const [draft, setDraft] = useState<Draft | null>(() => {
    if (!focus) return null
    const group = groups.find(item => item.members.some(key => focus.keys.includes(key)))
    return group ? { name: group.name, members: group.members, previous: group.members } : { name: focus.name, members: focus.keys, previous: [] }
  })
  // Which suggestion's name you're typing, and the names typed so far.
  const [suggestionNames, setSuggestionNames] = useState<Record<string, string>>({})
  // Names you unticked in a suggestion: they're left out when you merge it.
  const [unticked, setUnticked] = useState<Record<string, string[]>>({})
  const [search, setSearch] = useState('')

  const needle = search.trim().toLowerCase()
  const visible = needle ? groups.filter(group => group.name.toLowerCase().includes(needle) || group.members.some(key => labelOf(key).toLowerCase().includes(needle))) : groups
  // A draft for a group that's already listed shows in its row; a new one shows above the list.
  const draftIsNew = draft !== null && !groups.some(group => group.members.some(key => draft.previous.includes(key)))
  const addOptions = draft ? [...merchants.keys()].filter(key => !draft.members.includes(key)).map(key => {
    const group = grouping.nameOf(key)
    return { value: key, label: labelOf(key), group: group ? `In ${group}` : undefined }
  }).sort((a, b) => (a.group ? 1 : 0) - (b.group ? 1 : 0)) : []

  function save() {
    if (!draft) return
    act(() => saveMerchantGroup(draft), () => setDraft(null))
  }

  const editor = (current: Draft) => <div className="wallet-groups-editor">
    <label className="wallet-groups-name"><span>Group name</span>
      <input value={current.name} autoFocus maxLength={60} onChange={event => setDraft({ ...current, name: event.target.value })} placeholder="e.g. Costco"/>
    </label>
    <div className="wallet-groups-chips" aria-label="Bank names in this group">
      {current.members.map(key => <span className="wallet-groups-chip" key={key}>
        {labelOf(key)}<small>{money.whole.format(totalOf([key]))}</small>
        <button type="button" aria-label={`Take ${labelOf(key)} out`} onClick={() => setDraft({ ...current, members: current.members.filter(item => item !== key) })}><Icon name="x" size={12}/></button>
      </span>)}
      <Dropdown searchable ariaLabel="Add a bank name" options={addOptions} value="" placeholder="+ Add a name" variant="pill" onChange={key => setDraft({ ...current, members: [...current.members, key] })}/>
    </div>
    <div className="wallet-groups-editor-actions">
      <button type="button" className="btn secondary" onClick={() => setDraft(null)}>Cancel</button>
      <button type="button" className="btn primary" disabled={pending || !current.name.trim() || current.members.length === 0} onClick={save}>Save group</button>
    </div>
  </div>

  return <div className="modal-backdrop" onMouseDown={() => !pending && onClose()}>
    <section className="import-modal wallet-import-wide" role="dialog" aria-label="Merchant groups" onMouseDown={event => event.stopPropagation()}>
      <button className="modal-close" onClick={onClose} aria-label="Close"><Icon name="x"/></button>
      <p className="section-label">MERCHANTS</p>
      <h2>Merchant groups</h2>
      <p>A group shows several bank names as one merchant, with one total, on the Overview and in the Merchant filter. Groups never change categories: Category rules still look at each bank name on its own, so Costco Whse can stay Groceries while Costco Gas stays Transport. A group of one bank name just renames it.</p>
      {notice && <p className={`settings-notice ${notice.type}`} role="status">{notice.text}</p>}

      {suggestions.length > 0 && <div className="wallet-groups-suggest" role="region" aria-label="Suggested groups">
        <p className="wallet-groups-heading">Look like the same merchant <span>{suggestions.length}</span></p>
        {suggestions.map(suggestion => {
          const left = unticked[suggestion.key] ?? []
          const ticked = suggestion.members.filter(key => !left.includes(key))
          const toggle = (key: string) => setUnticked({ ...unticked, [suggestion.key]: left.includes(key) ? left.filter(item => item !== key) : [...left, key] })
          const name = suggestionNames[suggestion.key] ?? (ticked.length ? sharedStart(ticked.map(labelOf)) : '')
          return <div className="wallet-groups-suggestion" key={suggestion.key}>
            <div>
              <div className="wallet-groups-picks" role="group" aria-label={`Names to merge: ${suggestion.members.map(labelOf).join(', ')}`}>
                {suggestion.members.map(key => <label key={key} className={`wallet-groups-pick ${left.includes(key) ? 'off' : ''}`}>
                  <input type="checkbox" checked={!left.includes(key)} onChange={() => toggle(key)}/>
                  {labelOf(key)}<small>{money.whole.format(totalOf([key]))}</small>
                </label>)}
              </div>
              <small>{ticked.length < 2 ? 'Tick at least two names to merge' : `Merge ${ticked.length} of ${suggestion.members.length}: ${money.whole.format(totalOf(ticked))} spent`}</small>
            </div>
            <div className="wallet-groups-suggestion-actions">
              <input aria-label={`Name for ${suggestion.members.map(labelOf).join(' and ')}`} value={name} maxLength={60} onChange={event => setSuggestionNames({ ...suggestionNames, [suggestion.key]: event.target.value })}/>
              <button type="button" className="btn secondary" disabled={pending} onClick={() => act(() => keepMerchantsSeparate(suggestion.key))}>Keep separate</button>
              <button type="button" className="btn primary" disabled={pending || !name.trim() || ticked.length < 2} onClick={() => act(() => saveMerchantGroup({ name, members: ticked, previous: [] }))}>Merge</button>
            </div>
          </div>
        })}
      </div>}

      <div className="rules-toolbar">
        <label className="rules-search"><Icon name="search" size={15}/><input type="search" placeholder="Find a merchant" aria-label="Find a merchant" value={search} onChange={event => setSearch(event.target.value)}/></label>
        <button type="button" className="btn secondary" onClick={() => setDraft(draft && draftIsNew ? null : { name: '', members: [], previous: [] })}>{draft && draftIsNew ? 'Cancel' : 'New group'}</button>
      </div>

      {draft && draftIsNew && editor(draft)}

      <div className="wallet-import-table rules-table wallet-groups-table">
        <table>
          <thead><tr><th>Group</th><th>Bank names in it</th><th className="amount">Spent</th><th><span className="visually-hidden">Actions</span></th></tr></thead>
          <tbody>
            {visible.length === 0 && <tr><td colSpan={4} className="wallet-muted">{groups.length ? 'No groups match.' : 'No groups yet. Merge a suggestion above, or start a new group.'}</td></tr>}
            {visible.map(group => {
              const editing = draft !== null && !draftIsNew && group.members.some(key => draft.previous.includes(key))
              if (editing) return <tr key={group.id} className="rules-row wallet-groups-editing"><td colSpan={4}>{editor(draft)}</td></tr>
              return <tr key={group.id} className="rules-row">
                <td><strong>{group.name}</strong><em className={`rules-status ${group.builtIn ? 'learned' : 'pinned'}`}>{group.builtIn ? 'Built in' : 'Set by you'}</em></td>
                <td><div className="wallet-groups-chips">{group.members.map(key => <span className="wallet-groups-chip" key={key}>{labelOf(key)}<small>{money.whole.format(totalOf([key]))}</small></span>)}</div></td>
                <td className="amount"><strong>{money.whole.format(totalOf(group.members))}</strong></td>
                <td className="rules-actions">
                  <button type="button" className="text-button" disabled={pending} onClick={() => setDraft({ name: group.name, members: group.members, previous: group.members })} aria-label={`Edit ${group.name}`}>Edit</button>
                  <button type="button" className="text-button wallet-groups-quiet" disabled={pending} onClick={() => act(() => saveMerchantGroup({ name: group.name, members: [], previous: group.members }))} aria-label={`Ungroup ${group.name}`}>Ungroup</button>
                </td>
              </tr>
            })}
          </tbody>
        </table>
      </div>

      {(keptSeparate.length > 0 || grouping.keptApart.length > 0) && <div className="wallet-groups-kept" role="region" aria-label="Kept separate">
        <p className="wallet-groups-heading quiet">Kept separate</p>
        {keptSeparate.map(key => <div className="wallet-groups-kept-row" key={key}>
          <span>{key.split('|').map(labelOf).join(' · ')}</span>
          <button type="button" className="text-button" disabled={pending} onClick={() => act(() => keepMerchantsSeparate(key, false))}>Suggest again</button>
        </div>)}
        {grouping.keptApart.map(key => <div className="wallet-groups-kept-row" key={key}>
          <span>{labelOf(key)} <small>on its own</small></span>
          <button type="button" className="text-button" disabled={pending} onClick={() => act(() => restoreMerchantGroup(key))}>Put back</button>
        </div>)}
      </div>}

      <p className="settings-note">Renaming a group only changes the name you see. Taking a bank name out of a group, or ungrouping, puts its transactions back under their own name. Nothing here changes a transaction&apos;s category.</p>
      <div className="modal-actions"><button className="btn primary" onClick={onClose}>Done</button></div>
    </section>
  </div>
}

