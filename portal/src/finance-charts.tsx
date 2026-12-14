import React, { useMemo, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

export interface FinanceEntry {
  id: string;
  type: 'income' | 'expense' | string;
  title: string;
  category: string;
  amount: number;
  status: string;
  reference?: string;
  date: string;
  notes?: string;
}

export interface BudgetEntry {
  id: string;
  category: string;
  period: string;
  allocated: number;
  notes?: string;
  updatedAt?: string;
}

export interface FinanceChartsProps {
  entries: FinanceEntry[];
  budgets: BudgetEntry[];
}

interface TooltipItem {
  name?: string;
  value?: number | string;
  color?: string;
  payload?: Record<string, unknown>;
}

interface CustomTooltipProps {
  active?: boolean;
  label?: string;
  payload?: readonly TooltipItem[];
  mode: 'cashflow' | 'budget';
}

function formatNgn(value: number): string {
  const num = Math.round(Number(value || 0));
  const prefix = num < 0 ? '-₦' : '₦';
  return `${prefix}${Math.abs(num).toLocaleString('en-NG')}`;
}

function formatCompactNgn(value: number): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (abs >= 1_000_000) {
    return `${sign}₦${(abs / 1_000_000).toFixed(1)}M`;
  }
  if (abs >= 1_000) {
    return `${sign}₦${Math.round(abs / 1_000)}k`;
  }
  return `${sign}₦${abs}`;
}

function formatPeriodLabel(key: string, grouping: 'month' | 'day'): string {
  if (!key) {
    return 'Unknown';
  }
  if (grouping === 'month') {
    const parts = key.split('-');
    if (parts.length >= 2) {
      const year = Number(parts[0]);
      const month = Number(parts[1]) - 1;
      const dt = new Date(Date.UTC(year, month, 1));
      if (!Number.isNaN(dt.getTime())) {
        return dt.toLocaleDateString('en-US', { month: 'short', year: '2-digit', timeZone: 'UTC' });
      }
    }
    return key;
  }
  return key.slice(5);
}

function FinanceTooltip({ active, label, payload, mode }: CustomTooltipProps) {
  if (!active || !payload || payload.length === 0) {
    return null;
  }
  const row = payload[0]?.payload || {};

  return (
    <div
      style={{
        background: '#ffffff',
        border: '1px solid #d4daf5',
        borderRadius: '10px',
        padding: '10px 12px',
        boxShadow: '0 8px 20px rgba(10, 16, 84, 0.08)',
        fontSize: '12px',
        color: '#10154d',
        minWidth: '175px',
      }}
    >
      <div style={{ fontWeight: 700, marginBottom: '6px', fontFamily: 'Manrope, sans-serif' }}>
        {label}
      </div>
      {payload.map((item, idx) => (
        <div
          key={`${item.name || 'metric'}-${idx}`}
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            gap: '14px',
            marginTop: '3px',
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          <span style={{ color: '#5a6584' }}>{item.name}</span>
          <strong style={{ color: item.color || '#10154d', fontWeight: 700 }}>
            {formatNgn(Number(item.value || 0))}
          </strong>
        </div>
      ))}
      {mode === 'budget' && typeof row.utilization === 'number' ? (
        <div
          style={{
            marginTop: '6px',
            paddingTop: '6px',
            borderTop: '1px solid #eceff9',
            display: 'flex',
            justifyContent: 'space-between',
            fontVariantNumeric: 'tabular-nums',
            color: Number(row.utilization) > 100 ? '#9d1c1c' : '#5a6584',
            fontWeight: 600,
          }}
        >
          <span>Utilization</span>
          <span>{Number(row.utilization)}% ({String(row.healthLabel || '')})</span>
        </div>
      ) : null}
    </div>
  );
}

