import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ClipboardList,
  Clock,
  Copy,
  ExternalLink,
  Info,
  Layers,
  Pencil,
  Plus,
  QrCode,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Trash2,
  Unlink,
  Users,
} from 'lucide-react';
import { api, errorMessage } from '../lib/api.js';
import { cx, formatDate, formatDateTime, isOverdue, timeAgo } from '../lib/format.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import {
  Alert,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  ErrorBlock,
  Field,
  InfoRow,
  LoadingBlock,
  Modal,
  Mono,
  SectionCard,
  Select,
  Skeleton,
  Spinner,
} from '../components/ui.jsx';
import {
  AvailabilityBadge,
  ConnectionBadge,
  EnrollmentBadge,
  ProviderBadge,
  RentalStatusBadge,
  SyncStatusBadge,
} from '../components/StatusBadges.jsx';
import DeviceFormModal from '../components/DeviceFormModal.jsx';

function syncToast(toast, result) {
  const message = result.message || 'Synchronization finished.';
  switch (result.syncStatus) {
    case 'SYNCED':
      toast.success(message);
      break;
    case 'DEMO_SIMULATED':
      toast.warning(`Demo simulation only — not applied to a real phone.\n${message}`, { duration: 7000 });
      break;
    case 'NOT_CONFIGURED':
      toast.warning(message);
      break;
    default:
      toast.error(message);
  }
}

