'use client'

import type { FreshnessReport } from '@/lib/account-freshness'
import type { BanksData } from '@/lib/bank-sync'
import type { AccountData } from '@/lib/wallet-data'
import { markNoNewActivity, type ActionResult } from './actions'
import { BankCheckRows, bankChecks, type BankTask } from './BankSync'
import { useMoney } from './money'
import { formatDay } from './ui'

type Act = (action: () => Promise<ActionResult>, onSuccess?: () => void) => void

/** Open accounts whose data stops well before today. One a bank stopped syncing is covered by that bank's row. */
export const behindAccounts = (accounts: AccountData[], report: FreshnessReport) =>
  accounts.filter(account => !account.closed && account.sync !== 'stopped' && report.byAccount.get(account.id)?.behind)

/**
 * Accounts that need a look: ones whose data stops well before today (import the statement, or say
 * there was no new activity). One you haven't used for a year says so on its row, with what it
 * still costs, but being unused never lists an account by itself. Banks that stopped syncing and
 * possible duplicates come first. Shows nothing when all is well.
 */
export default function AccountCheck({ accounts, report, banks, act, pending, onImport, onTask, onSync, onReview }: {
  accounts: AccountData[]
  report: FreshnessReport
  banks: BanksData
  act: Act
  pending: boolean
  /** Opens the import dialog with this account chosen. */
  onImport: (accountId?: number) => void
  onTask: (task: BankTask) => void
  onSync: () => void
  /** Opens the possible duplicates. */
  onReview: () => void
}) {
  const money = useMoney()
  const label = (account: AccountData) => (account.lastFour ? `${account.nickname} •• ${account.lastFour}` : account.nickname)
  const behind = behindAccounts(accounts, report)
  const fromBanks = bankChecks(banks)
  const count = behind.length + fromBanks
  if (!count) return null
  const noun = fromBanks ? 'thing' : 'account'

  return <section className="panel account-check" aria-label="Accounts to check">
    <div className="account-check-heading">
      <p className="section-label">ACCOUNTS TO CHECK</p>
      <h3>{count} {noun}{count === 1 ? ' needs' : 's need'} a look</h3>
    </div>
    <ul>
      <BankCheckRows banks={banks} accounts={accounts} onTask={onTask} onSync={onSync} onReview={onReview} onImport={onImport}/>
      {behind.map(account => {
        const info = report.byAccount.get(account.id)!
        const noun = account.accountType === 'credit-card' ? 'purchases' : 'activity'
        return <li key={account.id}>
          <div>
            <strong>{label(account)} <span className="account-flag behind">Behind</span>{info.unused && <span className="account-flag unused">Unused</span>}</strong>
            <span>{info.coveredThrough ? `Data through ${formatDay(info.coveredThrough)}, ${info.daysBehind} days ago.` : 'No data yet.'} Import its statement, or mark it if nothing new happened.</span>
            {info.unused && <span>
              {info.lastActivity ? `No ${noun} since ${formatDay(info.lastActivity)}.` : `No ${noun} yet.`}
              {info.feesLastYear > 0 && <> It still charged <b>{money.exact.format(info.feesLastYear)}</b> in fees in the last year.</>}
            </span>}
          </div>
          <div className="account-check-actions">
            <button type="button" className="btn secondary" onClick={() => onImport(account.id)}>Import statement</button>
            <button type="button" className="btn secondary" disabled={pending} onClick={() => act(() => markNoNewActivity(account.id, report.today))}>No new activity</button>
          </div>
        </li>
      })}
    </ul>
  </section>
}
