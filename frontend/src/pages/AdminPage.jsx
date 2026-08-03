import React, { useEffect, useState } from 'react';
import { AlertTriangle, ChevronLeft, ChevronRight, Search, ShieldCheck, Users } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { formatINR } from '../utils/formatINR';

const PageControls = ({ page, totalPages, onPageChange }) => (
  <div className="flex items-center justify-between border-t border-border px-5 py-3 text-xs text-muted-foreground">
    <span>Page {page} of {totalPages}</span>
    <div className="flex gap-2">
      <button type="button" aria-label="Previous page" disabled={page <= 1} onClick={() => onPageChange(page - 1)} className="rounded-lg border border-border p-1.5 hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40"><ChevronLeft className="h-4 w-4" /></button>
      <button type="button" aria-label="Next page" disabled={page >= totalPages} onClick={() => onPageChange(page + 1)} className="rounded-lg border border-border p-1.5 hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40"><ChevronRight className="h-4 w-4" /></button>
    </div>
  </div>
);

const StatusPill = ({ value }) => <span className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-bold capitalize ${value === 'active' ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400' : 'bg-slate-500/10 text-slate-600 dark:text-slate-300'}`}>{value}</span>;
const SeverityPill = ({ value }) => <span className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-bold capitalize ${value === 'high' ? 'bg-red-500/10 text-red-600 dark:text-red-400' : value === 'medium' ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400' : 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'}`}>{value}</span>;

const AdminPage = () => {
  const { apiCall } = useAuth();
  const [accountState, setAccountState] = useState({ items: [], pagination: { page: 1, totalPages: 1, total: 0 }, loading: true });
  const [reportState, setReportState] = useState({ items: [], pagination: { page: 1, totalPages: 1, total: 0 }, loading: true });
  const [search, setSearch] = useState('');
  const [accountStatus, setAccountStatus] = useState('all');
  const [severity, setSeverity] = useState('all');
  const [error, setError] = useState('');

  const loadAccounts = async (page = 1) => {
    setAccountState((state) => ({ ...state, loading: true }));
    try {
      const res = await apiCall(`/admin/accounts?page=${page}&limit=8&search=${encodeURIComponent(search)}&status=${accountStatus}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Unable to load accounts.');
      setAccountState({ ...data, loading: false });
    } catch (loadError) { setError(loadError.message); setAccountState((state) => ({ ...state, loading: false })); }
  };
  const loadReports = async (page = 1) => {
    setReportState((state) => ({ ...state, loading: true }));
    try {
      const res = await apiCall(`/admin/reports?page=${page}&limit=6&search=${encodeURIComponent(search)}&severity=${severity}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Unable to load fraud reports.');
      setReportState({ ...data, loading: false });
    } catch (loadError) { setError(loadError.message); setReportState((state) => ({ ...state, loading: false })); }
  };
  useEffect(() => { const timer = setTimeout(() => { loadAccounts(); loadReports(); }, 250); return () => clearTimeout(timer); }, [search, accountStatus, severity]);

  return <div className="mx-auto max-w-[1500px] space-y-7 p-5 sm:p-8">
    <header className="flex flex-col gap-4 border-b border-border pb-6 md:flex-row md:items-end md:justify-between">
      <div><p className="mb-2 text-xs font-bold uppercase tracking-[0.18em] text-primary">Administrative monitoring</p><h1 className="text-3xl font-bold tracking-tight text-foreground">Admin Panel</h1><p className="mt-2 max-w-2xl text-sm text-muted-foreground">Read-only oversight of account portfolios and fraud signals.</p></div>
      <div className="inline-flex items-center gap-2 self-start rounded-xl border border-emerald-500/20 bg-emerald-500/5 px-3 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300"><ShieldCheck className="h-4 w-4" /> Monitoring mode</div>
    </header>
    <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 shadow-sm sm:flex-row">
      <div className="relative flex-1"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search holder, bank, or transaction" className="w-full rounded-xl border border-border bg-background py-2.5 pl-10 pr-3 text-sm text-foreground outline-none focus:ring-2 focus:ring-primary/20" /></div>
      <select value={accountStatus} onChange={(event) => setAccountStatus(event.target.value)} className="rounded-xl border border-border bg-background px-3 py-2.5 text-sm text-foreground"><option value="all">All account statuses</option><option value="active">Active</option><option value="inactive">Inactive</option></select>
      <select value={severity} onChange={(event) => setSeverity(event.target.value)} className="rounded-xl border border-border bg-background px-3 py-2.5 text-sm text-foreground"><option value="all">All severity levels</option><option value="high">High severity</option><option value="medium">Medium severity</option><option value="low">Low severity</option></select>
    </div>
    {error && <div className="rounded-xl border border-destructive/20 bg-destructive/10 px-4 py-3 text-sm text-destructive">{error}</div>}
    <section className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm"><div className="flex items-center justify-between border-b border-border px-5 py-4"><div className="flex items-center gap-3"><span className="rounded-lg bg-primary/10 p-2 text-primary"><Users className="h-4 w-4" /></span><div><h2 className="font-bold text-foreground">All Accounts</h2><p className="text-xs text-muted-foreground">{accountState.pagination.total} account records</p></div></div></div><div className="overflow-x-auto"><table className="w-full min-w-[720px] text-left text-sm"><thead className="bg-muted/40 text-[11px] uppercase tracking-wider text-muted-foreground"><tr><th className="px-5 py-3 font-semibold">Account holder</th><th className="px-5 py-3 font-semibold">Account number</th><th className="px-5 py-3 font-semibold">Bank name</th><th className="px-5 py-3 text-right font-semibold">Balance</th><th className="px-5 py-3 font-semibold">Status</th></tr></thead><tbody className="divide-y divide-border">{accountState.loading ? <tr><td colSpan="5" className="px-5 py-10 text-center text-muted-foreground">Loading accounts…</td></tr> : accountState.items.length ? accountState.items.map((account) => <tr key={account.id} className="hover:bg-muted/30"><td className="px-5 py-4 font-semibold text-foreground">{account.account_holder_name}</td><td className="px-5 py-4 font-mono text-muted-foreground">{account.account_number}</td><td className="px-5 py-4 text-muted-foreground">{account.bank_name}</td><td className="px-5 py-4 text-right font-semibold text-foreground">{formatINR(account.balance)}</td><td className="px-5 py-4"><StatusPill value={account.status} /></td></tr>) : <tr><td colSpan="5" className="px-5 py-10 text-center text-muted-foreground">No accounts match these filters.</td></tr>}</tbody></table></div><PageControls page={accountState.pagination.page} totalPages={accountState.pagination.totalPages} onPageChange={loadAccounts} /></section>
    <section className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm"><div className="flex items-center justify-between border-b border-border px-5 py-4"><div className="flex items-center gap-3"><span className="rounded-lg bg-red-500/10 p-2 text-red-500"><AlertTriangle className="h-4 w-4" /></span><div><h2 className="font-bold text-foreground">Fraud Reports</h2><p className="text-xs text-muted-foreground">Flagged transactions requiring awareness</p></div></div></div><div className="overflow-x-auto"><table className="w-full min-w-[800px] text-left text-sm"><thead className="bg-muted/40 text-[11px] uppercase tracking-wider text-muted-foreground"><tr><th className="px-5 py-3 font-semibold">Transaction</th><th className="px-5 py-3 font-semibold">Account holder</th><th className="px-5 py-3 font-semibold">Date</th><th className="px-5 py-3 text-right font-semibold">Amount</th><th className="px-5 py-3 font-semibold">Severity</th></tr></thead><tbody className="divide-y divide-border">{reportState.loading ? <tr><td colSpan="5" className="px-5 py-10 text-center text-muted-foreground">Loading reports…</td></tr> : reportState.items.length ? reportState.items.map((report) => <tr key={report.id} className="hover:bg-muted/30"><td className="max-w-xs px-5 py-4"><p className="truncate font-semibold text-foreground">{report.description}</p><p className="mt-0.5 truncate text-xs text-muted-foreground">{report.fraud_reason || report.bank_name}</p></td><td className="px-5 py-4 text-muted-foreground">{report.account_holder_name}</td><td className="px-5 py-4 text-muted-foreground">{new Date(report.date).toLocaleDateString('en-IN')}</td><td className="px-5 py-4 text-right font-semibold text-foreground">{formatINR(report.amount)}</td><td className="px-5 py-4"><SeverityPill value={report.severity} /></td></tr>) : <tr><td colSpan="5" className="px-5 py-10 text-center text-muted-foreground">No fraud reports match these filters.</td></tr>}</tbody></table></div><PageControls page={reportState.pagination.page} totalPages={reportState.pagination.totalPages} onPageChange={loadReports} /></section>
  </div>;
};

export default AdminPage;
