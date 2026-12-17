import { useMemo } from "react";
import { computeBurndown, computeCategoryWarnings, type PredTx } from "@/lib/predictions";
import { categoryEmoji, categoryLabel } from "./categories";

const fmt = (n: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(Math.round(n));

export function BudgetPrediction({ transactions, budget }: { transactions: PredTx[]; budget: number }) {
  const forecast = useMemo(() => computeBurndown(transactions, budget), [transactions, budget]);
  const warnings = useMemo(() => computeCategoryWarnings(transactions), [transactions]);

  const pct = Math.min(100, Math.max(0, (forecast.projected / budget) * 100));
  const barColor = forecast.onTrack ? "var(--calm, oklch(0.72 0.14 155))" : "var(--danger, oklch(0.62 0.2 25))";

  return (
    <section className="page-width px-6 mt-6">
      <div className={`grid gap-4 ${warnings.length > 0 ? "lg:grid-cols-[minmax(0,1.25fr)_minmax(20rem,0.75fr)]" : ""}`}>
      <div className="card-soft p-5 sm:p-6">
        <header className="mb-3 flex items-start justify-between gap-3">
          <div>
            <div className="eyebrow">Projection</div>
            <h2 className="mt-1 text-lg font-semibold tracking-tight">Monthly forecast</h2>
          </div>
          <span className="shrink-0 rounded-full bg-muted px-2.5 py-1 text-[10px] font-medium text-muted-foreground">
            Day {forecast.daysElapsed} / {forecast.daysInMonth}
          </span>
        </header>

        <p className={`text-sm leading-relaxed ${forecast.onTrack ? "text-foreground" : "text-danger"}`}>
          {forecast.message}
        </p>

        <div className="mt-4 h-2 rounded-full bg-muted overflow-hidden">
          <div
            className="h-full rounded-full transition-all duration-500"
            style={{ width: `${pct}%`, background: barColor }}
          />
        </div>

        <div className="mt-4 grid grid-cols-3 gap-2 rounded-2xl bg-muted/40 p-3 text-center sm:gap-3 sm:p-4">
          <div className="min-w-0">
            <div className="text-[10px] uppercase tracking-wider text-muted-foreground">Daily pace</div>
            <div className="numeric mt-1 truncate text-sm font-semibold">{fmt(forecast.dailyRate)}</div>
          </div>
          <div className="min-w-0 border-x border-border px-1">
            <div className="text-[10px] uppercase tracking-wider text-muted-foreground">Projected</div>
            <div className="numeric mt-1 truncate text-sm font-semibold">{fmt(forecast.projected)}</div>
          </div>
          <div className="min-w-0">
            <div className="text-[10px] uppercase tracking-wider text-muted-foreground">
              {forecast.onTrack ? "Saving" : "Over budget"}
            </div>
            <div
              className="numeric mt-1 truncate text-sm font-semibold"
              style={{ color: forecast.onTrack ? "var(--calm)" : "var(--danger)" }}
            >
              {fmt(Math.abs(forecast.overBudget))}
            </div>
          </div>
        </div>

        {forecast.exceedDate && !forecast.onTrack && (
          <div className="mt-4 rounded-xl border border-danger/20 bg-danger/10 p-3 text-xs text-danger">
            Budget runs out around{" "}
            <strong>
              {forecast.exceedDate.toLocaleDateString(undefined, { month: "short", day: "numeric" })}
            </strong>
            {" "}if spending continues at this pace.
          </div>
        )}
      </div>

      {warnings.length > 0 && (
        <div className="card-soft p-5 sm:p-6">
          <header className="mb-4">
            <div className="eyebrow">Spending signals</div>
            <h2 className="mt-1 text-lg font-semibold tracking-tight">Category watch</h2>
            <p className="mt-1 text-xs text-muted-foreground">Trending above your usual pace.</p>
          </header>
          <ul className="space-y-3">
            {warnings.map((w) => (
              <li key={w.category} className="flex items-start gap-3 rounded-2xl bg-muted/40 p-3">
                <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-surface-elevated text-lg">
                  {categoryEmoji(w.category)}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-semibold text-sm">{categoryLabel(w.category)}</span>
                    <span className="numeric text-xs font-semibold text-danger">
                      ▲ {w.deltaPct.toFixed(0)}%
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">
                    Projected {fmt(w.projected)} vs. usual {fmt(w.historicalAvg)}. Try capping at{" "}
                    <strong className="text-foreground">{fmt(w.suggestedLimit)}</strong> to stay on track.
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
      </div>
    </section>
  );
}