function PolicyAppList({ applications }) {
  const blocked = applications.filter((entry) => entry.access === 'BLOCKED');
  const allowed = applications.filter((entry) => entry.access === 'ALLOWED');
  if (applications.length === 0) {
    return <p className="text-sm text-slate-500">This policy does not list any applications yet.</p>;
  }
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div>
        <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-red-600">
          Blocked <span className="rounded-full bg-red-50 px-1.5 text-[11px] font-bold ring-1 ring-inset ring-red-200">{blocked.length}</span>
        </p>
        {blocked.length === 0 ? (
          <p className="mt-1.5 text-xs text-slate-400">No apps are explicitly blocked.</p>
        ) : (
          <ul className="mt-2 space-y-1.5">
            {blocked.map((entry) => (
              <li key={entry.id} className="rounded-lg border border-red-100 bg-red-50/50 px-2.5 py-1.5">
                <p className="text-[13px] font-medium text-slate-800">{entry.application?.appName}</p>
                <Mono>{entry.application?.packageName}</Mono>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div>
        <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-emerald-700">
          Allowed{' '}
          <span className="rounded-full bg-emerald-50 px-1.5 text-[11px] font-bold ring-1 ring-inset ring-emerald-200">
            {allowed.length}
          </span>
        </p>
        {allowed.length === 0 ? (
          <p className="mt-1.5 text-xs text-slate-400">No apps are explicitly allowed.</p>
        ) : (
          <ul className="mt-2 space-y-1.5">
            {allowed.map((entry) => (
              <li key={entry.id} className="rounded-lg border border-emerald-100 bg-emerald-50/40 px-2.5 py-1.5">
                <p className="text-[13px] font-medium text-slate-800">{entry.application?.appName}</p>
                <Mono>{entry.application?.packageName}</Mono>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function AssignPolicyModal({ open, onClose, device, onAssigned }) {
  const toast = useToast();
  const [policies, setPolicies] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [policyId, setPolicyId] = useState('');
  const [syncNow, setSyncNow] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  const loadPolicies = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const response = await api.get('/policies');
      setPolicies(response.data.items || []);
      setPolicyId((current) => current || device?.policy?.id || response.data.items?.[0]?.id || '');
    } catch (err) {
      setLoadError(errorMessage(err, 'Could not load policies.'));
    } finally {
      setLoading(false);
    }
  }, [device?.policy?.id]);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setSyncNow(true);
    setPolicyId(device?.policy?.id || '');
    loadPolicies();
  }, [open, device?.policy?.id, loadPolicies]);

  const handleAssign = async () => {
    if (!policyId) {
      setError('Choose a policy to assign.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const response = await api.put(`/devices/${device.id}/policy`, { policyId, syncNow });
      onAssigned?.(response.data);
      const syncResult = response.data.assignment?.syncResults?.[0];
      if (syncResult) syncToast(toast, syncResult);
      else toast.success(response.data.message || 'Policy assigned. Synchronize the device to apply it.');
      onClose?.();
    } catch (err) {
      setError(errorMessage(err, 'Could not assign the policy.'));
    } finally {
      setSubmitting(false);
    }
  };

  const selected = useMemo(() => policies.find((policy) => policy.id === policyId), [policies, policyId]);

  return (
    <Modal
      open={open}
      onClose={submitting ? undefined : onClose}
      title={`Assign policy to ${device?.deviceCode}`}
      description="The device stays Pending sync until Android Enterprise confirms the phone has applied the policy."
      hideClose={submitting}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button onClick={handleAssign} loading={submitting} disabled={loading || policies.length === 0}>
            Assign policy
          </Button>
        </>
      }
    >
      {loading ? (
        <div className="flex items-center gap-2 py-6 text-sm text-slate-500">
          <Spinner className="h-4 w-4 text-brand-600" /> Loading policies…
        </div>
      ) : loadError ? (
        <Alert tone="danger">{loadError}</Alert>
      ) : policies.length === 0 ? (
        <Alert tone="info" title="No policies exist yet">
          Create an application policy first, then come back to assign it.{' '}
          <Link to="/policies/new" className="font-semibold underline underline-offset-2">
            Create a policy
          </Link>
        </Alert>
      ) : (
        <div className="space-y-4">
          {error && <Alert tone="danger">{error}</Alert>}
          <Field label="Policy" htmlFor="assign-policy-select" required>
            <Select id="assign-policy-select" value={policyId} onChange={(event) => setPolicyId(event.target.value)}>
              <option value="">Select a policy…</option>
              {policies.map((policy) => (
                <option key={policy.id} value={policy.id}>
                  {policy.name} · v{policy.version} · {policy.stats.blockedCount} blocked, {policy.stats.allowedCount} allowed
                </option>
              ))}
            </Select>
          </Field>
          {selected && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs leading-relaxed text-slate-600">
              <p className="font-semibold text-slate-800">{selected.name}</p>
              {selected.description && <p className="mt-1">{selected.description}</p>}
              <p className="mt-1.5">
                {selected.strictAllowlist
                  ? 'Strict allowlist: only ALLOWED apps stay available; other apps are blocked on managed devices.'
                  : 'Blocklist mode: only BLOCKED apps are blocked; other apps remain available.'}
              </p>
            </div>
          )}
          <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 px-4 py-3">
            <input
              type="checkbox"
              checked={syncNow}
              onChange={(event) => setSyncNow(event.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-brand-600"
            />
            <span>
              <span className="block text-sm font-medium text-slate-800">Synchronize immediately</span>
              <span className="mt-0.5 block text-xs leading-relaxed text-slate-500">
                {device?.managementProvider === 'ANDROID_MANAGEMENT'
                  ? 'Publishes the policy to the Android Management API and checks whether the phone confirmed it. Stays Pending until the phone applies it.'
                  : 'This device is not enrolled with Android Enterprise, so the policy will stay Not configured until it is re-registered as a managed device.'}
              </span>
            </span>
          </label>
        </div>
      )}
    </Modal>
  );
}

export default function DeviceDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const { refreshProvider } = useAuth();

  const [device, setDevice] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [editOpen, setEditOpen] = useState(false);
  const [assignOpen, setAssignOpen] = useState(false);
  const [retireOpen, setRetireOpen] = useState(false);
  const [unassignOpen, setUnassignOpen] = useState(false);
  const [retiring, setRetiring] = useState(false);
  const [unassigning, setUnassigning] = useState(false);

  const [syncing, setSyncing] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [enrolling, setEnrolling] = useState(false);
  const [checking, setChecking] = useState(false);

  // QR payload returned by the most recent enrollment request (kept until checked/enrolled).
  const [qr, setQr] = useState(null);
  // Method for the NEXT enrollment QR. Default: work profile (no factory reset).
  const [enrollMode, setEnrollMode] = useState('WORK_PROFILE');
  const [copied, setCopied] = useState('');

  useEffect(() => {
    if (device?.enrollmentMode) setEnrollMode(device.enrollmentMode);
  }, [device?.enrollmentMode]);

  const copyText = async (label, text) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(label);
      toast.success(`${label} copied.`);
      window.setTimeout(() => setCopied((current) => (current === label ? '' : current)), 2500);
    } catch {
      toast.error('Could not copy automatically. Select the text and copy it manually.');
    }
  };

  const load = useCallback(
    async ({ silent = false } = {}) => {
      if (!silent) setLoading(true);
      setError(null);
      try {
        const response = await api.get(`/devices/${id}`);
        setDevice(response.data.device);
        return response.data.device;
      } catch (err) {
        if (!silent) setError(err);
        return null;
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [id],
  );

  useEffect(() => {
    setQr(null);
    load();
  }, [load]);

  const handleSync = async () => {
    setSyncing(true);
    try {
      const response = await api.post(`/devices/${id}/sync`, {});
      setDevice(response.data.device);
      syncToast(toast, response.data.result);
    } catch (err) {
      toast.error(errorMessage(err, 'Synchronization failed.'));
      load({ silent: true });
    } finally {
      setSyncing(false);
    }
  };

  const handleRefreshStatus = async () => {
    setRefreshing(true);
    try {
      const response = await api.get(`/devices/${id}/status`);
      const status = response.data.status;
      await load({ silent: true });
      if (status.simulated) toast.info(status.message || 'DEMO ONLY: status comes from local demo data.');
      else toast.success(status.message || 'Device status refreshed.');
    } catch (err) {
      toast.error(errorMessage(err, 'Could not refresh device status.'));
    } finally {
      setRefreshing(false);
    }
  };

  const handleEnroll = async () => {
    setEnrolling(true);
    try {
      const response = await api.post(`/devices/${id}/enrollment`, { mode: enrollMode });
      const data = response.data;
      // The mutation response carries a lighter device shape than the detail
      // endpoint, so always re-read the full record instead of merging it.
      if (data.enrolled) {
        setQr(null);
        toast.warning(data.message, { duration: 7000 });
        await load({ silent: true });
      } else {
        setCopied('');
        setQr({
          qrCode: data.qrCode,
          expiresAt: data.expiresAt,
          tokenName: data.tokenName,
          tokenValue: data.tokenValue || null,
          enrollmentLink: data.enrollmentLink || null,
          mode: data.enrollmentMode || enrollMode,
        });
        toast.info(data.message, { duration: 9000 });
        await load({ silent: true });
      }
    } catch (err) {
      toast.error(errorMessage(err, 'Could not create enrollment material.'));
    } finally {
      setEnrolling(false);
    }
  };

  const handleCheckEnrollment = async () => {
    setChecking(true);
    try {
      const response = await api.post(`/devices/${id}/enrollment/refresh`, {});
      const data = response.data;
      const updated = await load({ silent: true });
      if (data.enrollmentStatus === 'ENROLLED' || updated?.enrollmentStatus === 'ENROLLED') {
        setQr(null);
        if (data.policyUpdated) refreshProvider?.();
      }
      if (data.simulated) toast.info(data.message || 'DEMO ONLY: demo status checked.');
      else if (data.enrollmentStatus === 'ENROLLED') toast.success(data.message || 'Device is enrolled.');
      else toast.warning(data.message || 'The phone has not checked in yet.');
    } catch (err) {
      toast.error(errorMessage(err, 'Could not check enrollment.'));
    } finally {
      setChecking(false);
    }
  };

  const handleRetire = async () => {
    setRetiring(true);
    try {
      await api.delete(`/devices/${id}`);
      toast.success(`Device ${device.deviceCode} was retired from active inventory. History was kept.`);
      navigate('/devices');
    } catch (err) {
      toast.error(errorMessage(err, 'Could not retire the device.'));
      setRetireOpen(false);
    } finally {
      setRetiring(false);
    }
  };

  const handleUnassign = async () => {
    setUnassigning(true);
    try {
      const response = await api.put(`/devices/${id}/policy`, { policyId: null });
      if (response.data.device) setDevice(response.data.device);
      else load({ silent: true });
      toast.info(response.data.message || 'Policy assignment removed.');
      setUnassignOpen(false);
    } catch (err) {
      toast.error(errorMessage(err, 'Could not remove the policy.'));
    } finally {
      setUnassigning(false);
    }
  };

  if (loading) {
    return (
      <div>
        <Skeleton className="mb-4 h-4 w-28" />
        <Skeleton className="mb-6 h-9 w-72" />
        <div className="grid gap-6 lg:grid-cols-3">
          <Skeleton className="h-96 rounded-2xl lg:col-span-2" />
          <Skeleton className="h-96 rounded-2xl" />
        </div>
      </div>
    );
  }

  if (error || !device) {
    return (
      <div>
        <Link to="/devices" className="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-slate-800">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to devices
        </Link>
        <ErrorBlock
          message={errorMessage(error, 'This device could not be found or was removed.')}
          onRetry={() => load()}
        />
      </div>
    );
  }

  const archived = Boolean(device.archivedAt);
  const isAndroid = device.managementProvider === 'ANDROID_MANAGEMENT';
  const isUnmanaged = device.managementProvider === 'UNMANAGED';
  const policy = device.policy;
  const assignment = policy?.assignment || null;

  const qrPayload = qr?.qrCode || device.enrollmentQrData || null;
  const qrExpiresAt = qr?.expiresAt || device.enrollmentTokenExpiresAt || null;
  const qrExpired = Boolean(qrExpiresAt && new Date(qrExpiresAt).getTime() <= Date.now());
  const showQr = isAndroid && !archived && device.enrollmentStatus !== 'ENROLLED' && qrPayload && !qrExpired;
  // Older tokens were always created for a fully managed (factory-reset) device.
  const activeMode = qr?.mode || device.enrollmentMode || (qrPayload ? 'FULLY_MANAGED' : enrollMode);
  const tokenValue = qr?.tokenValue || device.enrollmentTokenValue || null;
  const enrollmentLink =
    qr?.enrollmentLink ||
    (tokenValue ? `https://enterprise.google.com/android/enroll?et=${encodeURIComponent(tokenValue)}` : null);
  const isWorkProfile = activeMode === 'WORK_PROFILE';
  // A work-profile token is scanned with the phone's normal camera/QR scanner:
  // the QR must be the enrollment link (the raw Google provisioning bundle is
  // only understood by the setup wizard and shows "can't be reached" in a camera app).
  const qrImageValue = isWorkProfile && enrollmentLink ? enrollmentLink : qrPayload;

  return (
    <div>
      <Link
        to="/devices"
        className="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 transition hover:text-slate-800"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to devices
      </Link>

      <div className="mb-6 flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-mono text-2xl font-bold tracking-tight text-slate-900 sm:text-[28px]">{device.deviceCode}</h1>
            {archived && <Badge tone="dark">Retired</Badge>}
          </div>
          <p className="mt-1 text-base text-slate-600">
            {device.name} · {device.model} · Android {device.androidVersion}
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <ProviderBadge provider={device.managementProvider} />
            <EnrollmentBadge status={device.enrollmentStatus} />
            <ConnectionBadge status={device.connectionStatus} />
            <AvailabilityBadge status={device.availability} />
          </div>
        </div>

        {!archived && (
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" icon={RefreshCw} loading={refreshing} onClick={handleRefreshStatus}>
              Refresh status
            </Button>
            <Button icon={ShieldCheck} loading={syncing} onClick={handleSync} disabled={!policy}>
              Sync now
            </Button>
            <Button variant="secondary" icon={Pencil} onClick={() => setEditOpen(true)}>
              Edit
            </Button>
            <Button variant="dangerOutline" icon={Trash2} onClick={() => setRetireOpen(true)}>
              Retire
            </Button>
          </div>
        )}
      </div>

      <div className="space-y-6">
        {archived && (
          <Alert tone="neutral" title={`Retired on ${formatDateTime(device.archivedAt)}`} icon={Info}>
            This device is no longer in active inventory. Its rental history and audit trail are preserved. Retired
            devices cannot be edited, enrolled, rented, or synchronized.
          </Alert>
        )}

        {!archived && isAndroid && device.failureReason && (
          <Alert tone="danger" icon={AlertTriangle} title="Last provider operation reported a problem">
            {device.failureReason}
          </Alert>
        )}

        {!archived && isUnmanaged && (
          <Alert tone="neutral" icon={Info} title="Unmanaged device">
            This device was registered before a management provider was active. It stays in inventory for rental
            tracking, but it cannot be enrolled or receive app restrictions. Register a new device while Android
            Enterprise mode is active to manage it.
          </Alert>
        )}

        <div className="grid gap-6 lg:grid-cols-3">
          <div className="space-y-6 lg:col-span-2">
            {/* ── Policy card ─────────────────────────────── */}
            <SectionCard
              title="App restriction policy"
              description="What this device should have installed, and whether it has been confirmed."
              icon={ShieldAlert}
              actions={
                !archived && (
                  <>
                    {policy && (
                      <Button variant="ghost" size="sm" icon={Unlink} onClick={() => setUnassignOpen(true)}>
                        Unassign
                      </Button>
                    )}
                    <Button variant={policy ? 'secondary' : 'primary'} size="sm" icon={policy ? RefreshCw : Plus} onClick={() => setAssignOpen(true)}>
                      {policy ? 'Change policy' : 'Assign policy'}
                    </Button>
                  </>
                )
              }
            >
              {!policy ? (
                <EmptyState
                  icon={ShieldAlert}
                  title="No policy assigned"
                  message={
                    archived
                      ? 'No policy was assigned when this device was retired.'
                      : 'Assign an app restriction policy to control which apps are available on this phone.'
                  }
                  className="py-8"
                  action={
                    !archived && (
                      <Button icon={Plus} onClick={() => setAssignOpen(true)}>
                        Assign policy
                      </Button>
                    )
                  }
                />
              ) : (
                <div className="space-y-5">
                  <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link to={`/policies/${policy.id}/edit`} className="text-base font-semibold text-slate-900 hover:text-brand-700">
                          {policy.name}
                        </Link>
                        <Badge tone="slate">v{policy.version}</Badge>
                        <Badge tone={policy.strictAllowlist ? 'indigo' : 'slate'}>
                          {policy.strictAllowlist ? 'Strict allowlist' : 'Blocklist mode'}
                        </Badge>
                      </div>
                      {policy.description && <p className="mt-1 text-sm leading-relaxed text-slate-600">{policy.description}</p>}
                    </div>
                    <div className="shrink-0">
                      <SyncStatusBadge status={assignment?.syncStatus} />
                    </div>
                  </div>

                  <div
                    className={cx(
                      'flex items-start gap-3 rounded-xl border px-4 py-3 text-[13px] leading-relaxed',
                      assignment?.syncStatus === 'SYNCED' && 'border-emerald-200 bg-emerald-50 text-emerald-900',
                      assignment?.syncStatus === 'PENDING' && 'border-amber-200 bg-amber-50 text-amber-950',
                      assignment?.syncStatus === 'FAILED' && 'border-red-200 bg-red-50 text-red-900',
                      (!assignment || assignment?.syncStatus === 'NOT_CONFIGURED') && 'border-slate-200 bg-slate-50 text-slate-700',
                    )}
                  >
                    {assignment?.syncStatus === 'SYNCED' ? (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
                    ) : (
                      <Info className="mt-0.5 h-4 w-4 shrink-0 opacity-70" aria-hidden="true" />
                    )}
                    <div className="min-w-0">
                      <p className="font-semibold">
                        {assignment?.syncStatus === 'SYNCED' && 'Applied and confirmed by Android Enterprise'}
                        {assignment?.syncStatus === 'PENDING' && 'Waiting for synchronization'}
                        {assignment?.syncStatus === 'FAILED' && 'Synchronization failed'}
                        {assignment?.syncStatus === 'NOT_CONFIGURED' && 'Cannot be applied as configured'}
                        {!assignment && 'Not synchronized'}
                      </p>
                      <p className="mt-0.5">{assignment?.syncMessage || 'No synchronization has been attempted yet.'}</p>
                    </div>
                  </div>

                  <dl className="grid gap-x-8 sm:grid-cols-2">
                    <div className="divide-y divide-slate-100">
                      <InfoRow label="Desired version">v{assignment?.desiredVersion ?? policy.version}</InfoRow>
                      <InfoRow label="Applied version">
                        {assignment?.appliedVersion != null ? `v${assignment.appliedVersion}` : 'Not applied'}
                      </InfoRow>
                      <InfoRow label="Last attempt">{formatDateTime(assignment?.lastAttemptAt)}</InfoRow>
                    </div>
                    <div className="divide-y divide-slate-100">
                      <InfoRow label="Provider policy">
                        {assignment?.providerPolicyName ? <Mono className="break-all">{assignment.providerPolicyName}</Mono> : '—'}
                      </InfoRow>
                      <InfoRow label="Provider version">{assignment?.providerPolicyVersion ?? '—'}</InfoRow>
                      <InfoRow label="Last confirmed">{formatDateTime(assignment.lastSyncedAt)}</InfoRow>
                    </div>
                  </dl>

                  <div>
                    <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">Applications in this policy</p>
                    <PolicyAppList applications={policy.applications || []} />
                  </div>
                </div>
              )}
            </SectionCard>

            {/* ── Enrollment card ─────────────────────────── */}
            <SectionCard
              title="Device enrollment"
              description={
                isAndroid
                  ? 'Connect this phone to Android Enterprise. Work profile enrollment needs no factory reset.'
                  : 'This device was registered before Android Enterprise was enabled, so it has no enrollment workflow. Register a new device to manage it.'
              }
              icon={QrCode}
              actions={
                !archived &&
                !isUnmanaged && (
                  <>
                    {isAndroid && device.enrollmentStatus !== 'ENROLLED' && (
                      <Button
                        variant={showQr ? 'secondary' : 'primary'}
                        icon={QrCode}
                        loading={enrolling}
                        onClick={handleEnroll}
                      >
                        {showQr || qrPayload ? 'Generate new QR' : 'Create enrollment QR'}
                      </Button>
                    )}
                    <Button
                      variant="secondary"
                      icon={RefreshCw}
                      loading={checking}
                      onClick={handleCheckEnrollment}
                    >
                      Check enrollment
                    </Button>
                  </>
                )
              }
            >
              {isAndroid && (
                <div className="space-y-4">
                  {device.enrollmentStatus === 'ENROLLED' ? (
                    <Alert tone="success" icon={CheckCircle2} title="Enrolled with Android Enterprise">
                      The phone is enrolled and managed. Provider device:{' '}
                      <Mono className="break-all">{device.providerDeviceName || '-'}</Mono>
                    </Alert>
                  ) : showQr ? (
                    isWorkProfile ? (
                      <div className="grid gap-5 sm:grid-cols-[auto_1fr] sm:items-start">
                        <div className="mx-auto w-fit rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                          <QRCodeSVG
                            value={qrImageValue}
                            size={224}
                            level="M"
                            marginSize={0}
                            title={`Android enrollment QR code for ${device.deviceCode}`}
                          />
                          <p className="mt-2 text-center text-xs font-semibold text-slate-700">
                            Scan with the phone camera
                          </p>
                        </div>
                        <div className="min-w-0 space-y-4">
                          <ol className="space-y-2.5">
                            <li className="flex gap-3 text-sm leading-relaxed text-slate-700">
                              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand-600 text-[11px] font-bold text-white">
                                1
                              </span>
                              <span>
                                Open the phone&apos;s <span className="font-semibold">camera</span>, scan this QR and tap
                                the link.
                              </span>
                            </li>
                            <li className="flex gap-3 text-sm leading-relaxed text-slate-700">
                              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand-600 text-[11px] font-bold text-white">
                                2
                              </span>
                              <span>
                                Follow the prompts to add the <span className="font-semibold">work profile</span>. No
                                factory reset; personal apps and data stay private.
                              </span>
                            </li>
                            <li className="flex gap-3 text-sm leading-relaxed text-slate-700">
                              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand-600 text-[11px] font-bold text-white">
                                3
                              </span>
                              <span>
                                Back here, click <span className="font-semibold">Check enrollment</span>, then sync a
                                policy.
                              </span>
                            </li>
                          </ol>
                          {tokenValue && (
                            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                                Code, if the phone asks
                              </p>
                              <div className="mt-1.5 flex flex-wrap items-center gap-2">
                                <Mono className="break-all text-sm text-slate-900">{tokenValue}</Mono>
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  icon={Copy}
                                  onClick={() => copyText('Enrollment code', tokenValue)}
                                >
                                  {copied === 'Enrollment code' ? 'Copied' : 'Copy code'}
                                </Button>
                              </div>
                            </div>
                          )}
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <Badge tone={qrExpired ? 'red' : 'amber'} dot>
                              {qrExpired ? 'QR expired' : `Expires ${formatDateTime(qrExpiresAt)}`}
                            </Badge>
                            <Badge tone="blue">Work profile - no factory reset</Badge>
                          </div>
                          <details className="rounded-xl border border-slate-200 bg-white p-3">
                            <summary className="cursor-pointer text-xs font-semibold text-slate-700">
                              Phone can&apos;t scan the QR or setup fails?
                            </summary>
                            <div className="mt-3 space-y-3 text-[12px] leading-relaxed text-slate-600">
                              {enrollmentLink && (
                                <div className="flex flex-wrap items-center gap-2">
                                  <a
                                    href={enrollmentLink}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex max-w-full items-center gap-1 break-all text-xs font-semibold text-brand-700 hover:text-brand-800"
                                  >
                                    <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                    Open enrollment link on the phone
                                  </a>
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    icon={Copy}
                                    onClick={() => copyText('Enrollment link', enrollmentLink)}
                                  >
                                    {copied === 'Enrollment link' ? 'Copied' : 'Copy link'}
                                  </Button>
                                </div>
                              )}
                              {qrPayload && (
                                <>
                                  <p>
                                    <span className="font-semibold text-slate-800">
                                      Or scan inside Android Device Policy:
                                    </span>{' '}
                                    install/open <span className="font-semibold">Android Device Policy</span> from
                                    Google Play, choose <span className="font-semibold">Scan QR code</span> (or enter
                                    the code above), and scan this QR.
                                  </p>
                                  <div className="mx-auto w-fit rounded-xl border border-slate-200 bg-white p-2">
                                    <QRCodeSVG
                                      value={qrPayload}
                                      size={132}
                                      level="M"
                                      marginSize={0}
                                      title={`Android Device Policy in-app enrollment QR for ${device.deviceCode}`}
                                    />
                                  </div>
                                </>
                              )}
                              <p>
                                <span className="font-semibold text-slate-800">Still failing?</span> On the phone remove
                                any old <span className="font-semibold">Work profile</span> (Settings → Accounts /
                                Users), turn off app cloner / dual apps, uninstall Android Device Policy, update Google
                                Play services, restart the phone, reinstall Android Device Policy, then click{' '}
                                <span className="font-semibold">Generate new QR</span> here and try again within the
                                hour.
                              </p>
                              <p>Work-profile codes can be retried until they expire.</p>
                              {device.enrollmentTokenName && (
                                <p className="break-all text-[11px] text-slate-400">
                                  Token: <Mono>{device.enrollmentTokenName}</Mono>
                                </p>
                              )}
                            </div>
                          </details>
                        </div>
                      </div>
                    ) : (
                      <div className="grid gap-5 sm:grid-cols-[auto_1fr] sm:items-start">
                        <div className="mx-auto w-fit rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                          <QRCodeSVG
                            value={qrImageValue}
                            size={224}
                            level="M"
                            marginSize={0}
                            title={`Android enrollment QR code for ${device.deviceCode}`}
                          />
                          <p className="mt-2 text-center text-xs font-semibold text-slate-700">
                            Scan in the phone&apos;s first-boot setup
                          </p>
                        </div>
                        <div className="min-w-0 space-y-3">
                          <p className="text-[13px] leading-relaxed text-slate-600">
                            On the <span className="font-semibold">factory-reset</span> phone, tap the welcome screen six
                            times to open QR provisioning, connect to Wi-Fi, and scan this code. The phone enrolls as a
                            fully managed device owned by the shop.
                          </p>
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <Badge tone={qrExpired ? 'red' : 'amber'} dot>
                              {qrExpired ? 'QR expired' : `Expires ${formatDateTime(qrExpiresAt)}`}
                            </Badge>
                            <Badge tone="slate">One-time use</Badge>
                            <Badge tone="slate">Fully managed</Badge>
                          </div>
                          {device.enrollmentTokenName && (
                            <p className="break-all text-[11px] text-slate-400">
                              Token: <Mono>{device.enrollmentTokenName}</Mono>
                            </p>
                          )}
                          <p className="text-[12px] leading-relaxed text-slate-500">
                            After setup finishes, click <span className="font-semibold">Check enrollment</span>. The
                            device stays &quot;Enrollment pending&quot; until Android Enterprise reports it.
                          </p>
                        </div>
                      </div>
                    )
                  ) : (
                    <Alert
                      tone={qrExpired ? 'warning' : 'neutral'}
                      icon={QrCode}
                      title={qrExpired ? 'Enrollment QR expired' : 'Not enrolled yet'}
                    >
                      {qrExpired
                        ? `The previous enrollment code has expired. Click Generate new QR to create a fresh one${
                            enrollMode === 'WORK_PROFILE' ? ' - no factory reset needed' : ''
                          }.`
                        : enrollMode === 'WORK_PROFILE'
                          ? 'Click Create enrollment QR. Then scan the QR with the phone camera and follow the prompts. No factory reset is needed.'
                          : 'Click Create enrollment QR. Then scan it on the factory-reset phone during first-boot setup.'}
                    </Alert>
                  )}

                  {device.enrollmentStatus !== 'ENROLLED' && (
                    <details className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                      <summary className="cursor-pointer text-xs font-semibold text-slate-600">
                        Change enrollment method (currently{' '}
                        {enrollMode === 'FULLY_MANAGED'
                          ? 'Fully managed - factory reset'
                          : 'Work profile - no factory reset'}
                        )
                      </summary>
                      <div className="mt-3 space-y-3">
                        <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Enrollment method">
                          {[
                            {
                              value: 'WORK_PROFILE',
                              title: 'Work profile - no factory reset',
                              description:
                                'For an already-set-up phone. Scan with the phone camera; personal data stays untouched.',
                            },
                            {
                              value: 'FULLY_MANAGED',
                              title: 'Fully managed - factory reset',
                              description:
                                'Whole-phone control for a shop-owned phone. Requires a factory reset first.',
                            },
                          ].map((option) => (
                            <label
                              key={option.value}
                              className={cx(
                                'flex cursor-pointer gap-3 rounded-xl border p-3 transition',
                                enrollMode === option.value
                                  ? 'border-brand-500 bg-white shadow-sm ring-1 ring-brand-500'
                                  : 'border-slate-200 bg-white/60 hover:border-slate-300',
                              )}
                            >
                              <input
                                type="radio"
                                name="enrollment-mode"
                                className="mt-1 h-4 w-4 accent-brand-600"
                                value={option.value}
                                checked={enrollMode === option.value}
                                onChange={() => setEnrollMode(option.value)}
                              />
                              <span>
                                <span className="block text-sm font-semibold text-slate-900">{option.title}</span>
                                <span className="mt-0.5 block text-xs leading-relaxed text-slate-600">
                                  {option.description}
                                </span>
                              </span>
                            </label>
                          ))}
                        </div>
                        {showQr && qrPayload && activeMode !== enrollMode && (
                          <p className="text-xs leading-relaxed text-amber-700">
                            The QR code shown above was created for{' '}
                            {activeMode === 'FULLY_MANAGED'
                              ? 'full device management (factory reset)'
                              : 'work profile'}
                            . Click <span className="font-semibold">Generate new QR</span> to create one for{' '}
                            {enrollMode === 'FULLY_MANAGED' ? 'full device management' : 'work profile'}.
                          </p>
                        )}
                      </div>
                    </details>
                  )}
                </div>
              )}

              {isUnmanaged && (
                <p className="text-sm leading-relaxed text-slate-600">
                  No enrollment steps are available for unmanaged devices.
                </p>
              )}

              {isAndroid && device.enrollmentStatus !== 'ENROLLED' && device.enrollmentStatus === 'PENDING' && !showQr && !qrPayload && (
                <div className="mt-4 flex items-center gap-2 text-xs text-slate-500">
                  <Spinner className="h-3.5 w-3.5 text-brand-600" /> Enrollment pending — the phone has not reported in yet.
                </div>
              )}
            </SectionCard>

            {/* ── Rentals ─────────────────────────────────── */}
            <SectionCard
              title="Rental history"
              description="Every rental recorded for this device."
              icon={ClipboardList}
              bodyClassName="p-0"
              actions={
                <Link to="/rentals" className="text-xs font-semibold text-brand-600 hover:text-brand-700">
                  Rental management
                </Link>
              }
            >
              {device.rentals.length === 0 ? (
                <EmptyState
                  icon={ClipboardList}
                  title="No rentals yet"
                  message={
                    device.availability === 'AVAILABLE' && !archived
                      ? 'This device is available. Create a rental from Rental Management when a customer takes it.'
                      : 'Rental records for this device will appear here.'
                  }
                  className="py-9"
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="min-w-full divide-y divide-slate-200">
                    <thead className="bg-slate-50/80">
                      <tr>
                        <th className="table-head">Reference</th>
                        <th className="table-head">Customer</th>
                        <th className="table-head">Start</th>
                        <th className="table-head">Due</th>
                        <th className="table-head">Returned</th>
                        <th className="table-head">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {device.rentals.map((rental) => (
                        <tr key={rental.id}>
                          <td className="table-cell font-mono text-xs text-slate-700">{rental.referenceNumber}</td>
                          <td className="table-cell">
                            <p className="text-sm text-slate-800">{rental.customerName}</p>
                            {rental.customerContact && <p className="text-xs text-slate-500">{rental.customerContact}</p>}
                          </td>
                          <td className="table-cell text-slate-600">{formatDate(rental.startDate)}</td>
                          <td className={cx('table-cell', isOverdue(rental) ? 'font-semibold text-red-600' : 'text-slate-600')}>
                            {formatDate(rental.expectedReturnDate)}
                          </td>
                          <td className="table-cell text-slate-600">{formatDate(rental.actualReturnDate)}</td>
                          <td className="table-cell">
                            <RentalStatusBadge status={rental.status} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </SectionCard>
          </div>

          {/* ── Sidebar column ───────────────────────────── */}
          <div className="space-y-6">
            <SectionCard title="Device details" icon={Smartphone}>
              <dl className="divide-y divide-slate-100">
                <InfoRow label="Name">{device.name}</InfoRow>
                <InfoRow label="Model">{device.model}</InfoRow>
                <InfoRow label="Android version">{device.androidVersion}</InfoRow>
                <InfoRow label="Serial number">{device.serialNumber ? <Mono>{device.serialNumber}</Mono> : '—'}</InfoRow>
                <InfoRow label="Registered">{formatDateTime(device.createdAt)}</InfoRow>
                <InfoRow label="Last status report">
                  {device.lastStatusReportAt ? (
                    <span title={formatDateTime(device.lastStatusReportAt)}>{timeAgo(device.lastStatusReportAt)}</span>
                  ) : (
                    'Never'
                  )}
                </InfoRow>
                <InfoRow label="Last sync">
                  {device.lastSyncAt ? <span title={formatDateTime(device.lastSyncAt)}>{timeAgo(device.lastSyncAt)}</span> : 'Never'}
                </InfoRow>
                <InfoRow label="Provider device">
                  {device.providerDeviceName ? <Mono className="break-all">{device.providerDeviceName}</Mono> : '—'}
                </InfoRow>
                {device.notes && <InfoRow label="Notes">{device.notes}</InfoRow>}
              </dl>
            </SectionCard>

            <SectionCard
              title="Groups"
              icon={Users}
              actions={
                <Link to="/groups" className="text-xs font-semibold text-brand-600 hover:text-brand-700">
                  Manage groups
                </Link>
              }
            >
              {device.groups.length === 0 ? (
                <p className="flex items-start gap-2 text-sm leading-relaxed text-slate-500">
                  <Layers className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
                  This device is not in any group. Grouping lets you assign one policy to many phones at once.
                </p>
              ) : (
                <ul className="space-y-2">
                  {device.groups.map((group) => (
                    <li key={group.id} className="rounded-xl border border-slate-200 px-3.5 py-2.5">
                      <p className="text-sm font-medium text-slate-800">{group.name}</p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {group.policy ? `Group policy: ${group.policy.name}` : 'No group policy'}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </SectionCard>
          </div>
        </div>
      </div>

      <DeviceFormModal
        open={editOpen}
        onClose={() => setEditOpen(false)}
        device={device}
        onSaved={(updated) => {
          setEditOpen(false);
          setDevice((current) => ({ ...current, ...updated }));
          load({ silent: true });
        }}
      />

      {assignOpen && (
        <AssignPolicyModal
          open={assignOpen}
          onClose={() => setAssignOpen(false)}
          device={device}
          onAssigned={(data) => {
            if (data.device) setDevice(data.device);
            else load({ silent: true });
          }}
        />
      )}

      <ConfirmDialog
        open={unassignOpen}
        onClose={() => setUnassignOpen(false)}
        onConfirm={handleUnassign}
        title="Remove policy assignment?"
        message="This removes the policy assignment in PRMS. A policy already applied on the real phone stays on the device until a different policy is synchronized to it."
        confirmLabel="Remove assignment"
        variant="danger"
        loading={unassigning}
      />

      <ConfirmDialog
        open={retireOpen}
        onClose={() => setRetireOpen(false)}
        onConfirm={handleRetire}
        title={`Retire ${device.deviceCode}?`}
        confirmLabel="Retire device"
        loading={retiring}
      >
        <div className="space-y-3 text-sm leading-relaxed text-slate-600">
          <p>
            The device is removed from active inventory but its record, rental history, and audit log are kept. No
            remote wipe or factory reset is triggered.
          </p>
          <p className="rounded-lg bg-slate-50 px-3 py-2 text-[13px] text-slate-600 ring-1 ring-inset ring-slate-200">
            Any app restrictions previously synchronized to the phone may remain on it. If this is a real rental
            device, reset and re-enroll it before handing it to another customer.
          </p>
        </div>
      </ConfirmDialog>
    </div>
  );
}
