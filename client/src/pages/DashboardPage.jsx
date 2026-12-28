import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  Clock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Wifi,
} from 'lucide-react';
import { api, errorMessage } from '../lib/api.js';
import { actionLabel, cx, daysOverdue, formatDate, timeAgo } from '../lib/format.js';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorBlock,
  PageHeader,
  SectionCard,
  Skeleton,
} from '../components/ui.jsx';
import {
  ConnectionBadge,
  DemoModeNotice,
  EnrollmentBadge,
  ProviderBadge,
  SyncStatusBadge,
} from '../components/StatusBadges.jsx';

function StatCard({ icon: Icon, label, value, sub, iconClass, accent, to, alert = false }) {
  const inner = (
    <>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">{label}</p>
          <p className={cx('mt-2 text-3xl font-bold tracking-tight', alert ? 'text-red-600' : 'text-slate-900')}>
            {value}
          </p>
        </div>
        <span className={cx('flex h-10 w-10 shrink-0 items-center justify-center rounded-xl', iconClass)}>
          <Icon className="h-5 w-5" aria-hidden="true" />
        </span>
      </div>
      {sub && <p className="mt-2 text-xs leading-relaxed text-slate-500">{sub}</p>}
      {to && (
        <span className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-brand-600">
          View <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </span>
      )}
    </>
  );

  if (to) {
    return (
      <Link
        to={to}
        className={cx(
          'block rounded-2xl border bg-white p-5 shadow-card transition hover:-translate-y-0.5 hover:shadow-lift focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2',
          accent || 'border-slate-200',
        )}
      >
        {inner}
      </Link>
    );
  }
  return (
    <div className={cx('rounded-2xl border bg-white p-5 shadow-card', accent || 'border-slate-200')}>{inner}</div>
  );
}

function MiniStat({ label, value, tone, hint }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{label}</p>
        <span className={cx('h-2 w-2 rounded-full', tone)} aria-hidden="true" />
      </div>
      <p className="mt-2 text-2xl font-bold tracking-tight text-slate-900">{value}</p>
      {hint && <p className="mt-1 text-[11px] leading-relaxed text-slate-500">{hint}</p>}
    </div>
  );
}

function DashboardSkeleton() {
  return (
    <div>
      <div className="mb-6 flex items-end justify-between">
        <div className="space-y-2">
          <Skeleton className="h-8 w-52" />
          <Skeleton className="h-4 w-80" />
        </div>
        <Skeleton className="h-10 w-28" />
      </div>
      <Skeleton className="mb-6 h-16 w-full rounded-xl" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((index) => (
          <Skeleton key={index} className="h-40 rounded-2xl" />
        ))}
      </div>
      <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        {[0, 1, 2, 3, 4].map((index) => (
          <Skeleton key={index} className="h-24 rounded-xl" />
        ))}
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-5">
        <Skeleton className="h-80 rounded-2xl lg:col-span-3" />
        <Skeleton className="h-80 rounded-2xl lg:col-span-2" />
      </div>
    </div>
  );
}

