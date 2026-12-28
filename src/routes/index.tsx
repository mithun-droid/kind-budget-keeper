import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { BarChart3, CalendarDays, ChevronRight, House, Plus, ReceiptText, Settings2, UsersRound, Wallet } from "lucide-react";
import { BudgetGauge } from "@/components/app/BudgetGauge";
import { AddTransactionSheet } from "@/components/app/AddTransactionSheet";
import { LeaksSection, type Leak } from "@/components/app/LeaksSection";
import { SpendingPie } from "@/components/app/SpendingPie";
import { BudgetPrediction } from "@/components/app/BudgetPrediction";
import { CreateFamilyModal } from "@/components/family/CreateFamilyModal";
import { InviteButton } from "@/components/family/InviteButton";
import { categoryEmoji, categoryLabel, type Category } from "@/components/app/categories";
import { supabase } from "@/integrations/supabase/client";
import { fmtINR, isValidBudget, MAX_BUDGET, ringStatus } from "@/lib/family";
import { isGuest, setGuest, useSession } from "@/hooks/use-session";
import { RecurringManager } from "@/components/app/RecurringManager";
import {
  describeRule, fetchRecurring, nextOccurrence, daysUntil, runDueRecurring,
  type RecurringDraft, type RecurringRule,
} from "@/lib/recurring";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "SpendWise — Family budget tracker" },
      { name: "description", content: "Track personal spending and share family budgets with equal permissions for everyone." },
      { property: "og:title", content: "SpendWise — Family budget tracker" },
      { property: "og:description", content: "Track personal spending and share family budgets with equal permissions for everyone." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Dashboard,
  ssr: false,
});

interface Tx {
  id: string;
  amount: number;
  category: Category;
  note: string | null;
  spent_at: string;
  recurring_id?: string | null;
}

const fmt = (n: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(n);

function startOfMonth() {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), 1).getTime();
}
function weekStart(offsetWeeks = 0) {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  const day = d.getDay() || 7;
  d.setDate(d.getDate() - day + 1 - offsetWeeks * 7);
  return d;
}

let sessionPromise: Promise<string | null> | null = null;

async function ensureSession(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  if (data.session?.user) return data.session.user.id;
  // De-duplicate concurrent sign-ins: two parallel calls would mint two different
  // anonymous users and the stale one fails row-level security on insert.
  if (!sessionPromise) {
    sessionPromise = (async () => {
      const { data: signIn, error } = await supabase.auth.signInAnonymously();
      if (error) {
        console.error("[auth] anonymous sign-in failed", error);
        return null;
      }
      return signIn.user?.id ?? null;
    })().finally(() => {
      setTimeout(() => { sessionPromise = null; }, 0);
    });
  }
  return sessionPromise;
}


interface FamilySummary {
  id: string; name: string; monthly_budget: number; spent: number; member_count: number;
}

