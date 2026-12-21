'use client'

import { useState, useTransition } from 'react'
import { reviewedValue, type Cadence, type RecurringReview, type ReviewItem } from '@/lib/recurring'
import type { AccountData } from '@/lib/wallet-data'
import { markChargeReviewed } from './actions'
import { useMoney } from './money'
import { formatDay } from './ui'

const CADENCE_LABELS: Record<Cadence, { name: string; per: string }> = {
  weekly: { name: 'Weekly', per: 'a week' },
  monthly: { name: 'Monthly', per: 'a month' },
  quarterly: { name: 'Quarterly', per: 'a quarter' },
  yearly: { name: 'Yearly', per: 'a year' },
}

/**
 * The import dialog's last step: recurring charges that just started, and subscriptions whose
 * price went up (see src/lib/recurring.ts). "Got it" hides one until its price goes up; anything
 * left comes back at the next import.
 */
export default function ChargeReview({ review, accounts, onDone }: { review: RecurringReview; accounts: AccountData[]; onDone: () => void }) {
  const money = useMoney()
  const [pending, startTransition] = useTransition()
  const [seen, setSeen] = useState<Set<string>>(() => new Set())
  const [open, setOpen] = useState<string | null>(null)
  const [error, setError] = useState('')
  const items = review.items.filter(item => !seen.has(item.key))

  const accountName = (id: number | null) => {
    const account = accounts.find(item => item.id === id)
    if (!account) return ''
    return account.lastFour ? `${account.nickname} •• ${account.lastFour}` : account.nickname
  }

  const describe = (item: ReviewItem) => {
    const { per } = CADENCE_LABELS[item.cadence]
    if (item.type === 'price-up') {
      return <>{money.exact.format(item.previous ?? 0)} → {money.exact.format(item.amount)} {per} from {formatDay(item.since)}. <b>+{money.whole.format(item.yearly)}</b> a year.</>
    }
    if (item.cadence === 'yearly') {
      return <>{money.exact.format(item.amount)} a year since {formatDay(item.since)}. About <b>{money.whole.format(item.yearly)}</b> a year.</>
    }
    const amount = item.bill ? `${money.whole.format(item.low)} to ${money.whole.format(item.high)} ${per}` : `${money.exact.format(item.amount)} ${per}`
    return <>{amount} since {formatDay(item.since)}, {item.count} charges so far{item.bill ? ', the amount changes' : ''}. About <b>{money.whole.format(item.yearly)}</b> a year.</>
  }

  const badge = (item: ReviewItem) => {
    if (item.type === 'price-up') return <span className="charge-flag up">Price up</span>
    const cadence = CADENCE_LABELS[item.cadence].name
    return <span className={`charge-flag ${item.bill ? 'bill' : item.cadence === 'yearly' ? 'yearly' : 'new'}`}>{item.bill ? 'New bill' : 'New'} · {cadence}</span>
  }

  function gotIt(item: ReviewItem) {
    setError('')
    startTransition(async () => {
      const result = await markChargeReviewed(item.key, reviewedValue(item))
      if (result.ok) setSeen(current => new Set(current).add(item.key))
      else setError(result.error)
    })
  }

  const kinds = [review.items.some(item => item.type === 'new') && 'new charges that repeat', review.items.some(item => item.type === 'price-up') && 'prices that went up'].filter(Boolean).join(' and ')

  return <div className="charge-review" role="region" aria-label="Recurring charges to review">
    <p className="section-label">IMPORTED · ONE MORE THING</p>
    <h2>Recurring charges to review</h2>
    <p className="charge-review-intro">In your data through {formatDay(review.through)}: {kinds}. Anything you don&apos;t mark comes back at your next import.</p>
    {error && <div className="import-error">{error}</div>}
    {items.length === 0
      ? <p className="charge-review-empty">All reviewed.</p>
      : <ul>
        {items.map(item => <li key={item.key}>
          <div className="charge-review-row">
            <div>
              <strong>{item.label} {badge(item)}</strong>
              <span>{describe(item)}</span>
              {item.accountId !== null && accountName(item.accountId) && <span className="charge-meta">{accountName(item.accountId)}</span>}
            </div>
            <div className="charge-review-actions">
              <button type="button" className="text-button charge-link" aria-expanded={open === item.key} onClick={() => setOpen(open === item.key ? null : item.key)}>{open === item.key ? 'Hide charges' : 'See charges'}</button>
              <button type="button" className="btn secondary" disabled={pending} onClick={() => gotIt(item)}>Got it</button>
            </div>
          </div>
          {open === item.key && <table className="charge-list" aria-label={`Charges from ${item.label}`}>
            <tbody>{[...item.charges].reverse().map(charge => <tr key={charge.id}>
              <td>{formatDay(charge.date)}</td>
              <td className="amount">{money.exact.format(charge.amount)}</td>
            </tr>)}</tbody>
          </table>}
        </li>)}
      </ul>}
    {items.length > 1 && <p className="recurring-total">Together these add <b>{money.whole.format(items.reduce((sum, item) => sum + item.yearly, 0))}</b> a year to your spending.</p>}
    <button className="btn primary full review-button" onClick={onDone}>Done</button>
  </div>
}
