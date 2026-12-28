import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ChevronRight, Filter, Plus, RefreshCw, Search, Smartphone, X } from 'lucide-react';
import { api, errorMessage } from '../lib/api.js';
import { cx, timeAgo } from '../lib/format.js';
import { useAuth } from '../context/AuthContext.jsx';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorBlock,
  Input,
  PageHeader,
  Select,
  Spinner,
} from '../components/ui.jsx';
import {
  AvailabilityBadge,
  ConnectionBadge,
  DemoModeNotice,
  EnrollmentBadge,
  ProviderBadge,
  SyncStatusBadge,
} from '../components/StatusBadges.jsx';
import DeviceFormModal from '../components/DeviceFormModal.jsx';

const EMPTY_FILTERS = {
  search: '',
  provider: '',
  enrollmentStatus: '',
  connectionStatus: '',
  availability: '',
  includeArchived: false,
};

function hasActiveFilters(filters) {
  return Boolean(
    filters.search ||
      filters.provider ||
      filters.enrollmentStatus ||
      filters.connectionStatus ||
      filters.availability ||
      filters.includeArchived,
  );
}

function TableSkeleton() {
  return (
    <div className="divide-y divide-slate-100">
      {[0, 1, 2, 3, 4].map((row) => (
        <div key={row} className="flex items-center gap-4 px-4 py-4">
          <div className="h-9 w-9 animate-pulse rounded-xl bg-slate-200/80" />
          <div className="flex-1 space-y-2">
            <div className="h-3.5 w-36 animate-pulse rounded bg-slate-200/80" />
            <div className="h-3 w-48 animate-pulse rounded bg-slate-100" />
          </div>
          <div className="hidden h-5 w-20 animate-pulse rounded-full bg-slate-100 sm:block" />
          <div className="hidden h-5 w-20 animate-pulse rounded-full bg-slate-100 md:block" />
          <div className="h-5 w-16 animate-pulse rounded-full bg-slate-100" />
        </div>
      ))}
    </div>
  );
}

