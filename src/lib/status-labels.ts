import type { ParsedTransaction, SkippedRow, StatementPreview } from './statement-import'

// What you said a bank's status means, for statuses Wallet doesn't know ("Other", "Reversed").
// Remembered per bank, because the same word can mean different things at different banks.
// Until you label one, its rows are imported and pointed out in the preview.

export type StatusLabel = 'import' | 'skip'
export type StatusLabelData = { source: string; status: string; label: StatusLabel }

/** The settings key prefix of a status label; the rest is statusKey. */
export const STATUS_PREFIX = 'importStatus:'

/** Whose statuses these are: the bank, or the kind of file when it doesn't say. */
export const statusSource = (preview: Pick<StatementPreview, 'institution' | 'format'>) => preview.institution || preview.format

export const statusKey = (source: string, status: string) => `${source}|${status.trim().toLowerCase()}`

/** "other" → "Other". */
export const statusName = (status: string) => status.charAt(0).toUpperCase() + status.slice(1).toLowerCase()

export const skipReason = (status: string) => `You always skip “${statusName(status)}”`

export type StatusLabels = Map<string, StatusLabel>

export const labelsByKey = (labels: StatusLabelData[]): StatusLabels => new Map(labels.map(item => [statusKey(item.source, item.status), item.label]))

/** Reads a saved label back from its settings row, or null if it isn't one. */
export function readStatusLabel(row: { key: string; value: string }): StatusLabelData | null {
  if (!row.key.startsWith(STATUS_PREFIX) || (row.value !== 'import' && row.value !== 'skip')) return null
  const key = row.key.slice(STATUS_PREFIX.length)
  const divider = key.lastIndexOf('|')
  return divider > 0 ? { source: key.slice(0, divider), status: key.slice(divider + 1), label: row.value } : null
}

/** A file's rows with your labels applied: skipped ones moved out, and labelled ones no longer pointed out. */
export function applyStatusLabels(parsed: { preview: StatementPreview; transactions: ParsedTransaction[]; skipped: SkippedRow[] }, labels: StatusLabels) {
  const transactions: ParsedTransaction[] = []
  const skipped = [...parsed.skipped]
  for (const row of parsed.transactions) {
    const label = row.unknownStatus && labels.get(statusKey(statusSource(parsed.preview), row.unknownStatus))
    if (label === 'skip') skipped.push({ line: 0, values: [], reason: skipReason(row.unknownStatus!), row })
    else transactions.push(label ? { ...row, unknownStatus: undefined } : row)
  }
  return { transactions, skipped }
}
