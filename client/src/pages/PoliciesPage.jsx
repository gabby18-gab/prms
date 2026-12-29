import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CheckCircle2,
  Edit3,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Users,
} from 'lucide-react';
import { api, errorMessage } from '../lib/api.js';
import { cx, formatDateTime, timeAgo } from '../lib/format.js';
import { useToast } from '../context/ToastContext.jsx';
import {
  Alert,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  ErrorBlock,
  Modal,
  PageHeader,
  Spinner,
} from '../components/ui.jsx';
import { ProviderBadge, SyncStatusBadge } from '../components/StatusBadges.jsx';

function AssignModal({ open, onClose, policy, devices, groups, onAssigned }) {
  const toast = useToast();
  const [deviceIds, setDeviceIds] = useState([]);
  const [groupIds, setGroupIds] = useState([]);
  const [syncNow, setSyncNow] = useState(true);
  const [search, setSearch] = useState('');
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState(null);

  useEffect(() => {
    if (!open) return;
    setDeviceIds([]);
    setGroupIds([]);
    setSyncNow(true);
    setSearch('');
    setError(null);
    setResult(null);
  }, [open, policy?.id]);

  const filteredDevices = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return devices;
    return devices.filter((device) =>
      [device.deviceCode, device.name, device.model].some((value) => String(value || '').toLowerCase().includes(term)),
    );
  }, [devices, search]);

  const toggle = (list, setList) => (id, checked) => {
    setList(checked ? [...new Set([...list, id])] : list.filter((item) => item !== id));
  };

  const handleAssign = async () => {
    if (deviceIds.length === 0 && groupIds.length === 0) {
      setError('Select at least one device or group.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const response = await api.post(`/policies/${policy.id}/assign`, { deviceIds, groupIds, syncNow });
      const assignment = response.data.assignment;
      setResult(assignment);
      onAssigned?.();
      if (assignment.syncResults?.length) {
        const counts = assignment.syncResults.reduce((acc, item) => {
          acc[item.syncStatus] = (acc[item.syncStatus] || 0) + 1;
          return acc;
        }, {});
        const summary = Object.entries(counts)
          .map(([status, count]) => `${count} ${status.replace('_', ' ').toLowerCase()}`)
          .join(', ');
        const realFailure = assignment.syncResults.some((item) => ['FAILED', 'NOT_CONFIGURED'].includes(item.syncStatus));
        if (realFailure) toast.warning(`Policy assigned. Synchronization results: ${summary || 'see details'}.`);
        else toast.success(`Policy assigned and synchronization finished: ${summary}.`);
      } else {
        toast.success(response.data.message || 'Policy assigned.');
      }
    } catch (err) {
      setError(errorMessage(err, 'Could not assign the policy.'));
    } finally {
      setSubmitting(false);
    }
  };

  const deviceById = useMemo(() => new Map(devices.map((device) => [device.id, device])), [devices]);

  return (
    <Modal
      open={open}
      onClose={submitting ? undefined : onClose}
      title={result ? 'Assignment result' : `Assign “${policy?.name || 'policy'}”`}
      description={
        result
          ? 'Devices stay Pending until Android Enterprise confirms the phone has applied the policy.'
          : 'Pick individual devices, whole groups, or both. A group assignment also becomes the group’s default policy.'
      }
      size="lg"
      hideClose={submitting}
      footer={
        result ? (
          <Button onClick={onClose}>Done</Button>
        ) : (
          <>
            <Button variant="secondary" onClick={onClose} disabled={submitting}>
              Cancel
            </Button>
            <Button onClick={handleAssign} loading={submitting} icon={ShieldCheck}>
              Assign policy
            </Button>
          </>
        )
      }
    >
      {result ? (
        <div className="space-y-5">
          <Alert
            tone={result.syncResults?.some((item) => ['FAILED', 'NOT_CONFIGURED'].includes(item.syncStatus)) ? 'warning' : 'success'}
            icon={CheckCircle2}
            title={`Assigned to ${result.deviceIds.length} device(s)${result.syncRequested ? ' · synchronization attempted' : ''}`}
          >
            {result.syncRequested
              ? 'Statuses below are the real result reported by each device’s provider. Anything not confirmed remains Pending.'
              : 'Synchronization was not requested, so assigned devices are Pending until you sync them.'}
          </Alert>

          {result.syncResults?.length > 0 ? (
            <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
              {result.syncResults.map((item) => {
                const device = deviceById.get(item.deviceId);
                return (
                  <li key={item.deviceId} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900">
                        <span className="font-mono">{device?.deviceCode || item.deviceCode || 'Device'}</span>
                        {device?.name ? <span className="ml-2 font-normal text-slate-500">{device.name}</span> : null}
                      </p>
                      {item.message && <p className="mt-0.5 text-xs leading-relaxed text-slate-500">{item.message}</p>}
                    </div>
                    <SyncStatusBadge status={item.syncStatus} className="shrink-0" />
                  </li>
                );
              })}
            </ul>
          ) : (
            <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
              {result.deviceIds.map((deviceId) => {
                const device = deviceById.get(deviceId);
                return (
                  <li key={deviceId} className="flex items-center justify-between gap-3 px-4 py-3">
                    <span className="text-sm text-slate-800">
                      <span className="font-mono font-semibold">{device?.deviceCode || deviceId}</span>
                      {device?.name ? <span className="ml-2 text-slate-500">{device.name}</span> : null}
                    </span>
                    <SyncStatusBadge status="PENDING" />
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ) : (
        <div className="space-y-5">
          {error && <Alert tone="danger">{error}</Alert>}

          <div>
            <div className="mb-2 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm font-medium text-slate-700">
                Devices <span className="font-normal text-slate-400">({deviceIds.length} selected)</span>
              </p>
              <div className="relative sm:w-60">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                <input
                  type="search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Filter devices…"
                  aria-label="Filter devices for assignment"
                  className="block h-9 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm shadow-sm placeholder:text-slate-400 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30"
                />
              </div>
            </div>
            <div className="prms-scrollbar max-h-56 space-y-1 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50/60 p-2">
              {devices.length === 0 ? (
                <p className="px-2 py-5 text-center text-sm text-slate-500">No active devices exist yet.</p>
              ) : filteredDevices.length === 0 ? (
                <p className="px-2 py-5 text-center text-sm text-slate-500">No devices match “{search}”.</p>
              ) : (
                filteredDevices.map((device) => (
                  <label
                    key={device.id}
                    className={cx(
                      'flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 transition',
                      deviceIds.includes(device.id)
                        ? 'border-brand-200 bg-white shadow-sm'
                        : 'border-transparent bg-white/70 hover:bg-white',
                    )}
                  >
                    <input
                      type="checkbox"
                      checked={deviceIds.includes(device.id)}
                      onChange={(event) => toggle(deviceIds, setDeviceIds)(device.id, event.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 accent-brand-600"
                      disabled={submitting}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[13px] font-semibold text-slate-900">{device.deviceCode}</span>
                        <ProviderBadge provider={device.managementProvider} />
                      </span>
                      <span className="block truncate text-xs text-slate-500">
                        {device.name} · {device.model}
                      </span>
                    </span>
                  </label>
                ))
              )}
            </div>
          </div>

          <div>
            <p className="mb-2 text-sm font-medium text-slate-700">
              Groups <span className="font-normal text-slate-400">({groupIds.length} selected)</span>
            </p>
            {groups.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-200 px-4 py-4 text-[13px] text-slate-500">
                No device groups exist yet. Select individual devices above, or create groups under Device Groups.
              </p>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2">
                {groups.map((group) => (
                  <label
                    key={group.id}
                    className={cx(
                      'flex cursor-pointer items-start gap-3 rounded-xl border px-3 py-2.5 transition',
                      groupIds.includes(group.id) ? 'border-brand-300 bg-brand-50/50' : 'border-slate-200 hover:bg-slate-50',
                    )}
                  >
                    <input
                      type="checkbox"
                      checked={groupIds.includes(group.id)}
                      onChange={(event) => toggle(groupIds, setGroupIds)(group.id, event.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-brand-600"
                      disabled={submitting}
                    />
                    <span className="min-w-0">
                      <span className="flex items-center gap-1.5 text-sm font-medium text-slate-800">
                        <Users className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                        <span className="truncate">{group.name}</span>
                      </span>
                      <span className="mt-0.5 block text-xs text-slate-500">
                        {group.memberCount} member{group.memberCount === 1 ? '' : 's'}
                        {group.policy ? ` · currently ${group.policy.name}` : ' · no default policy'}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            )}
          </div>

          <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3">
            <input
              type="checkbox"
              checked={syncNow}
              onChange={(event) => setSyncNow(event.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-brand-600"
              disabled={submitting}
            />
            <span>
              <span className="block text-sm font-medium text-slate-800">Synchronize immediately after assigning</span>
              <span className="mt-0.5 block text-xs leading-relaxed text-slate-500">
                Publishes the policy to the Android Management API and records the real result. A device is marked
                Applied only after the phone confirms it has applied that policy version.
              </span>
            </span>
          </label>
        </div>
      )}
    </Modal>
  );
}

function PolicyCard({ policy, onAssign, onDelete, deleting = false }) {
  const blocked = policy.applications.filter((entry) => entry.access === 'BLOCKED');
  const allowed = policy.applications.filter((entry) => entry.access === 'ALLOWED');
  const isAssigned = policy.stats.assignedDeviceCount > 0 || (policy.groups || []).length > 0;

  return (
    <Card className="flex flex-col overflow-hidden">
      <div className="border-b border-slate-100 px-5 py-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold text-slate-900">{policy.name}</h2>
              <Badge tone="slate">v{policy.version}</Badge>
              <Badge tone={policy.strictAllowlist ? 'indigo' : 'slate'}>
                {policy.strictAllowlist ? 'Strict allowlist' : 'Blocklist mode'}
              </Badge>
            </div>
            {policy.description && <p className="mt-1.5 text-[13px] leading-relaxed text-slate-600">{policy.description}</p>}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <Link
              to={`/policies/${policy.id}/edit`}
              className="rounded-lg p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
              aria-label={`Edit policy ${policy.name}`}
              title="Edit policy"
            >
              <Edit3 className="h-4 w-4" />
            </Link>
            <button
              type="button"
              onClick={() => onDelete(policy)}
              disabled={isAssigned || deleting}
              className="rounded-lg p-2 text-slate-400 transition hover:bg-red-50 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-slate-400"
              aria-label={`Delete policy ${policy.name}`}
              title={isAssigned ? 'Unassign this policy from all devices and groups before deleting it.' : 'Delete policy'}
            >
              {deleting ? <Spinner className="h-4 w-4" /> : <Trash2 className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </div>

      <div className="flex flex-1 flex-col gap-4 px-5 py-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-red-600">Blocked · {blocked.length}</p>
            {blocked.length === 0 ? (
              <p className="text-xs text-slate-400">No apps explicitly blocked.</p>
            ) : (
              <ul className="prms-scrollbar max-h-36 space-y-1 overflow-y-auto pr-1">
                {blocked.map((entry) => (
                  <li key={entry.id} className="rounded-lg border border-red-100 bg-red-50/60 px-2.5 py-1.5">
                    <p className="truncate text-[13px] font-medium text-slate-800">{entry.application.appName}</p>
                    <p className="truncate font-mono text-[11px] text-slate-500">{entry.application.packageName}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-emerald-700">Allowed · {allowed.length}</p>
            {allowed.length === 0 ? (
              <p className="text-xs text-slate-400">
                {policy.strictAllowlist ? 'No apps allowed — all other apps will be blocked.' : 'No apps explicitly allowed.'}
              </p>
            ) : (
              <ul className="prms-scrollbar max-h-36 space-y-1 overflow-y-auto pr-1">
                {allowed.map((entry) => (
                  <li key={entry.id} className="rounded-lg border border-emerald-100 bg-emerald-50/50 px-2.5 py-1.5">
                    <p className="truncate text-[13px] font-medium text-slate-800">{entry.application.appName}</p>
                    <p className="truncate font-mono text-[11px] text-slate-500">{entry.application.packageName}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        {policy.strictAllowlist && allowed.length === 0 && (
          <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-900">
            Strict allowlist with no allowed apps will block every app on managed devices. Add the apps customers may use.
          </p>
        )}

        <div className="mt-auto space-y-2 border-t border-slate-100 pt-3">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
            <span>
              <span className="font-semibold text-slate-800">{policy.stats.assignedDeviceCount}</span> assigned device
              {policy.stats.assignedDeviceCount === 1 ? '' : 's'}
            </span>
            <span>
              <span className="font-semibold text-slate-800">{(policy.groups || []).length}</span> group
              {(policy.groups || []).length === 1 ? '' : 's'}
            </span>
            <span title={formatDateTime(policy.updatedAt)}>Updated {timeAgo(policy.updatedAt)}</span>
          </div>

          {policy.assignedDevices.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {policy.assignedDevices.slice(0, 6).map((device) => (
                <Link
                  key={device.id}
                  to={`/devices/${device.id}`}
                  className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white py-0.5 pl-2 pr-1 text-[11px] font-medium text-slate-700 transition hover:border-brand-300 hover:text-brand-700"
                  title={`${device.name} — ${device.syncStatus}`}
                >
                  <span className="font-mono">{device.deviceCode}</span>
                  <SyncStatusBadge status={device.syncStatus} className="px-1.5 py-0 text-[10px] leading-4 ring-0" />
                </Link>
              ))}
              {policy.assignedDevices.length > 6 && (
                <span className="self-center text-[11px] text-slate-400">+{policy.assignedDevices.length - 6} more</span>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/70 px-5 py-3">
        <Link to={`/policies/${policy.id}/edit`} className="text-xs font-semibold text-slate-600 hover:text-slate-900">
          Edit policy
        </Link>
        <Button size="sm" icon={ShieldCheck} onClick={() => onAssign(policy)}>
          Assign
        </Button>
      </div>
    </Card>
  );
}

export default function PoliciesPage() {
  const toast = useToast();
  const [policies, setPolicies] = useState([]);
  const [devices, setDevices] = useState([]);
  const [groups, setGroups] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);
  const [assignPolicy, setAssignPolicy] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(null);

  const load = useCallback(async ({ silent = false } = {}) => {
    if (silent) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const [policiesRes, devicesRes, groupsRes] = await Promise.all([
        api.get('/policies'),
        api.get('/devices'),
        api.get('/groups'),
      ]);
      setPolicies(policiesRes.data.items || []);
      setDevices(devicesRes.data.items || []);
      setGroups(groupsRes.data.items || []);
    } catch (err) {
      setError(errorMessage(err, 'Could not load policies.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(deleteTarget.id);
    try {
      await api.delete(`/policies/${deleteTarget.id}`);
      toast.success(`Policy “${deleteTarget.name}” deleted.`);
      setDeleteTarget(null);
      load({ silent: true });
    } catch (err) {
      toast.error(errorMessage(err, 'Could not delete the policy.'));
    } finally {
      setDeleting(null);
    }
  };

  return (
    <div>
      <PageHeader
        title="App Restrictions"
        description="Reusable policies that decide which apps are blocked or allowed on rental phones. Assign them to devices or groups, then synchronize."
        actions={
          <>
            <Button variant="secondary" icon={RefreshCw} loading={refreshing} onClick={() => load({ silent: true })}>
              Refresh
            </Button>
            <Link
              to="/policies/new"
              className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-brand-600 px-4 text-sm font-medium text-white shadow-sm transition hover:bg-brand-700"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              New policy
            </Link>
          </>
        }
      />

      {error && policies.length === 0 ? (
        <ErrorBlock message={error} onRetry={() => load()} />
      ) : loading ? (
        <div className="grid gap-5 lg:grid-cols-2">
          {[0, 1, 2, 3].map((index) => (
            <div key={index} className="h-[380px] animate-pulse rounded-2xl border border-slate-200 bg-white" />
          ))}
        </div>
      ) : policies.length === 0 ? (
        <Card>
          <EmptyState
            icon={ShieldAlert}
            title="No app restriction policies yet"
            message="Create a policy such as “NO GAMES” that blocks Roblox and other distracting apps while keeping Chrome, Maps, and Calculator available."
            action={
              <Link
                to="/policies/new"
                className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-brand-600 px-4 text-sm font-medium text-white shadow-sm transition hover:bg-brand-700"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Create your first policy
              </Link>
            }
          />
        </Card>
      ) : (
        <div className={cx('grid items-start gap-5 lg:grid-cols-2', refreshing && 'opacity-60 transition')}>
          {policies.map((policy) => (
            <PolicyCard
              key={policy.id}
              policy={policy}
              onAssign={setAssignPolicy}
              onDelete={setDeleteTarget}
              deleting={deleting === policy.id}
            />
          ))}
        </div>
      )}

      <div className="mt-6 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs leading-relaxed text-slate-500">
        <span className="font-semibold text-slate-700">How statuses work:</span> a newly assigned policy is{' '}
        <span className="font-semibold text-amber-700">Pending sync</span> after it is assigned or changed. It becomes{' '}
        <span className="font-semibold text-emerald-700">Applied</span> only after the Android Management API reports
        that the phone has applied the published policy version; errors show as{' '}
        <span className="font-semibold text-red-700">Sync failed</span>, and devices that are not enrolled or not
        configured show as <span className="font-semibold text-slate-700">Not configured</span>. See{' '}
        <Link to="/devices" className="link">
          Devices
        </Link>{' '}
        for per-device status.
      </div>

      {assignPolicy && (
        <AssignModal
          open={Boolean(assignPolicy)}
          onClose={() => setAssignPolicy(null)}
          policy={assignPolicy}
          devices={devices}
          groups={groups}
          onAssigned={() => load({ silent: true })}
        />
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        title={`Delete policy “${deleteTarget?.name || ''}”?`}
        message="The policy and its app rules are permanently removed. This cannot be undone."
        confirmLabel="Delete policy"
        loading={Boolean(deleting)}
      />
    </div>
  );
}
