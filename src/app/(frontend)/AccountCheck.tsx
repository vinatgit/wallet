'use client'

import { addDays, type FreshnessReport } from '@/lib/account-freshness'
import type { AccountData } from '@/lib/wallet-data'
import { keepAccountOpen, markNoNewActivity, setAccountClosed, type ActionResult } from './actions'
import { useMoney } from './money'
import { formatDay } from './ui'

type Act = (action: () => Promise<ActionResult>, onSuccess?: () => void) => void

/**
 * Accounts that need a look: ones whose data stops well before your other accounts' (import the
 * statement, or say there was no new activity), and up-to-date ones you haven't used for a year
 * (close it, or keep it and don't be asked again for a year). Shows nothing when all is well.
 */
export default function AccountCheck({ accounts, report, act, pending, onImport }: {
  accounts: AccountData[]
  report: FreshnessReport
  act: Act
  pending: boolean
  /** Opens the import dialog with this account chosen. */
  onImport: (accountId: number) => void
}) {
  const money = useMoney()
  const label = (account: AccountData) => (account.lastFour ? `${account.nickname} •• ${account.lastFour}` : account.nickname)
  const open = accounts.filter(account => !account.closed)
  const behind = open.filter(account => report.byAccount.get(account.id)?.behind)
  const unused = open.filter(account => report.byAccount.get(account.id)?.unused)
  if (!report.reference || (!behind.length && !unused.length)) return null
  const count = behind.length + unused.length

  return <section className="panel account-check" aria-label="Accounts to check">
    <div className="account-check-heading">
      <p className="section-label">ACCOUNTS TO CHECK</p>
      <h3>{count} account{count === 1 ? ' needs' : 's need'} a look</h3>
      <span>Your most up-to-date account goes to {formatDay(report.reference)}.</span>
    </div>
    <ul>
      {behind.map(account => {
        const info = report.byAccount.get(account.id)!
        return <li key={account.id}>
          <div>
            <strong>{label(account)} <span className="account-flag behind">Behind</span></strong>
            <span>{info.coveredThrough ? `Data through ${formatDay(info.coveredThrough)}, ${info.daysBehind} days behind.` : 'No data yet.'} Import its statement, or mark it if nothing new happened.</span>
          </div>
          <div className="account-check-actions">
            <button type="button" className="btn secondary" onClick={() => onImport(account.id)}>Import statement</button>
            <button type="button" className="btn secondary" disabled={pending} onClick={() => act(() => markNoNewActivity(account.id, report.reference))}>No new activity</button>
          </div>
        </li>
      })}
      {unused.map(account => {
        const info = report.byAccount.get(account.id)!
        const noun = account.accountType === 'credit-card' ? 'purchases' : 'activity'
        return <li key={account.id}>
          <div>
            <strong>{label(account)} <span className="account-flag unused">Unused</span></strong>
            <span>
              {info.lastActivity ? `No ${noun} since ${formatDay(info.lastActivity)}.` : `No ${noun} yet.`}
              {info.feesLastYear > 0 && <> It still charged <b>{money.exact.format(info.feesLastYear)}</b> in fees in the last year.</>}
              {' '}Close it?
            </span>
          </div>
          <div className="account-check-actions">
            <button type="button" className="btn secondary" disabled={pending} onClick={() => act(() => setAccountClosed(account.id, true))}>Close account</button>
            <button type="button" className="btn secondary" disabled={pending} onClick={() => act(() => keepAccountOpen(account.id, addDays(report.reference, 365)))}>Keep</button>
          </div>
        </li>
      })}
    </ul>
  </section>
}
