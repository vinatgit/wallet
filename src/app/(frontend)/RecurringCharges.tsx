'use client'

import { reviewedValue, type Cadence, type RecurringReview, type ReviewItem } from '@/lib/recurring'
import type { AccountData } from '@/lib/wallet-data'
import { markChargeReviewed, type ActionResult } from './actions'
import { useMoney } from './money'
import { formatDay } from './ui'

type Act = (action: () => Promise<ActionResult>, onSuccess?: () => void) => void

const CADENCE_LABELS: Record<Cadence, { name: string; per: string }> = {
  weekly: { name: 'Weekly', per: 'a week' },
  monthly: { name: 'Monthly', per: 'a month' },
  quarterly: { name: 'Quarterly', per: 'a quarter' },
  yearly: { name: 'Yearly', per: 'a year' },
}

/**
 * To review: recurring charges that just started, and subscriptions whose price went up, found in
 * what's already imported (see src/lib/recurring.ts). Shown on Overview only when there is
 * something to look at. "Got it" hides a charge until its price goes up.
 */
export default function RecurringCharges({ review, accounts, act, pending, onShowCharges }: {
  review: RecurringReview
  accounts: AccountData[]
  act: Act
  pending: boolean
  onShowCharges: (item: ReviewItem) => void
}) {
  const money = useMoney()
  const { items } = review
  if (!items.length) return null
  const accountName = (id: number | null) => {
    const account = accounts.find(item => item.id === id)
    if (!account) return ''
    return account.lastFour ? `${account.nickname} •• ${account.lastFour}` : account.nickname
  }
  const hasNew = items.some(item => item.type === 'new')
  const hasUp = items.some(item => item.type === 'price-up')
  const raises = items.filter(item => item.type === 'price-up').length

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

  return <section className="panel charge-review" aria-label="Recurring charges to review">
    <div className="charge-review-heading">
      <p className="section-label">TO REVIEW</p>
      <h3>{items.length} recurring charge{items.length === 1 ? '' : 's'} to look at</h3>
      <span>
        From your data through {formatDay(review.through)}: {[hasNew && 'new charges that repeat', hasUp && (raises === 1 ? 'a price that went up' : 'prices that went up')].filter(Boolean).join(', and ')}.
      </span>
    </div>
    <ul>
      {items.map(item => <li key={`${item.type}:${item.key}`}>
        <div>
          <strong>{item.label} {badge(item)}</strong>
          <span>{describe(item)}</span>
          {item.accountId !== null && <span className="charge-meta">{accountName(item.accountId)}</span>}
        </div>
        <div className="charge-review-actions">
          <button type="button" className="text-button charge-link" onClick={() => onShowCharges(item)}>See charges</button>
          <button type="button" className="btn secondary" disabled={pending} onClick={() => act(() => markChargeReviewed(item.key, reviewedValue(item)))}>Got it</button>
        </div>
      </li>)}
    </ul>
    {items.length > 1 && <p className="recurring-total">Together these add <b>{money.whole.format(review.yearly)}</b> a year to your spending.</p>}
  </section>
}
