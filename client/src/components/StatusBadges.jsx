import { Badge } from './ui.jsx';

export const SYNC_STATUS_META = {
  SYNCED: {
    label: 'Applied',
    tone: 'green',
    description: 'Confirmed by the device management provider.',
  },
  PENDING: {
    label: 'Pending sync',
    tone: 'amber',
    description: 'The policy is assigned in PRMS but has not been confirmed on the device yet.',
  },
  FAILED: {
    label: 'Sync failed',
    tone: 'red',
    description: 'The last synchronization attempt failed.',
  },
  NOT_CONFIGURED: {
    label: 'Not configured',
    tone: 'slate',
    description: 'The device cannot receive policies (no provider configured or no policy assigned).',
  },
  DEMO_SIMULATED: {
    label: 'Demo simulated',
    tone: 'violet',
    description: 'SIMULATION ONLY — not applied to a real phone.',
  },
};

export function SyncStatusBadge({ status, className, showIcon = true }) {
  const meta = SYNC_STATUS_META[status] || {
    label: 'No policy',
    tone: 'slate',
    description: 'No policy is assigned to this device.',
  };
  return (
    <Badge
      tone={meta.tone}
      className={className}
      dot={showIcon}
      title={`${meta.label} — ${meta.description}`}
    >
      {meta.label}
    </Badge>
  );
}

export const ENROLLMENT_META = {
  ENROLLED: { label: 'Enrolled', tone: 'green' },
  PENDING: { label: 'Enrollment pending', tone: 'amber' },
  NOT_ENROLLED: { label: 'Not enrolled', tone: 'slate' },
  FAILED: { label: 'Enrollment failed', tone: 'red' },
};

export function EnrollmentBadge({ status, className }) {
  const meta = ENROLLMENT_META[status] || { label: status || 'Unknown', tone: 'slate' };
  return (
    <Badge tone={meta.tone} className={className} dot>
      {meta.label}
    </Badge>
  );
}

export const CONNECTION_META = {
  ONLINE: { label: 'Online', tone: 'green' },
  OFFLINE: { label: 'Offline', tone: 'red' },
  UNKNOWN: { label: 'Unknown', tone: 'slate' },
};

export function ConnectionBadge({ status, className }) {
  const meta = CONNECTION_META[status] || { label: 'Unknown', tone: 'slate' };
  return (
    <Badge tone={meta.tone} className={className} dot>
      {meta.label}
    </Badge>
  );
}

export const AVAILABILITY_META = {
  AVAILABLE: { label: 'Available', tone: 'green' },
  RENTED: { label: 'Rented', tone: 'blue' },
  MAINTENANCE: { label: 'Maintenance', tone: 'amber' },
};

export function AvailabilityBadge({ status, className }) {
  const meta = AVAILABILITY_META[status] || { label: status || 'Unknown', tone: 'slate' };
  return (
    <Badge tone={meta.tone} className={className} dot>
      {meta.label}
    </Badge>
  );
}

export const RENTAL_STATUS_META = {
  RENTED: { label: 'Rented', tone: 'blue' },
  RETURNED: { label: 'Returned', tone: 'green' },
  AVAILABLE: { label: 'Closed', tone: 'slate' },
  MAINTENANCE: { label: 'Maintenance', tone: 'amber' },
};

export function RentalStatusBadge({ status, className }) {
  const meta = RENTAL_STATUS_META[status] || { label: status || 'Unknown', tone: 'slate' };
  return (
    <Badge tone={meta.tone} className={className} dot>
      {meta.label}
    </Badge>
  );
}

export const PROVIDER_META = {
  DEMO: { label: 'DEMO', tone: 'violet', long: 'Demo provider — simulation only' },
  ANDROID_MANAGEMENT: { label: 'Android Enterprise', tone: 'indigo', long: 'Managed with Android Management API' },
  UNMANAGED: { label: 'Unmanaged', tone: 'slate', long: 'No device management provider' },
};

export function ProviderBadge({ provider, className, long = false }) {
  const meta = PROVIDER_META[provider] || PROVIDER_META.UNMANAGED;
  return (
    <Badge tone={meta.tone} className={className} title={meta.long}>
      {long ? meta.long : meta.label}
    </Badge>
  );
}

/**
 * Shown on the dashboard/devices pages until the Android Enterprise provider is
 * connected to Google. PRMS only manages real devices through Android
 * Enterprise, so an unconfigured server cannot enroll or restrict phones yet.
 */
export function SetupPendingNotice({ provider, className }) {
  if (!provider) return null;
  if (!provider.androidConfigured) {
    return (
      <div
        className={`flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950 ${className || ''}`}
      >
        <Badge tone="amber" className="mt-0.5 shrink-0">
          SETUP REQUIRED
        </Badge>
        <p className="text-[13px] leading-relaxed">
          <span className="font-semibold">Android Enterprise is not connected yet.</span> New devices stay
          unenrolled and policy syncs report Not configured until you save your Google service-account key and bind
          an enterprise in Settings. No simulated results are ever shown.
        </p>
      </div>
    );
  }
  return null;
}