function FinanceChartsPanel({ entries, budgets }: FinanceChartsProps) {
  const [grouping, setGrouping] = useState<'month' | 'day'>('month');

  const cashFlowSeries = useMemo(() => {
    const buckets = new Map<string, { rawKey: string; label: string; income: number; expense: number; net: number }>();

    for (const item of entries || []) {
      const dateStr = String(item.date || '').slice(0, 10);
      if (!dateStr) {
        continue;
      }
      const key = grouping === 'month' ? dateStr.slice(0, 7) : dateStr;
      const existing = buckets.get(key) || {
        rawKey: key,
        label: formatPeriodLabel(key, grouping),
        income: 0,
        expense: 0,
        net: 0,
      };
      const amount = Math.max(0, Number(item.amount || 0));
      if (item.type === 'income') {
        existing.income += amount;
      } else {
        existing.expense += amount;
      }
      existing.net = existing.income - existing.expense;
      buckets.set(key, existing);
    }

    return Array.from(buckets.values()).sort((a, b) => a.rawKey.localeCompare(b.rawKey));
  }, [entries, grouping]);

  const budgetSeries = useMemo(() => {
    const spendByCategory = new Map<string, number>();
    for (const item of entries || []) {
      if (item.type !== 'expense') {
        continue;
      }
      const cat = String(item.category || 'Operations').trim() || 'Operations';
      spendByCategory.set(cat, (spendByCategory.get(cat) || 0) + Math.max(0, Number(item.amount || 0)));
    }

    return (budgets || []).map((b) => {
      const allocated = Math.max(0, Number(b.allocated || 0));
      const spent = spendByCategory.get(b.category) || 0;
      const utilization = allocated > 0 ? Math.round((spent / allocated) * 100) : 0;
      const healthLabel = utilization > 100 ? 'Over Budget' : utilization >= 80 ? 'Near Limit' : 'On Track';
      const spendColor = utilization > 100 ? '#dc2626' : utilization >= 80 ? '#d97706' : '#16a34a';
      return {
        category: b.category,
        allocated,
        spent,
        utilization,
        healthLabel,
        spendColor,
      };
    });
  }, [entries, budgets]);

  return (
    <div className="finance-charts-grid">
      <article className="portal-panel finance-chart-card">
        <div className="panel-head">
          <div>
            <h2>Cash Flow Overview</h2>
            <span>Inflows, expenses &amp; net cash flow (NGN)</span>
          </div>
          <div className="segmented-control" role="group" aria-label="Cash flow grouping">
            <button
              type="button"
              className={`segmented-btn${grouping === 'month' ? ' is-active' : ''}`}
              onClick={() => setGrouping('month')}
            >
              Monthly
            </button>
            <button
              type="button"
              className={`segmented-btn${grouping === 'day' ? ' is-active' : ''}`}
              onClick={() => setGrouping('day')}
            >
              By Date
            </button>
          </div>
        </div>
        {cashFlowSeries.length === 0 ? (
          <p className="portal-empty">
            No cash flow entries recorded yet. Log an income or expense entry to view Recharts cash flow trends.
          </p>
        ) : (
          <div className="recharts-box">
            <ResponsiveContainer width="100%" height={270}>
              <ComposedChart data={cashFlowSeries} margin={{ top: 10, right: 12, left: 4, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e6eaf8" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#5a6584' }} axisLine={{ stroke: '#dde1f4' }} tickLine={false} />
                <YAxis tickFormatter={formatCompactNgn} tick={{ fontSize: 11, fill: '#5a6584' }} axisLine={false} tickLine={false} width={66} />
                <Tooltip content={(props) => <FinanceTooltip active={props.active} label={String(props.label ?? '')} payload={props.payload as readonly TooltipItem[] | undefined} mode="cashflow" />} />
                <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '6px' }} iconType="circle" />
                <Bar dataKey="income" name="Cash Inflow" fill="#00006A" radius={[4, 4, 0, 0]} maxBarSize={32} />
                <Bar dataKey="expense" name="Expenses" fill="#d97706" radius={[4, 4, 0, 0]} maxBarSize={32} />
                <Line type="monotone" dataKey="net" name="Net Cash Flow" stroke="#16a34a" strokeWidth={2.5} dot={{ r: 3.5, fill: '#16a34a' }} activeDot={{ r: 5 }} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        )}
      </article>

      <article className="portal-panel finance-chart-card">
        <div className="panel-head">
          <div>
            <h2>Budget vs. Actual Spending</h2>
            <span>Category allocations compared against logged expenses</span>
          </div>
        </div>
        {budgetSeries.length === 0 ? (
          <p className="portal-empty">
            No category budgets defined yet. Add a budget limit below to compare allocated vs. actual spend.
          </p>
        ) : (
          <div className="recharts-box">
            <ResponsiveContainer width="100%" height={270}>
              <BarChart data={budgetSeries} margin={{ top: 10, right: 12, left: 4, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e6eaf8" vertical={false} />
                <XAxis dataKey="category" tick={{ fontSize: 11, fill: '#5a6584' }} axisLine={{ stroke: '#dde1f4' }} tickLine={false} />
                <YAxis tickFormatter={formatCompactNgn} tick={{ fontSize: 11, fill: '#5a6584' }} axisLine={false} tickLine={false} width={66} />
                <Tooltip content={(props) => <FinanceTooltip active={props.active} label={String(props.label ?? '')} payload={props.payload as readonly TooltipItem[] | undefined} mode="budget" />} />
                <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '6px' }} iconType="circle" />
                <Bar dataKey="allocated" name="Allocated Budget" fill="#c7d0f6" radius={[4, 4, 0, 0]} maxBarSize={30} />
                <Bar dataKey="spent" name="Actual Spend" fill="#16a34a" radius={[4, 4, 0, 0]} maxBarSize={30}>
                  {budgetSeries.map((entry) => (
                    <Cell key={entry.category} fill={entry.spendColor} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </article>
    </div>
  );
}

const roots = new WeakMap<HTMLElement, Root>();

export function mount(container: HTMLElement | null, props: FinanceChartsProps): void {
  if (!container) {
    return;
  }
  let root = roots.get(container);
  if (!root) {
    root = createRoot(container);
    roots.set(container, root);
  }
  root.render(
    <React.StrictMode>
      <FinanceChartsPanel entries={props.entries || []} budgets={props.budgets || []} />
    </React.StrictMode>,
  );
}

export function unmount(container: HTMLElement | null): void {
  if (!container) {
    return;
  }
  const root = roots.get(container);
  if (root) {
    root.unmount();
    roots.delete(container);
  }
}
