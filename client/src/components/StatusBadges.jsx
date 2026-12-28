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

/** Amber banner shown whenever DEMO provider mode is active. */
export function DemoModeNotice({ provider, className }) {
  if (!provider) return null;
  if (provider.isDemo) {
    return (
      <div
        className={`flex items-start gap-3 rounded-xl border border-violet-200 bg-violet-50 px-4 py-3 text-sm text-violet-950 ${className || ''}`}
      >
        <Badge tone="violet" className="mt-0.5 shrink-0">
          DEMO MODE
        </Badge>
        <p className="text-[13px] leading-relaxed">
          <span className="font-semibold">Simulation only.</span> New devices are registered with the demo
          provider and policy results are marked <span className="font-semibold">Demo simulated</span> — no
          restrictions are applied to any real phone. Activate Android Enterprise in Settings to manage real
          devices.
        </p>
      </div>
    );
  }
  if (!provider.androidConfigured) {
    return (
      <div
        className={`flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900 ${className || ''}`}
      >
        <Badge tone="red" className="mt-0.5 shrink-0">
          NOT CONFIGURED
        </Badge>
        <p className="text-[13px] leading-relaxed">
          <span className="font-semibold">Android Enterprise mode is active, but the provider is not verified.</span>{' '}
          New devices will stay unenrolled and policy syncs will report Not configured until setup is completed in
          Settings.
        </p>
      </div>
    );
  }
  return null;
}
