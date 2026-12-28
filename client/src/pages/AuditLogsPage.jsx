import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, ChevronUp, RefreshCw, ScrollText, Search, X } from 'lucide-react';
import { api, errorMessage } from '../lib/api.js';
import { actionLabel, cx, formatDateTime, timeAgo } from '../lib/format.js';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorBlock,
  Input,
  PageHeader,
  Pagination,
  Select,
} from '../components/ui.jsx';

const PAGE_SIZE = 25;

function actionTone(entry) {
  const { action, metadata } = entry;
  if (action === 'POLICY_SYNC') {
    if (metadata?.syncStatus === 'DEMO_SIMULATED') return 'violet';
    if (metadata?.syncStatus === 'SYNCED') return 'green';
    if (metadata?.syncStatus === 'FAILED') return 'red';
    if (metadata?.syncStatus === 'NOT_CONFIGURED') return 'slate';
    return 'indigo';
  }
  if (action.includes('DELETED') || action.includes('RETIRED')) return 'red';
  if (action === 'AUTH_LOGIN' || action === 'AUTH_LOGOUT') return 'slate';
  if (action.startsWith('RENTAL_')) return action === 'RENTAL_RETURNED' ? 'green' : 'blue';
  if (action.startsWith('PROVIDER_') || action === 'DEVICE_ENROLLMENT_DEMO') return 'violet';
  if (action.startsWith('POLICY_') || action.startsWith('GROUP_')) return 'indigo';
  if (action.startsWith('DEVICE_ENROLLMENT')) return 'amber';
  if (action.startsWith('DEVICE_')) return 'green';
  return 'slate';
}

function metadataSummary(entry) {
  const meta = entry.metadata;
  if (!meta || typeof meta !== 'object' || Object.keys(meta).length === 0) return null;
  if (entry.action === 'POLICY_SYNC') {
    return (
      <div className="flex flex-wrap items-center gap-1.5">
        {meta.syncStatus && <Badge tone={actionTone(entry)}>{String(meta.syncStatus).replace(/_/g, ' ').toLowerCase()}</Badge>}
        {meta.provider && <Badge tone="slate">{String(meta.provider).replace(/_/g, ' ').toLowerCase()}</Badge>}
        {meta.simulated && <Badge tone="violet">simulated</Badge>}
      </div>
    );
  }
  if (meta.simulated) return <Badge tone="violet">simulated</Badge>;
  return null;
}

function LogDetails({ entry }) {
  return (
    <div className="space-y-3">
      {entry.description && <p className="text-[13px] leading-relaxed text-slate-700">{entry.description}</p>}
      <div className="grid gap-1 text-xs text-slate-500 sm:grid-cols-2">
        <p>
          <span className="font-semibold text-slate-600">Full timestamp:</span> {formatDateTime(entry.createdAt)}
        </p>
        <p>
          <span className="font-semibold text-slate-600">Entity:</span> {entry.entityType}
          {entry.entityId ? ` · ${entry.entityId}` : ''}
        </p>
      </div>
      {entry.metadata && Object.keys(entry.metadata).length > 0 && (
        <div>
          <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">Metadata</p>
          <pre className="prms-scrollbar max-h-64 overflow-auto rounded-lg bg-slate-900 p-3 font-mono text-[11.5px] leading-relaxed text-slate-200">
            {JSON.stringify(entry.metadata, null, 2)}
          </pre>
        </div>
      )}
    </div>
  );
}