export default function DashboardPage() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);

  const load = useCallback(async ({ silent = false } = {}) => {
    if (silent) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const response = await api.get('/dashboard');
      setData(response.data);
    } catch (err) {
      setError(errorMessage(err, 'Could not load the dashboard.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (loading) return <DashboardSkeleton />;
  if (error && !data) return <ErrorBlock message={error} onRetry={() => load()} />;

  const { stats, availability, provider, attention, recentActivities, overdueRentals } = data;

  return (
    <div>
      <PageHeader
        title="Dashboard"
        description="A live overview of your rental fleet, policy status, and customer rentals."
        actions={
          <>
            <Button variant="secondary" icon={RefreshCw} loading={refreshing} onClick={() => load({ silent: true })}>
              Refresh
            </Button>
            <Link
              to="/devices?new=1"
              className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-brand-600 px-4 text-sm font-medium text-white shadow-sm transition hover:bg-brand-700"
            >
              <Smartphone className="h-4 w-4" aria-hidden="true" />
              Register device
            </Link>
          </>
        }
      />

      <div className="space-y-6">
        {error && <ErrorBlock message={error} onRetry={() => load({ silent: true })} title="Refresh failed" />}

        <DemoModeNotice
          provider={{
            isDemo: provider.isDemo,
            androidConfigured: provider.androidConfigured,
            androidLastError: provider.androidLastError,
          }}
        />

        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard
            icon={Smartphone}
            label="Total devices"
            value={stats.totalDevices}
            sub={`${availability.available} available · ${availability.rented} rented · ${availability.maintenance} maintenance`}
            iconClass="bg-brand-50 text-brand-600"
            to="/devices"
          />
          <StatCard
            icon={Wifi}
            label="Online now"
            value={stats.onlineDevices}
            sub={`${stats.offlineDevices} offline · ${stats.unknownConnectionDevices} unknown connection · ${stats.enrolledDevices} enrolled`}
            iconClass="bg-emerald-50 text-emerald-600"
            to="/devices"
          />
          <StatCard
            icon={ClipboardList}
            label="Active rentals"
            value={stats.activeRentals}
            sub={
              stats.overdueRentals > 0
                ? `${stats.overdueRentals} overdue — follow up with the customer`
                : 'No rentals are overdue'
            }
            iconClass={stats.overdueRentals > 0 ? 'bg-red-50 text-red-600' : 'bg-sky-50 text-sky-600'}
            accent={stats.overdueRentals > 0 ? 'border-red-200' : undefined}
            to="/rentals"
            alert={false}
          />
          <StatCard
            icon={ShieldAlert}
            label="Blocked app rules in use"
            value={stats.activeRestrictions}
            sub={`${stats.activePolicies} of ${stats.totalPolicies} policies assigned · ${stats.activeAllowedRules} allowed-app rules`}
            iconClass="bg-amber-50 text-amber-600"
            to="/policies"
          />
        </div>

        <section aria-labelledby="sync-health-heading">
          <div className="mb-2 flex items-baseline justify-between gap-3">
            <h2 id="sync-health-heading" className="text-sm font-semibold text-slate-700">
              Policy status across active devices
            </h2>
            <Link to="/policies" className="text-xs font-semibold text-brand-600 hover:text-brand-700">
              Manage restrictions
            </Link>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
            <MiniStat label="Applied & confirmed" value={stats.syncedPolicies} tone="bg-emerald-500" hint="Confirmed by a real provider" />
            <MiniStat label="Pending sync" value={stats.pendingPolicyUpdates} tone="bg-amber-400" hint="Assigned, not yet synced" />
            <MiniStat label="Sync failed" value={stats.failedPolicyUpdates} tone="bg-red-500" hint="Last sync attempt failed" />
            <MiniStat label="Not configured" value={stats.notConfiguredPolicies} tone="bg-slate-400" hint="No provider or no policy" />
            <MiniStat
              label="Demo simulated"
              value={stats.demoSimulatedPolicies}
              tone="bg-violet-500"
              hint="Simulation only — not on a real phone"
            />
          </div>
        </section>

        <div className="grid gap-6 lg:grid-cols-5">
          <SectionCard
            className="lg:col-span-3"
            title="Needs attention"
            description="Devices with enrollment, connection, or policy issues."
            icon={AlertTriangle}
            bodyClassName="p-0"
            actions={
              <Link to="/devices" className="text-xs font-semibold text-brand-600 hover:text-brand-700">
                All devices
              </Link>
            }
          >
            {attention.length === 0 ? (
              <EmptyState
                icon={CheckCircle2}
                title="Nothing needs attention"
                message="Every active device is enrolled, connected, and has an up-to-date policy confirmed by its provider."
                className="py-10"
              />
            ) : (
              <ul className="divide-y divide-slate-100">
                {attention.map((device) => (
                  <li key={device.id}>
                    <Link
                      to={`/devices/${device.id}`}
                      className="flex flex-col gap-3 px-5 py-4 transition hover:bg-slate-50 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-mono text-sm font-semibold text-slate-900">{device.deviceCode}</p>
                          <ProviderBadge provider={device.managementProvider} />
                        </div>
                        <p className="mt-0.5 truncate text-sm text-slate-600">
                          {device.name}
                          {device.policyName ? ` · ${device.policyName}` : ''}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 sm:justify-end">
                        {device.enrollmentStatus !== 'ENROLLED' && <EnrollmentBadge status={device.enrollmentStatus} />}
                        {device.connectionStatus !== 'ONLINE' && <ConnectionBadge status={device.connectionStatus} />}
                        {device.syncStatus && device.syncStatus !== 'SYNCED' && device.syncStatus !== 'DEMO_SIMULATED' && (
                          <SyncStatusBadge status={device.syncStatus} />
                        )}
                        {device.syncStatus === 'DEMO_SIMULATED' && <SyncStatusBadge status="DEMO_SIMULATED" />}
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>

          <SectionCard
            className="lg:col-span-2"
            title="Recent activity"
            description="Latest administrator actions."
            icon={Clock}
            bodyClassName="p-0"
            actions={
              <Link to="/activity" className="text-xs font-semibold text-brand-600 hover:text-brand-700">
                View all
              </Link>
            }
          >
            {recentActivities.length === 0 ? (
              <EmptyState icon={Clock} title="No activity yet" message="Actions will appear here as you use PRMS." className="py-10" />
            ) : (
              <ul className="divide-y divide-slate-100">
                {recentActivities.map((entry) => (
                  <li key={entry.id} className="px-5 py-3.5">
                    <div className="flex items-start justify-between gap-3">
                      <Badge tone="slate">{actionLabel(entry.action)}</Badge>
                      <span className="shrink-0 text-[11px] text-slate-400" title={new Date(entry.createdAt).toLocaleString()}>
                        {timeAgo(entry.createdAt)}
                      </span>
                    </div>
                    <p className="mt-1.5 text-[13px] leading-relaxed text-slate-600">{entry.description}</p>
                    {entry.admin?.name && <p className="mt-0.5 text-[11px] text-slate-400">by {entry.admin.name}</p>}
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>
        </div>

        {overdueRentals.length > 0 && (
          <Card className="overflow-hidden border-red-200">
            <div className="flex items-center justify-between gap-3 border-b border-red-100 bg-red-50/70 px-5 py-3.5">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-red-500" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-red-900">Overdue rentals</h2>
              </div>
              <Link to="/rentals" className="text-xs font-semibold text-red-700 hover:text-red-800">
                Open rentals
              </Link>
            </div>
            <ul className="divide-y divide-slate-100">
              {overdueRentals.map((rental) => (
                <li key={rental.id} className="flex flex-col gap-2 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900">
                      {rental.customerName}
                      <span className="ml-2 font-mono text-xs text-slate-500">{rental.device?.deviceCode}</span>
                    </p>
                    <p className="text-xs text-slate-500">
                      {rental.referenceNumber} · due {formatDate(rental.expectedReturnDate)}
                    </p>
                  </div>
                  <Badge tone="red">{daysOverdue(rental.expectedReturnDate)} day(s) overdue</Badge>
                </li>
              ))}
            </ul>
          </Card>
        )}

        <p className="flex items-center justify-center gap-2 text-[11px] text-slate-400">
          <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
          Metrics reflect the live database as of {new Date(data.generatedAt).toLocaleString()}.
        </p>
      </div>
    </div>
  );
}