export default function DevicesPage() {
  const { provider } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [searchInput, setSearchInput] = useState('');
  const [devices, setDevices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);

  // Debounce the free-text search so typing doesn't fire a request per keystroke.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setFilters((current) => (current.search === searchInput.trim() ? current : { ...current, search: searchInput.trim() }));
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    if (searchParams.get('new') === '1') {
      setCreateOpen(true);
      const next = new URLSearchParams(searchParams);
      next.delete('new');
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const load = useCallback(async ({ silent = false } = {}) => {
    if (silent) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const params = {};
      if (filters.search) params.search = filters.search;
      if (filters.provider) params.provider = filters.provider;
      if (filters.enrollmentStatus) params.enrollmentStatus = filters.enrollmentStatus;
      if (filters.connectionStatus) params.connectionStatus = filters.connectionStatus;
      if (filters.availability) params.availability = filters.availability;
      if (filters.includeArchived) params.includeArchived = 'true';
      const response = await api.get('/devices', { params });
      setDevices(response.data.items || []);
      setHasLoadedOnce(true);
    } catch (err) {
      setError(errorMessage(err, 'Could not load devices.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [filters]);

  useEffect(() => {
    load();
  }, [load]);

  const activeFilterCount = useMemo(
    () =>
      ['provider', 'enrollmentStatus', 'connectionStatus', 'availability'].filter((key) => filters[key]).length +
      (filters.search ? 1 : 0) +
      (filters.includeArchived ? 1 : 0),
    [filters],
  );

  const setFilter = (key) => (event) => setFilters((current) => ({ ...current, [key]: event.target.value }));

  const clearFilters = () => {
    setSearchInput('');
    setFilters(EMPTY_FILTERS);
  };

  const activeCount = devices.filter((device) => !device.archivedAt).length;

  return (
    <div>
      <PageHeader
        title="Devices"
        description="Your rental phone inventory: enrollment, connection state, and the policy currently assigned to each device."
        actions={
          <>
            <Button variant="secondary" icon={RefreshCw} loading={refreshing} onClick={() => load({ silent: true })}>
              Refresh
            </Button>
            <Button icon={Plus} onClick={() => setCreateOpen(true)}>
              Register device
            </Button>
          </>
        }
      />

      <div className="space-y-5">
        <DemoModeNotice provider={provider} />

        <Card className="p-4">
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
              <div className="relative min-w-0 flex-1">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <Input
                  type="search"
                  value={searchInput}
                  onChange={(event) => setSearchInput(event.target.value)}
                  placeholder="Search by device code, name, model, or serial number…"
                  className="pl-9"
                  aria-label="Search devices"
                />
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:w-auto lg:shrink-0">
                <Select value={filters.provider} onChange={setFilter('provider')} aria-label="Filter by provider">
                  <option value="">All providers</option>
                  <option value="DEMO">DEMO</option>
                  <option value="ANDROID_MANAGEMENT">Android Enterprise</option>
                  <option value="UNMANAGED">Unmanaged</option>
                </Select>
                <Select
                  value={filters.enrollmentStatus}
                  onChange={setFilter('enrollmentStatus')}
                  aria-label="Filter by enrollment"
                >
                  <option value="">Any enrollment</option>
                  <option value="ENROLLED">Enrolled</option>
                  <option value="PENDING">Pending</option>
                  <option value="NOT_ENROLLED">Not enrolled</option>
                  <option value="FAILED">Failed</option>
                </Select>
                <Select
                  value={filters.connectionStatus}
                  onChange={setFilter('connectionStatus')}
                  aria-label="Filter by connection"
                >
                  <option value="">Any connection</option>
                  <option value="ONLINE">Online</option>
                  <option value="OFFLINE">Offline</option>
                  <option value="UNKNOWN">Unknown</option>
                </Select>
                <Select value={filters.availability} onChange={setFilter('availability')} aria-label="Filter by availability">
                  <option value="">Any availability</option>
                  <option value="AVAILABLE">Available</option>
                  <option value="RENTED">Rented</option>
                  <option value="MAINTENANCE">Maintenance</option>
                </Select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
              <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={filters.includeArchived}
                    onChange={(event) =>
                      setFilters((current) => ({ ...current, includeArchived: event.target.checked }))
                    }
                    className="h-4 w-4 rounded border-slate-300 text-brand-600 accent-brand-600"
                  />
                  Show retired devices
                </label>
                {hasLoadedOnce && (
                  <span className="inline-flex items-center gap-1.5">
                    <Filter className="h-3.5 w-3.5" aria-hidden="true" />
                    {activeCount} active device{activeCount === 1 ? '' : 's'}
                    {devices.length !== activeCount ? ` · ${devices.length - activeCount} retired shown` : ''}
                    {activeFilterCount > 0 ? ' matching filters' : ' in inventory'}
                  </span>
                )}
              </div>
              {activeFilterCount > 0 && (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="inline-flex items-center gap-1 font-semibold text-brand-600 hover:text-brand-700"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                  Clear filters
                </button>
              )}
            </div>
          </div>
        </Card>

        {error && devices.length === 0 ? (
          <ErrorBlock message={error} onRetry={() => load()} />
        ) : (
          <Card className="overflow-hidden">
            {loading && !hasLoadedOnce ? (
              <TableSkeleton />
            ) : devices.length === 0 ? (
              activeFilterCount > 0 ? (
                <EmptyState
                  icon={Search}
                  title="No devices match these filters"
                  message="Try a different search term or clear the filters to see the full inventory."
                  action={
                    <Button variant="secondary" icon={X} onClick={clearFilters}>
                      Clear filters
                    </Button>
                  }
                />
              ) : (
                <EmptyState
                  icon={Smartphone}
                  title="No devices yet"
                  message="Register your first rental phone to start tracking enrollment, policies, and rentals."
                  action={
                    <Button icon={Plus} onClick={() => setCreateOpen(true)}>
                      Register device
                    </Button>
                  }
                />
              )
            ) : (
              <div className="relative">
                {((loading && hasLoadedOnce) || refreshing) && (
                  <div className="absolute inset-x-0 top-0 z-10 flex items-center justify-center gap-2 border-b border-slate-100 bg-white/85 py-1.5 text-[11px] font-medium text-slate-500 backdrop-blur-sm">
                    <Spinner className="h-3.5 w-3.5 text-brand-600" /> Updating…
                  </div>
                )}
                <div className="overflow-x-auto">
                  <table className="min-w-full divide-y divide-slate-200">
                    <thead className="bg-slate-50/80">
                      <tr>
                        <th scope="col" className="table-head">Device</th>
                        <th scope="col" className="table-head">Model / Android</th>
                        <th scope="col" className="table-head">Provider</th>
                        <th scope="col" className="table-head">Enrollment</th>
                        <th scope="col" className="table-head">Connection</th>
                        <th scope="col" className="table-head">Availability</th>
                        <th scope="col" className="table-head">Policy</th>
                        <th scope="col" className="table-head text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                      {devices.map((device) => {
                        const syncStatus = device.devicePolicy?.syncStatus || null;
                        return (
                          <tr
                            key={device.id}
                            className={cx('transition hover:bg-slate-50/70', device.archivedAt && 'bg-slate-50/60 opacity-75')}
                          >
                            <td className="table-cell">
                              <div className="flex items-center gap-3">
                                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-500">
                                  <Smartphone className="h-4 w-4" aria-hidden="true" />
                                </span>
                                <div className="min-w-0">
                                  <div className="flex items-center gap-2">
                                    <Link
                                      to={`/devices/${device.id}`}
                                      className="font-mono text-[13px] font-semibold text-slate-900 hover:text-brand-600"
                                    >
                                      {device.deviceCode}
                                    </Link>
                                    {device.archivedAt && <Badge tone="slate">Retired</Badge>}
                                  </div>
                                  <p className="max-w-[220px] truncate text-xs text-slate-500">{device.name}</p>
                                </div>
                              </div>
                            </td>
                            <td className="table-cell">
                              <p className="max-w-[200px] truncate text-sm text-slate-800">{device.model}</p>
                              <p className="text-xs text-slate-500">Android {device.androidVersion}</p>
                            </td>
                            <td className="table-cell">
                              <ProviderBadge provider={device.managementProvider} />
                            </td>
                            <td className="table-cell">
                              <EnrollmentBadge status={device.enrollmentStatus} />
                            </td>
                            <td className="table-cell">
                              <ConnectionBadge status={device.connectionStatus} />
                            </td>
                            <td className="table-cell">
                              <AvailabilityBadge status={device.availability} />
                            </td>
                            <td className="table-cell">
                              {device.devicePolicy?.policy ? (
                                <div className="flex flex-col items-start gap-1">
                                  <span className="max-w-[160px] truncate text-sm font-medium text-slate-800">
                                    {device.devicePolicy.policy.name}
                                  </span>
                                  <SyncStatusBadge status={syncStatus} />
                                </div>
                              ) : (
                                <span className="text-xs text-slate-400">No policy assigned</span>
                              )}
                              {(device.rentals || []).length > 0 && (
                                <p className="mt-1 text-[11px] text-slate-400">
                                  Active rental · due {timeAgo(device.rentals[0].expectedReturnDate).replace(' ago', '')}
                                </p>
                              )}
                            </td>
                            <td className="table-cell text-right">
                              <Link
                                to={`/devices/${device.id}`}
                                className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-semibold text-brand-600 transition hover:bg-brand-50"
                              >
                                View
                                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                              </Link>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </Card>
        )}
      </div>

      <DeviceFormModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onSaved={(device) => {
          setCreateOpen(false);
          load({ silent: true });
          if (device?.id) {
            // Keep the user on the list; they can open the device to enroll it.
          }
        }}
      />
    </div>
  );
}