export default function AuditLogsPage() {
  const [data, setData] = useState({ items: [], total: 0, page: 1, totalPages: 1, actions: [] });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);
  const [page, setPage] = useState(1);
  const [action, setAction] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState(() => new Set());

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const load = useCallback(
    async ({ silent = false } = {}) => {
      if (silent) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const params = { page, limit: PAGE_SIZE };
        if (action) params.action = action;
        if (search) params.search = search;
        const response = await api.get('/audit-logs', { params });
        setData(response.data);
      } catch (err) {
        setError(errorMessage(err, 'Could not load activity logs.'));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [page, action, search],
  );

  useEffect(() => {
    load();
  }, [load]);

  const toggleExpanded = (id) => {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const hasFilters = Boolean(action || search);
  const clearFilters = () => {
    setAction('');
    setSearchInput('');
    setSearch('');
    setPage(1);
  };

  return (
    <div>
      <PageHeader
        title="Activity Logs"
        description="An append-only audit trail of sign-ins, inventory changes, policy assignments, synchronization results, rentals, and settings updates."
        actions={
          <Button variant="secondary" icon={RefreshCw} loading={refreshing} onClick={() => load({ silent: true })}>
            Refresh
          </Button>
        }
      />

      <div className="space-y-5">
        <Card className="p-3.5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
              <Input
                type="search"
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
                placeholder="Search descriptions, actions, or administrators…"
                className="pl-9"
                aria-label="Search activity logs"
              />
            </div>
            <div className="flex items-center gap-2 sm:shrink-0">
              <Select
                value={action}
                onChange={(event) => {
                  setAction(event.target.value);
                  setPage(1);
                }}
                aria-label="Filter by action"
                className="sm:w-64"
              >
                <option value="">All actions</option>
                {data.actions.map((item) => (
                  <option key={item.action} value={item.action}>
                    {actionLabel(item.action)} ({item.count})
                  </option>
                ))}
              </Select>
              {hasFilters && (
                <Button variant="ghost" size="sm" icon={X} onClick={clearFilters}>
                  Clear
                </Button>
              )}
            </div>
          </div>
        </Card>

        {error && data.items.length === 0 ? (
          <ErrorBlock message={error} onRetry={() => load()} />
        ) : (
          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3 text-xs text-slate-500">
              <span>
                {loading && data.items.length === 0
                  ? 'Loading activity…'
                  : `${data.total} log entr${data.total === 1 ? 'y' : 'ies'}${hasFilters ? ' matching filters' : ''}`}
              </span>
              {refreshing && <span className="text-brand-600">Refreshing…</span>}
            </div>

            {loading && data.items.length === 0 ? (
              <div className="divide-y divide-slate-100">
                {[0, 1, 2, 3, 4, 5].map((row) => (
                  <div key={row} className="flex items-center gap-4 px-4 py-4">
                    <div className="h-3.5 w-28 animate-pulse rounded bg-slate-200/80" />
                    <div className="h-5 w-28 animate-pulse rounded-full bg-slate-100" />
                    <div className="hidden h-3.5 flex-1 animate-pulse rounded bg-slate-100 sm:block" />
                  </div>
                ))}
              </div>
            ) : data.items.length === 0 ? (
              <EmptyState
                icon={ScrollText}
                title={hasFilters ? 'No activity matches these filters' : 'No activity recorded yet'}
                message={
                  hasFilters
                    ? 'Try a different search term or action, or clear the filters.'
                    : 'Sign-ins and administrative actions will be recorded here automatically.'
                }
                action={
                  hasFilters ? (
                    <Button variant="secondary" icon={X} onClick={clearFilters}>
                      Clear filters
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              <div className={cx('overflow-x-auto', refreshing && 'opacity-60 transition')}>
                <table className="min-w-full divide-y divide-slate-200">
                  <thead className="bg-slate-50/80">
                    <tr>
                      <th scope="col" className="table-head">When</th>
                      <th scope="col" className="table-head">Administrator</th>
                      <th scope="col" className="table-head">Action</th>
                      <th scope="col" className="table-head">Description</th>
                      <th scope="col" className="table-head text-right">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {data.items.map((entry) => {
                      const isOpen = expanded.has(entry.id);
                      return (
                        <FragmentRow
                          key={entry.id}
                          entry={entry}
                          isOpen={isOpen}
                          onToggle={() => toggleExpanded(entry.id)}
                        />
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            <Pagination page={data.page} totalPages={data.totalPages} total={data.total} onChange={setPage} disabled={loading} />
          </Card>
        )}

        <p className="text-center text-[11px] text-slate-400">
          Audit log entries are never edited or deleted from the application. Passwords, session tokens, and provider
          credentials are never written to the log.
        </p>
      </div>
    </div>
  );
}

function FragmentRow({ entry, isOpen, onToggle }) {
  return (
    <>
      <tr className={cx('align-top transition hover:bg-slate-50/70', isOpen && 'bg-slate-50/70')}>
        <td className="table-cell">
          <p className="text-[13px] text-slate-700">{formatDateTime(entry.createdAt)}</p>
          <p className="text-[11px] text-slate-400">{timeAgo(entry.createdAt)}</p>
        </td>
        <td className="table-cell">
          <p className="text-[13px] font-medium text-slate-800">{entry.admin?.name || 'System'}</p>
          {entry.admin?.email && <p className="max-w-[180px] truncate text-[11px] text-slate-400">{entry.admin.email}</p>}
        </td>
        <td className="table-cell">
          <div className="flex flex-col items-start gap-1">
            <Badge tone={actionTone(entry)}>{actionLabel(entry.action)}</Badge>
            <span className="font-mono text-[10.5px] text-slate-400">{entry.action}</span>
          </div>
        </td>
        <td className="table-cell !whitespace-normal">
          <p className="max-w-xl text-[13px] leading-relaxed text-slate-600">{entry.description}</p>
          <div className="mt-1">{metadataSummary(entry)}</div>
        </td>
        <td className="table-cell text-right">
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={isOpen}
            aria-label={isOpen ? 'Hide log details' : 'Show log details'}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-semibold text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
          >
            {isOpen ? 'Hide' : 'View'}
            {isOpen ? <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" /> : <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />}
          </button>
        </td>
      </tr>
      {isOpen && (
        <tr className="bg-slate-50/70">
          <td colSpan={5} className="px-4 pb-4 pt-1">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <LogDetails entry={entry} />
              {(entry.entityType === 'device' || entry.entityType === 'policy') && entry.entityId && entry.entityType === 'device' && (
                <p className="mt-3 text-xs">
                  <Link
                    to={`/devices/${entry.entityId}`}
                    className="font-semibold text-brand-600 hover:text-brand-700"
                  >
                    Open device record →
                  </Link>
                </p>
              )}
            </div>
          </td>
        </tr>
      )}
    </>
  );
}
