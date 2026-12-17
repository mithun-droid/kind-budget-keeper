import { useMemo } from "react";
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip } from "recharts";
import { CATEGORIES, categoryLabel, type Category } from "./categories";

const COLORS: Record<Category, string> = {
  fixed_bills: "oklch(0.70 0.13 230)",   // calm blue
  daily_living: "oklch(0.75 0.16 150)",  // emerald
  shopping: "oklch(0.78 0.15 60)",       // amber
  unplanned: "oklch(0.70 0.17 20)",      // soft crimson
};

const fmt = (n: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(n);

interface Props {
  transactions: { amount: number; category: Category }[];
}

export function SpendingPie({ transactions }: Props) {
  const { data, total } = useMemo(() => {
    const totals = new Map<Category, number>();
    for (const t of transactions) {
      totals.set(t.category, (totals.get(t.category) ?? 0) + t.amount);
    }
    const data = CATEGORIES
      .map((c) => ({ id: c.id, name: c.label, value: totals.get(c.id) ?? 0 }))
      .filter((d) => d.value > 0);
    const total = data.reduce((s, d) => s + d.value, 0);
    return { data, total };
  }, [transactions]);

  return (
    <section className="page-width px-6 mt-6">
      <div className="card-soft p-5 sm:p-6">
        <header className="mb-4 flex items-baseline justify-between gap-3">
          <div>
            <div className="eyebrow">Monthly breakdown</div>
            <h2 className="mt-1 text-lg font-semibold tracking-tight">Spending by category</h2>
          </div>
          <span className="shrink-0 rounded-full bg-muted px-3 py-1 text-[11px] font-medium text-muted-foreground">This month</span>
        </header>

        {data.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            No spending logged yet.
          </p>
        ) : (
          <div className="flex flex-col items-center gap-5 sm:flex-row sm:gap-7">
            <div className="relative size-44 shrink-0 sm:size-48">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={data}
                    dataKey="value"
                    nameKey="name"
                    innerRadius={56}
                    outerRadius={82}
                    paddingAngle={2}
                    stroke="none"
                  >
                    {data.map((d) => (
                      <Cell key={d.id} fill={COLORS[d.id as Category]} />
                    ))}
                  </Pie>
                  <Tooltip
                    formatter={(v: number) => fmt(v)}
                    contentStyle={{
                      borderRadius: 12,
                      border: "1px solid oklch(0.92 0.005 260)",
                      fontSize: 12,
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
              <div className="pointer-events-none absolute inset-0 grid place-items-center">
                <div className="text-center">
                  <div className="text-[10px] uppercase tracking-wider text-muted-foreground">Total</div>
                  <div className="numeric text-sm font-semibold">{fmt(total)}</div>
                </div>
              </div>
            </div>

            <ul className="grid w-full min-w-0 flex-1 gap-2 sm:gap-2.5">
              {data
                .sort((a, b) => b.value - a.value)
                .map((d) => {
                  const pct = total > 0 ? Math.round((d.value / total) * 100) : 0;
                  return (
                    <li key={d.id} className="flex items-center gap-3 rounded-xl bg-muted/40 px-3 py-2.5">
                      <span
                        className="size-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: COLORS[d.id as Category] }}
                      />
                      <span className="min-w-0 flex-1 truncate text-sm font-medium">{categoryLabel(d.id as Category)}</span>
                      <span className="numeric text-xs font-semibold tabular-nums text-muted-foreground">{pct}%</span>
                    </li>
                  );
                })}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}
