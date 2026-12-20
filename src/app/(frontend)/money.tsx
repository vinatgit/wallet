'use client'

import { createContext, useContext, useMemo, type ReactNode } from 'react'
import { DEFAULT_CURRENCY, makeMoney, type Money } from '@/lib/money'

// The home currency's formatters, shared by every part of the dashboard (see src/lib/money.ts).

const MoneyContext = createContext<Money>(makeMoney(DEFAULT_CURRENCY))

export function MoneyProvider({ currency, children }: { currency: string; children: ReactNode }) {
  const money = useMemo(() => makeMoney(currency), [currency])
  return <MoneyContext.Provider value={money}>{children}</MoneyContext.Provider>
}

export const useMoney = () => useContext(MoneyContext)