function Dashboard() {
  const navigate = useNavigate();
  const session = useSession();
  const signOut = async () => {
    setGuest(false);
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  };
  const [open, setOpen] = useState(false);
  const [editingBudget, setEditingBudget] = useState(false);
  const [budgetSaving, setBudgetSaving] = useState(false);
  const [budgetSaveErr, setBudgetSaveErr] = useState<string | null>(null);
  const [budgetInput, setBudgetInput] = useState("");
  const [budget, setBudget] = useState<number>(2000);
  const [allTx, setAllTx] = useState<Tx[]>([]);
  const [userId, setUserId] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [families, setFamilies] = useState<FamilySummary[]>([]);
  const [createFamOpen, setCreateFamOpen] = useState(false);
  const [justCreated, setJustCreated] = useState<FamilySummary | null>(null);
  const [rules, setRules] = useState<RecurringRule[]>([]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [recurringOpen, setRecurringOpen] = useState(false);

  const loadFamilies = async (uid: string) => {
    const monthStart = new Date();
    monthStart.setDate(1); monthStart.setHours(0, 0, 0, 0);
    const { data: mine } = await supabase
      .from("family_members")
      .select("family_id, families!inner(id, name, monthly_budget)")
      .eq("linked_user_id", uid);
    const rows = (mine ?? []) as any[];
    const ids = Array.from(new Set(rows.map((r) => r.family_id)));
    if (ids.length === 0) { setFamilies([]); return; }
    const [{ data: memberCounts }, { data: txSum }] = await Promise.all([
      supabase.from("family_members").select("family_id").in("family_id", ids),
      supabase.from("transactions").select("family_id, amount").in("family_id", ids).gte("spent_at", monthStart.toISOString()),
    ]);
    const countMap = new Map<string, number>();
    for (const m of (memberCounts as any[]) ?? []) countMap.set(m.family_id, (countMap.get(m.family_id) ?? 0) + 1);
    const spentMap = new Map<string, number>();
    for (const t of (txSum as any[]) ?? []) spentMap.set(t.family_id, (spentMap.get(t.family_id) ?? 0) + Number(t.amount));
    const seen = new Set<string>();
    const list: FamilySummary[] = [];
    for (const r of rows) {
      if (seen.has(r.family_id)) continue;
      seen.add(r.family_id);
      list.push({
        id: r.family_id, name: r.families.name, monthly_budget: Number(r.families.monthly_budget),
        spent: spentMap.get(r.family_id) ?? 0, member_count: countMap.get(r.family_id) ?? 0,
      });
    }
    setFamilies(list);
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data: existing } = await supabase.auth.getSession();
      const signedIn = existing.session?.user && !existing.session.user.is_anonymous;
      if (!signedIn && !isGuest()) {
        navigate({ to: "/auth", replace: true });
        return;
      }
      const uid = await ensureSession();
      if (!uid || cancelled) return;
      setUserId(uid);
      await supabase.from("profiles").upsert({ id: uid }, { onConflict: "id" });
      const [{ data: profile }, { data: txs }] = await Promise.all([
        supabase.from("profiles").select("monthly_budget").eq("id", uid).maybeSingle(),
        supabase
          .from("transactions")
          .select("id, amount, category, note, spent_at, recurring_id")
          .eq("user_id", uid)
          .is("family_id", null)
          .order("spent_at", { ascending: false }),
      ]);
      if (cancelled) return;
      if (profile?.monthly_budget != null) setBudget(Number(profile.monthly_budget));
      if (txs) {
        setAllTx(
          txs.map((t) => ({
            id: t.id,
            amount: Number(t.amount),
            category: t.category as Category,
            note: t.note,
            spent_at: t.spent_at,
            recurring_id: (t as any).recurring_id ?? null,
          })),
        );
      }
      // Auto-log any recurring items due this cycle.
      const loadedRules = await fetchRecurring(uid);
      const autoLogged = await runDueRecurring(uid, loadedRules);
      if (cancelled) return;
      setRules([...loadedRules]);
      if (autoLogged.length > 0) {
        setAllTx((prev) => [...autoLogged, ...prev].sort(
          (a, b) => new Date(b.spent_at).getTime() - new Date(a.spent_at).getTime(),
        ));
      }
      await loadFamilies(uid);
    })();
    return () => { cancelled = true; };
  }, []);

  const showToast = (m: string) => {
    setToastMsg(m);
    setTimeout(() => setToastMsg(null), 1800);
  };

  const addTransaction = async (amount: number, category: Category, note: string, recurring?: RecurringDraft | null): Promise<boolean> => {
    // Always read the live session id — a cached id can belong to a superseded
    // session and would be rejected by row-level security.
    const uid = await ensureSession();
    if (!uid) { showToast("Couldn't connect — check your internet"); return false; }
    if (uid !== userId) {
      setUserId(uid);
      await supabase.from("profiles").upsert({ id: uid }, { onConflict: "id" });
    }

    const spent_at = new Date().toISOString();
    const { data, error } = await supabase
      .from("transactions")
      .insert({ user_id: uid, amount, category, note: note || null, spent_at })
      .select("id, amount, category, note, spent_at")
      .single();
    if (error || !data) {
      console.error("[tx] insert failed", error);
      showToast("Couldn't save — check your connection");
      return false;
    }

    setAllTx((prev) => [{
      id: data.id,
      amount: Number(data.amount),
      category: data.category as Category,
      note: data.note,
      spent_at: data.spent_at,
      recurring_id: null,
    }, ...prev]);

    if (recurring) {
      const { data: rule, error: ruleErr } = await supabase
        .from("recurring_expenses")
        .insert({
          user_id: uid,
          amount,
          category,
          note: note || null,
          frequency: recurring.frequency,
          day_of_month: recurring.frequency === "monthly" ? recurring.dayOfMonth : null,
          day_of_week: recurring.frequency === "weekly" ? recurring.dayOfWeek : null,
          start_date: new Date().toISOString().slice(0, 10),
          last_run_at: new Date().toISOString(),
        })
        .select("id, amount, category, note, frequency, day_of_month, day_of_week, start_date, is_active, last_run_at")
        .single();
      if (ruleErr || !rule) {
        console.error("[recurring] create failed", ruleErr);
        showToast("Logged, but couldn't set repeat");
        return true;
      }
      setRules((prev) => [{ ...(rule as any), amount: Number(rule.amount) } as RecurringRule, ...prev]);
      showToast("Logged · repeats 🔁");
      return true;
    }
    showToast("Logged");
    return true;
  };

  const deleteTransaction = async (id: string) => {
    const prev = allTx;
    setAllTx((p) => p.filter((t) => t.id !== id));
    const { error } = await supabase.from("transactions").delete().eq("id", id);
    if (error) {
      console.error("[tx] delete failed", error);
      setAllTx(prev);
      showToast("Couldn't delete");
      return;
    }
    showToast("Deleted");
  };

  const saveBudget = async (v: number): Promise<boolean> => {
    if (!userId) return false;
    try {
      const { error } = await supabase
        .from("profiles")
        .upsert({ id: userId, monthly_budget: v }, { onConflict: "id" });
      if (error) {
        console.error("[budget] save failed", error);
        return false;
      }
      setBudget(v);
      showToast("Budget updated");
      return true;
    } catch (error) {
      console.error("[budget] save failed", error);
      return false;
    }
  };

  const monthStart = startOfMonth();

  const transactions = useMemo(

    () => allTx.filter((t) => new Date(t.spent_at).getTime() >= monthStart),
    [allTx, monthStart],
  );

  const spent = useMemo(() => transactions.reduce((s, t) => s + t.amount, 0), [transactions]);

  const leaks = useMemo<Leak[]>(() => {
    const thisStart = weekStart(0).getTime();
    const lastStart = weekStart(1).getTime();
    const map = new Map<Category, { thisWeek: number; lastWeek: number }>();
    for (const t of allTx) {
      const ts = new Date(t.spent_at).getTime();
      if (ts < lastStart) continue;
      const cur = map.get(t.category) ?? { thisWeek: 0, lastWeek: 0 };
      if (ts >= thisStart) cur.thisWeek += t.amount;
      else cur.lastWeek += t.amount;
      map.set(t.category, cur);
    }
    return Array.from(map.entries())
      .map(([category, v]) => ({ category, ...v }))
      .filter((l) => l.thisWeek > 0)
      .sort((a, b) => b.thisWeek - a.thisWeek)
      .slice(0, 3);
  }, [allTx]);

  const upcoming = useMemo(() => {
    const active = rules.filter((r) => r.is_active);
    if (active.length === 0) return null;
    const next = active
      .map((r) => ({ rule: r, date: nextOccurrence(r) }))
      .sort((a, b) => a.date.getTime() - b.date.getTime())[0]!;
    const d = daysUntil(next.date);
    return {
      label: next.rule.note || categoryLabel(next.rule.category),
      amount: next.rule.amount,
      when: d <= 0 ? "due today" : d === 1 ? "due tomorrow" : `due in ${d} days`,
    };
  }, [rules]);

  return (
    <main className="min-h-screen bg-background pb-32">
      {/* Top nav */}
      <div className="page-width px-6 pt-5 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="size-9 rounded-xl grid place-items-center text-sm font-bold shadow-sm" style={{ background: "var(--color-forest-deep)", color: "var(--color-primary-foreground)" }}>S</div>
          <div className="font-semibold tracking-tight">SpendWise</div>
        </div>
        <div className="flex items-center gap-2">
          {session.email ? (
            <>
              <span className="hidden sm:inline max-w-[9rem] truncate text-xs text-muted-foreground">{session.email}</span>
              <button
                type="button"
                onClick={signOut}
                className="px-3 py-1.5 rounded-full border text-xs font-medium text-muted-foreground hover:text-foreground hover:border-foreground/30 transition-colors"
              >
                Log Out
              </button>
            </>
          ) : (
            <>
              <span className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-full font-medium" style={{ background: "var(--color-muted)", color: "var(--color-muted-foreground)" }}>
                <span className="size-1.5 rounded-full" style={{ background: "var(--color-calm)" }} /> Guest
              </span>
              <button
                type="button"
                onClick={signOut}
                className="button-primary px-3 py-1.5 rounded-full text-xs"
              >
                Sign in
              </button>
            </>
          )}
        </div>

      </div>

      <header className="page-width px-6 pt-7 pb-1 flex items-end justify-between gap-3">
        <div className="min-w-0">
          <div className="eyebrow flex items-center gap-2">
            <CalendarDays size={14} strokeWidth={1.8} />
            {new Date().toLocaleDateString(undefined, { month: "long", year: "numeric" })}
          </div>
          <h1 className="mt-1 text-xl sm:text-2xl font-semibold tracking-tight">
            {families.length === 0 ? "Your personal budget" : "Your month"}
          </h1>
        </div>
        <Link
          to="/report"
          className="shrink-0 inline-flex items-center gap-2 rounded-full border bg-surface-elevated px-3 py-2 text-xs font-semibold text-foreground transition-colors hover:border-foreground/30"
        >
          <BarChart3 size={15} strokeWidth={1.8} /> Report
        </Link>
      </header>

      <section className="page-width px-6 pt-5">
        <div className="card-soft dashboard-overview p-4 sm:p-6">
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1.15fr)_minmax(14rem,0.85fr)] lg:items-center">
            <div className="flex justify-center">
              <BudgetGauge spent={spent} budget={budget} />
            </div>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-1">
              <div className="rounded-2xl border border-border/70 bg-surface-elevated/80 px-4 py-3.5">
                <div className="eyebrow flex items-center gap-1.5"><ReceiptText size={13} strokeWidth={1.8} /> Spent</div>
                <div className="numeric mt-1.5 text-lg font-semibold">{fmt(spent)}</div>
              </div>
              <button
                onClick={() => { setBudgetInput(String(budget)); setEditingBudget(true); }}
                className="interactive-surface rounded-2xl border border-border/70 bg-surface-elevated/80 px-4 py-3.5 text-left"
              >
                <div className="eyebrow flex items-center gap-1.5"><Wallet size={13} strokeWidth={1.8} /> Monthly budget</div>
                <div className="numeric mt-1.5 text-lg font-semibold">{fmt(budget)}</div>
              </button>
            </div>
          </div>
          <button
            onClick={() => setOpen(true)}
            className="button-primary mt-4 w-full py-3.5 text-sm"
          >
            <Plus size={18} strokeWidth={2.2} /> Add expense
          </button>
        </div>
      </section>

      <BudgetPrediction transactions={allTx} budget={budget} />

      {upcoming && (
        <div className="page-width px-6 mt-3">
          <div className="inline-flex items-center gap-2 rounded-full border border-border/70 bg-surface-elevated px-3 py-2 text-xs text-muted-foreground">
            <span aria-hidden="true">↻</span><b className="text-foreground font-medium">{upcoming.label}</b> · {fmt(upcoming.amount)} · {upcoming.when}
          </div>
        </div>
      )}

      <div className="page-width px-6 mt-6">
        <LeaksSection leaks={leaks} />
      </div>

      <SpendingPie transactions={transactions} />


      <section id="recent-anchor" className="page-width px-6 mt-6 scroll-mt-6">
        <div className="card-soft p-6">
          <header className="flex items-baseline justify-between mb-4">
            <h2 className="text-lg font-semibold tracking-tight">Recent expenses</h2>
            <span className="text-xs text-muted-foreground">{transactions.length} this month</span>
          </header>
          {transactions.length === 0 ? (
            <div className="py-8 text-center">
              <div className="mx-auto grid size-11 place-items-center rounded-2xl bg-muted text-muted-foreground"><ReceiptText size={19} strokeWidth={1.7} /></div>
              <p className="mt-3 text-sm text-muted-foreground">No expenses logged yet. Add your first expense to get started.</p>
            </div>
          ) : (
            <ul className="divide-y divide-border">
              {transactions.slice(0, 8).map((t) => (
                <li key={t.id} className="py-3 flex items-center gap-3 group">
                  <div className="size-10 rounded-xl bg-muted grid place-items-center text-lg">{categoryEmoji(t.category)}</div>
                  <div className="flex-1 min-w-0">
                    <div className="font-medium text-sm truncate flex items-center gap-1.5">
                      {t.recurring_id && <span title="Auto-logged recurring expense">🔁</span>}
                      <span className="truncate">{t.note || categoryLabel(t.category)}</span>
                    </div>
                    <div className="text-[11px] text-muted-foreground">
                      {categoryLabel(t.category)} · {new Date(t.spent_at).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                    </div>
                  </div>
                  <div className="numeric font-semibold">{fmt(t.amount)}</div>
                  <button
                    onClick={() => deleteTransaction(t.id)}
                    aria-label="Delete expense"
                    className="ml-1 size-8 grid place-items-center rounded-full text-muted-foreground hover:text-danger hover:bg-muted transition-colors active:scale-90"
                  >
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>
                  </button>
                </li>

              ))}
            </ul>
          )}
        </div>
      </section>

      {/* Families section — grid when in families, prominent CTA when none */}
      <section className="page-width px-6 mt-6">
        <div className="flex items-baseline justify-between mb-3">
          <h2 className="text-lg font-semibold tracking-tight">
            {families.length === 0 ? "Family budgets" : "Your families"}
          </h2>
          {families.length > 0 && (
            <button onClick={() => setCreateFamOpen(true)} className="inline-flex items-center gap-1 text-xs font-semibold text-forest-deep"><Plus size={14} /> New family</button>
          )}
        </div>

        {families.length === 0 ? (
          <button
            onClick={() => setCreateFamOpen(true)}
            className="interactive-surface w-full rounded-3xl p-6 text-left shadow-soft"
            style={{ background: "linear-gradient(135deg, var(--color-forest), var(--color-forest-deep))", color: "var(--color-primary-foreground)" }}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="eyebrow opacity-80">Share with your household</div>
                <div className="mt-1 text-xl font-semibold">Create a family budget</div>
                <div className="mt-1 max-w-md text-sm opacity-90">One shared budget, equal access for everyone, and invitations in a tap.</div>
              </div>
              <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-background/15"><UsersRound size={20} /></span>
            </div>
            <div className="mt-5 inline-flex items-center gap-2 text-sm font-semibold">Create family <ChevronRight size={16} /></div>
          </button>
        ) : (
          <div className="grid gap-3 lg:grid-cols-2">
            {families.map((f) => {
              const status = ringStatus(f.spent, f.monthly_budget);
              const pct = Math.min(f.spent / Math.max(f.monthly_budget, 1), 1);
              return (
                <div key={f.id} className="card-soft p-4">
                  <div className="flex items-center gap-3">
                    <RingMini pct={pct} tone={status.tone} />
                    <div className="flex-1 min-w-0">
                      <div className="font-semibold truncate">{f.name}</div>
                      <div className="text-[11px] text-muted-foreground numeric">
                        {fmtINR(f.spent)} / {fmtINR(f.monthly_budget)} · {f.member_count} member{f.member_count === 1 ? "" : "s"}
                      </div>
                    </div>
                    <span
                      className="text-[10px] px-2 py-0.5 rounded-full font-medium"
                      style={{ background: `color-mix(in oklab, var(--color-${status.tone}) 14%, transparent)`, color: `var(--color-${status.tone})` }}
                    >{status.label}</span>
                  </div>
                  <div className="mt-3 flex gap-2">
                    <button onClick={() => navigate({ to: "/family/$id", params: { id: f.id } })} className="interactive-surface flex-1 py-2 rounded-xl border text-xs font-medium">View</button>
                    <button onClick={() => navigate({ to: "/family/$id", params: { id: f.id } })} className="interactive-surface flex-1 py-2 rounded-xl border text-xs font-medium">Edit</button>
                    <InviteButton
                      familyId={f.id} familyName={f.name} budget={f.monthly_budget} onToast={showToast}
                      label="Invite"
                      className="flex-1 py-2 rounded-xl text-xs font-medium text-white flex items-center justify-center gap-1"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {justCreated && (
        <section className="px-6 mt-4">
          <div className="card-soft p-4 flex items-center gap-3" style={{ borderColor: "var(--color-forest)" }}>
            <div className="grid size-10 place-items-center rounded-xl bg-accent text-forest-deep"><UsersRound size={18} /></div>
            <div className="flex-1">
              <div className="font-semibold text-sm">Family created</div>
              <div className="text-xs text-muted-foreground">Invite people so they can join right away.</div>
            </div>
            <InviteButton familyId={justCreated.id} familyName={justCreated.name} budget={justCreated.monthly_budget} onToast={showToast} label="Invite" />
          </div>
        </section>
      )}

      {/* Bottom tab bar */}
      <nav className="fixed bottom-0 left-0 right-0 z-30 bg-surface-elevated/95 backdrop-blur border-t border-border">
        <div className="mx-auto grid max-w-md grid-cols-4 py-2 text-[10px] font-medium">
          <TabItem icon={<House size={19} strokeWidth={1.8} />} label="Home" active />
          <TabItem icon={<Plus size={20} strokeWidth={2} />} label="Add" onClick={() => setOpen(true)} />
          <TabItem icon={<ReceiptText size={19} strokeWidth={1.8} />} label="History" onClick={() => document.getElementById("recent-anchor")?.scrollIntoView({ behavior: "smooth" })} />
          <TabItem icon={<Settings2 size={19} strokeWidth={1.8} />} label="Settings" onClick={() => setSettingsOpen(true)} />
        </div>
      </nav>

      <CreateFamilyModal
        open={createFamOpen}
        onClose={() => setCreateFamOpen(false)}
        userId={userId}
        creatorName="You"
        onCreated={async (fid) => {
          setCreateFamOpen(false);
          showToast("Family created successfully");
          if (userId) await loadFamilies(userId);
          const created = (await supabase.from("families").select("*").eq("id", fid).maybeSingle()).data as any;
          if (created) setJustCreated({ id: created.id, name: created.name, monthly_budget: Number(created.monthly_budget), spent: 0, member_count: 1 });
          setTimeout(() => navigate({ to: "/family/$id", params: { id: fid } }), 2000);
        }}
      />

      <AddTransactionSheet
        open={open}
        onClose={() => setOpen(false)}
        onSubmit={addTransaction}
        history={allTx}
      />

      {editingBudget && (
        <div className="fixed inset-0 z-50 grid place-items-center px-6">
          <div className="absolute inset-0 bg-foreground/40 backdrop-blur-sm" onClick={() => setEditingBudget(false)} />
          <div className="relative w-full max-w-sm card-soft p-6 animate-pop">
            <h3 className="text-lg font-semibold tracking-tight">Monthly budget</h3>
            <p className="text-xs text-muted-foreground mt-1">A calm ceiling for the whole month.</p>
            <div className="mt-5 flex items-baseline gap-2">
              <span className="text-2xl text-muted-foreground">₹</span>
              <input
                autoFocus
                type="number"
                inputMode="decimal"
                min={0}
                max={MAX_BUDGET}
                value={budgetInput}
                onChange={(e) => setBudgetInput(e.target.value)}
                className="numeric flex-1 bg-transparent text-4xl font-semibold focus:outline-none"
              />
            </div>
            <div className="mt-1 text-[11px] text-muted-foreground">₹0 to ₹10,00,000</div>
            {budgetSaveErr && (
              <div role="alert" className="mt-3 text-sm text-danger">{budgetSaveErr}</div>
            )}
            <div className="mt-6 flex gap-2">
              <button onClick={() => setEditingBudget(false)} className="flex-1 py-3 rounded-xl border font-medium text-sm">Cancel</button>
              <button
                disabled={budgetSaving}
                onClick={async () => {
                  const v = parseFloat(budgetInput);
                  if (budgetSaving) return;
                  if (!isValidBudget(v)) {
                    setBudgetSaveErr("Enter an amount from ₹0 to ₹10,00,000.");
                    return;
                  }
                  setBudgetSaving(true);
                  setBudgetSaveErr(null);
                  try {
                    const saved = await saveBudget(v);
                    if (saved) setEditingBudget(false);
                    else setBudgetSaveErr("Couldn't save your budget. Check your connection and try again.");
                  } finally {
                    setBudgetSaving(false);
                  }
                }}
                className="flex-1 py-3 rounded-xl bg-foreground text-background font-medium text-sm disabled:opacity-60"
              >
                {budgetSaving ? "Saving…" : "Save"}
              </button>
            </div>
          </div>
        </div>
      )}

      {settingsOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
          <div className="absolute inset-0 bg-foreground/40 backdrop-blur-sm" onClick={() => setSettingsOpen(false)} />
          <div className="relative w-full sm:max-w-md bg-background rounded-t-[28px] sm:rounded-[28px] shadow-2xl animate-pop p-6">
            <div className="flex items-start justify-between">
              <h3 className="text-lg font-semibold tracking-tight">Settings</h3>
              <button onClick={() => setSettingsOpen(false)} className="text-sm text-muted-foreground px-2 py-1">Done</button>
            </div>
            <div className="mt-4 space-y-2">
              <button
                onClick={() => { setSettingsOpen(false); setBudgetInput(String(budget)); setEditingBudget(true); }}
                className="w-full card-soft p-4 text-left flex items-center gap-3 transition-transform active:scale-[0.98]"
              >
                <span className="grid size-10 place-items-center rounded-xl bg-muted text-forest-deep"><Wallet size={18} /></span>
                <span className="flex-1">
                  <span className="block font-medium text-sm">Monthly budget</span>
                  <span className="block text-[11px] text-muted-foreground numeric">{fmt(budget)}</span>
                </span>
                <ChevronRight className="text-muted-foreground" size={17} />
              </button>
              <button
                onClick={() => { setSettingsOpen(false); setRecurringOpen(true); }}
                className="w-full card-soft p-4 text-left flex items-center gap-3 transition-transform active:scale-[0.98]"
              >
                <span className="grid size-10 place-items-center rounded-xl bg-muted text-forest-deep"><ReceiptText size={18} /></span>
                <span className="flex-1">
                  <span className="block font-medium text-sm">Recurring expenses</span>
                  <span className="block text-[11px] text-muted-foreground">
                    {rules.length === 0 ? "None yet" : `${rules.length} template${rules.length === 1 ? "" : "s"} · ${rules.filter((r) => r.is_active).length} active`}
                  </span>
                </span>
                <ChevronRight className="text-muted-foreground" size={17} />
              </button>
            </div>
          </div>
        </div>
      )}

      <RecurringManager
        open={recurringOpen}
        onClose={() => setRecurringOpen(false)}
        rules={rules}
        onToggle={async (r) => {
          const next = !r.is_active;
          setRules((prev) => prev.map((x) => (x.id === r.id ? { ...x, is_active: next } : x)));
          const { error } = await supabase.from("recurring_expenses").update({ is_active: next }).eq("id", r.id);
          if (error) {
            setRules((prev) => prev.map((x) => (x.id === r.id ? { ...x, is_active: r.is_active } : x)));
            showToast("Couldn't update");
            return;
          }
          showToast(next ? "Resumed" : "Paused");
        }}
        onDelete={async (r) => {
          const prevRules = rules;
          setRules((prev) => prev.filter((x) => x.id !== r.id));
          const { error } = await supabase.from("recurring_expenses").delete().eq("id", r.id);
          if (error) { setRules(prevRules); showToast("Couldn't delete"); return; }
          showToast("Recurring removed");
        }}
        onEditAmount={async (r, amount) => {
          const prevRules = rules;
          setRules((prev) => prev.map((x) => (x.id === r.id ? { ...x, amount } : x)));
          const { error } = await supabase.from("recurring_expenses").update({ amount }).eq("id", r.id);
          if (error) { setRules(prevRules); showToast("Couldn't update"); return false; }
          showToast("Updated");
          return true;
        }}
      />

      {toastMsg && (
        <div className="fixed top-6 left-1/2 -translate-x-1/2 z-[60] px-4 py-2 rounded-full bg-foreground text-background text-sm shadow-lg">
          {toastMsg}
        </div>
      )}
    </main>
  );
}

function RingMini({ pct, tone }: { pct: number; tone: "calm" | "warn" | "danger" }) {
  const size = 44, stroke = 5, r = (size - stroke) / 2, c = 2 * Math.PI * r;
  return (
    <svg width={size} height={size} className="-rotate-90 shrink-0">
      <circle cx={size / 2} cy={size / 2} r={r} stroke="var(--muted)" strokeWidth={stroke} fill="none" />
      <circle cx={size / 2} cy={size / 2} r={r} stroke={`var(--color-${tone})`} strokeWidth={stroke} fill="none"
        strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - pct)} />
    </svg>
  );
}

function TabItem({ icon, label, active, onClick }: { icon: ReactNode; label: string; active?: boolean; onClick?: () => void }) {
  return (
    <button onClick={onClick} aria-current={active ? "page" : undefined} className={`group flex flex-col items-center gap-0.5 py-1 ${active ? "text-forest-deep" : "text-muted-foreground"}`}>
      <span className={`grid size-8 place-items-center rounded-xl transition-colors ${active ? "bg-accent" : "group-hover:bg-muted"}`}>{icon}</span>
      <span>{label}</span>
    </button>
  );
}
