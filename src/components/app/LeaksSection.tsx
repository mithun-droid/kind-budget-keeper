import { categoryEmoji, categoryLabel, type Category } from "./categories";

export interface Leak {
  category: Category;
  thisWeek: number;
  lastWeek: number;
}

const fmt = (n: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(n);

export function LeaksSection({ leaks }: { leaks: Leak[] }) {
  return (
    <section className="card-soft h-full p-5 sm:p-6">
      <header className="mb-5">
        <div className="eyebrow">Weekly habits</div>
        <h2 className="mt-1 text-lg font-semibold tracking-tight">Where your money goes</h2>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">Your three biggest categories, compared with last week.</p>
      </header>

      {leaks.length === 0 ? (
          <div className="py-10 text-center text-sm text-muted-foreground">
            No spending logged this week yet.
        </div>
      ) : (
        <ul className="space-y-4">
          {leaks.map((l, i) => {
            const delta = l.lastWeek > 0 ? ((l.thisWeek - l.lastWeek) / l.lastWeek) * 100 : l.thisWeek > 0 ? 100 : 0;
            const up = delta > 0;
            const flat = Math.abs(delta) < 1;
            const color = flat ? "var(--muted-foreground)" : up ? "var(--danger)" : "var(--calm)";
            return (
            <li key={l.category} className="grid grid-cols-[auto_auto_minmax(0,1fr)_auto] items-center gap-3 rounded-2xl bg-muted/40 p-3">
                <div className="numeric grid size-6 place-items-center rounded-full bg-surface-elevated text-[10px] font-semibold text-muted-foreground">{i + 1}</div>
                <div className="grid size-10 place-items-center rounded-xl bg-surface-elevated text-lg">{categoryEmoji(l.category)}</div>
                <div className="flex-1 min-w-0">
                  <div className="font-semibold text-sm truncate">{categoryLabel(l.category)}</div>
                  <div className="text-[11px] text-muted-foreground">vs. last week</div>
                </div>
                <div className="text-right">
                  <div className="numeric font-semibold text-sm">{fmt(l.thisWeek)}</div>
                  <div className="numeric text-xs font-medium" style={{ color }}>
                    {flat ? "—" : `${up ? "▲" : "▼"} ${Math.abs(delta).toFixed(0)}%`}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
