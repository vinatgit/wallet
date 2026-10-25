# Expenditure History Dashboard — Layout Proposal

## Goal

Create a clear personal and household finance dashboard where users can:

- compare total expenditure across years;
- understand spending by category;
- inspect monthly trends within a selected year;
- identify unusually large transactions or changes;
- search, filter, sort, and export detailed expenditure records.

This document defines the proposed layout only. UI implementation begins after approval.

## Page Structure

### 1. Header

- **Page title:** Expenditure history
- Short supporting text: “Track how spending changes over time.”
- Primary action: **Import statement**
- Secondary action: **Export report**
- “Last updated” timestamp

### 2. Global Filter Bar

Sticky on desktop so it remains available while scrolling.

- **Date range:** All time / selected years / custom range
- **Category:** Multi-select
- **Account:** Multi-select for cash, current accounts, savings, and credit cards
- **Amount range**
- **Search**
- **Compare with:** Previous year / selected year
- **Reset filters**

All charts, summary cards, and tables update from the same filters. Active filters appear as removable chips beneath the bar.

### 3. Summary Cards

Four cards in one row on desktop, two-by-two on tablet, and stacked on mobile.

1. **Total expenditure** — selected period total in USD and percentage change
2. **Average per month** — average monthly spend
3. **Highest-spend category** — category name, amount, and share
4. **Largest purchase** — amount, date, and merchant/description

Positive increases should not automatically appear “good”; use neutral language and clear up/down indicators.

### 4. Yearly Overview

**Primary chart: Annual expenditure**

- Vertical bar chart showing total expenditure for each year
- Optional comparison line for the prior-year average
- Clicking a year selects it for the sections below
- Tooltip: total amount, transaction count, and year-over-year change

**Companion table: Year summary**

| Year | Total | Change | Monthly average | Top category | Transactions |
|---|---:|---:|---:|---|---:|

The table provides an accessible, precise alternative to the chart.

### 5. Selected Year Detail

Section heading dynamically reflects the chosen year, for example **2025 breakdown**.

#### Monthly spending trend

- Area or line chart with one point per month
- Optional second line for the comparison year
- Clicking a month filters the transaction table

#### Category distribution

- Horizontal bar chart, sorted from highest to lowest expenditure
- Shows category name, amount, and percentage of selected-year spend
- Prefer this over a donut chart when there are many categories
- Clicking a category filters the monthly chart and transaction table

Desktop layout: monthly chart takes two-thirds width; category chart takes one-third. Stack vertically on smaller screens.

### 6. Category Analysis

**Chart: Category trends over time**

- Multi-series line chart or stacked bars
- User selects up to five categories to compare
- Toggle between **amount** and **percentage of total**
- Granularity toggle: monthly / quarterly / yearly

**Table: Category performance**

| Category | Selected period | Previous period | Change | Share of total | Average transaction |
|---|---:|---:|---:|---:|---:|

Default sort: highest selected-period expenditure.

### 7. Detailed Expenditure Table

Full-width table with:

| Date | Description | Category | Account | Amount | Year | Actions |
|---|---|---|---|---:|---:|---|

Table behavior:

- sortable columns;
- search and pagination;
- row count and filtered total;
- column visibility control;
- dense/comfortable row toggle;
- export filtered results;
- clicking a row opens a side panel with full details.

On mobile, each transaction becomes a compact card with date, description, category, and amount visible first.

### 8. Statement Import

The **Import statement** action opens a guided upload flow instead of a manual expense form.

1. Choose the financial account or create a new account label.
2. Upload a monthly or yearly statement exported by a bank or credit card provider.
3. Select the statement format: CSV initially, with PDF/XLSX shown as future options if not implemented.
4. Preview detected columns and map date, description, category, and amount.
5. Review invalid or duplicate rows before import.
6. Confirm the import and display a summary of added, skipped, and rejected transactions.

Import history should show the source account, file name, covered period, upload date, and result. Imported transactions feed all dashboard charts and tables.

## Desktop Wireframe

```text
┌──────────────────────────────────────────────────────────────────────┐
│ Expenditure history                         [Export] [Add expense]   │
│ Track how spending changes over time.              Updated recently │
├──────────────────────────────────────────────────────────────────────┤
│ Date range | Categories | Account | Amount | Search | Compare | Reset│
│ Active filter chips                                                   │
├────────────────┬────────────────┬────────────────┬───────────────────┤
│ Total spend    │ Avg / month    │ Top category   │ Largest expense   │
├──────────────────────────────────────────────┬───────────────────────┤
│ Annual expenditure chart                     │ Year summary          │
│                                              │ table                 │
├──────────────────────────────────────────────┴───────────────────────┤
│ Selected year: 2025                                                   │
├──────────────────────────────────────────────┬───────────────────────┤
│ Monthly spending trend                       │ Category distribution │
├──────────────────────────────────────────────┴───────────────────────┤
│ Category trends over time                                            │
├──────────────────────────────────────────────────────────────────────┤
│ Category performance table                                           │
├──────────────────────────────────────────────────────────────────────┤
│ Detailed expenditure table                                           │
└──────────────────────────────────────────────────────────────────────┘
```

## Visual Direction

- **Style:** professional, calm, data-first, and spacious
- **Surface:** warm off-white page with white chart/table panels
- **Primary color:** deep navy or indigo
- **Chart palette:** distinct but muted colors that remain legible together
- **Typography:** highly readable sans serif with tabular numerals for amounts
- **Currency:** format all monetary values as USD, for example `$12,450.80`
- **Cards:** subtle borders rather than heavy shadows
- **Status colors:** reserve red/amber for warnings or overspend, not general decoration
- **Accessibility:** do not rely on color alone; include labels, patterns, icons, and table alternatives

## Responsive Behavior

- **Desktop (1200px+):** 12-column dashboard grid
- **Tablet:** two-column cards; charts stack where labels would become crowded
- **Mobile:** single-column flow, horizontally scrollable tables, compact filters in a slide-over panel
- Preserve chart labels and totals rather than shrinking charts until they become unreadable

## Proposed Demo Data

For the first UI version:

- 5 years of history;
- 10 household categories: Housing, Groceries, Dining out, Transport, Utilities, Healthcare, Insurance, Shopping, Entertainment, and Other;
- monthly totals for each year;
- 40–60 realistic transactions;
- one comparison year and optional annual budget values.

## Approval Choices

Please confirm or adjust:

Confirmed:

- **Audience:** Personal/household expenditure
- **Data entry:** Monthly or yearly bank/credit-card statement upload
- **Currency:** USD
- **Reporting:** Actual expenditure only; no budgets

Still to confirm:

1. Preferred visual direction: **light professional** (proposed), dark, or brand-specific?
