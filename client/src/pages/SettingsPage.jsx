import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  BadgeCheck,
  Building2,
  CheckCircle2,
  Cloud,
  ExternalLink,
  FlaskConical,
  KeyRound,
  Link2,
  Lock,
  Plus,
  RefreshCw,
  Save,
  ShieldCheck,
  Smartphone,
  Store,
  User,
  X,
} from 'lucide-react';
import { api, errorMessage, fieldError } from '../lib/api.js';
import {
  cx,
  formatDateTime,
  isValidPackageName,
  timeAgo,
} from '../lib/format.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import {
  Alert,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  ErrorBlock,
  Field,
  InfoRow,
  Input,
  PageHeader,
  SectionCard,
  Skeleton,
  Textarea,
  Toggle,
} from '../components/ui.jsx';

const TABS = [
  { key: 'account', label: 'Account', icon: User },
  { key: 'shop', label: 'Shop & defaults', icon: Store },
  { key: 'provider', label: 'Device provider', icon: Cloud },
  { key: 'security', label: 'Security', icon: ShieldCheck },
];

function SettingsSkeleton() {
  return (
    <div>
      <Skeleton className="mb-2 h-8 w-48" />
      <Skeleton className="mb-6 h-4 w-96" />
      <Skeleton className="mb-6 h-12 w-full max-w-xl rounded-xl" />
      <div className="grid gap-6 lg:grid-cols-2">
        <Skeleton className="h-72 rounded-2xl" />
        <Skeleton className="h-72 rounded-2xl" />
      </div>
    </div>
  );
}

// ── Account ──────────────────────────────────────────────────

function AccountTab({ bundle, reload }) {
  const toast = useToast();
  const { refreshSession } = useAuth();

  const [profile, setProfile] = useState({ name: '', email: '' });
  const [profileErrors, setProfileErrors] = useState({});
  const [profileError, setProfileError] = useState(null);
  const [savingProfile, setSavingProfile] = useState(false);

  const [passwords, setPasswords] = useState({ current: '', next: '', confirm: '' });
  const [passwordErrors, setPasswordErrors] = useState({});
  const [passwordError, setPasswordError] = useState(null);
  const [savingPassword, setSavingPassword] = useState(false);

  useEffect(() => {
    setProfile({ name: bundle.profile.name || '', email: bundle.profile.email || '' });
  }, [bundle.profile.name, bundle.profile.email]);

  const saveProfile = async (event) => {
    event.preventDefault();
    if (savingProfile) return;
    setProfileError(null);
    const errors = {};
    if (profile.name.trim().length < 2) errors.name = 'Name must be at least 2 characters.';
    if (!/^\S+@\S+\.\S+$/.test(profile.email.trim())) errors.email = 'Enter a valid email address.';
    setProfileErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setSavingProfile(true);
    try {
      await api.put('/settings/profile', { name: profile.name.trim(), email: profile.email.trim() });
      toast.success('Profile updated.');
      await reload();
      await refreshSession();
    } catch (err) {
      setProfileError(errorMessage(err, 'Could not update your profile.'));
      setProfileErrors({ name: fieldError(err, 'name'), email: fieldError(err, 'email') });
    } finally {
      setSavingProfile(false);
    }
  };

  const rules = useMemo(() => {
    const next = passwords.next;
    return [
      { label: 'At least 10 characters', ok: next.length >= 10 },
      { label: 'One uppercase letter', ok: /[A-Z]/.test(next) },
      { label: 'One lowercase letter', ok: /[a-z]/.test(next) },
      { label: 'One number', ok: /[0-9]/.test(next) },
      { label: 'Passwords match', ok: next.length > 0 && next === passwords.confirm },
    ];
  }, [passwords.next, passwords.confirm]);

  const savePassword = async (event) => {
    event.preventDefault();
    if (savingPassword) return;
    setPasswordError(null);
    const errors = {};
    if (!passwords.current) errors.currentPassword = 'Enter your current password.';
    if (passwords.next.length < 10) errors.newPassword = 'Use at least 10 characters.';
    else if (!/[A-Z]/.test(passwords.next) || !/[a-z]/.test(passwords.next) || !/[0-9]/.test(passwords.next)) {
      errors.newPassword = 'Include uppercase, lowercase, and a number.';
    }
    if (passwords.next !== passwords.confirm) errors.confirmPassword = 'Passwords do not match.';
    setPasswordErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setSavingPassword(true);
    try {
      const response = await api.put('/settings/password', {
        currentPassword: passwords.current,
        newPassword: passwords.next,
        confirmPassword: passwords.confirm,
      });
      toast.success(response.data.message || 'Password changed. Other sessions were signed out.');
      setPasswords({ current: '', next: '', confirm: '' });
      await reload();
    } catch (err) {
      setPasswordError(errorMessage(err, 'Could not change your password.'));
      setPasswordErrors({
        currentPassword: fieldError(err, 'currentPassword'),
        newPassword: fieldError(err, 'newPassword'),
        confirmPassword: fieldError(err, 'confirmPassword'),
      });
    } finally {
      setSavingPassword(false);
    }
  };

  return (
    <div className="grid items-start gap-6 lg:grid-cols-2">
      <SectionCard title="Administrator profile" description="Your name and sign-in email." icon={User}>
        <form onSubmit={saveProfile} noValidate className="space-y-4">
          {profileError && <Alert tone="danger">{profileError}</Alert>}
          <Field label="Full name" htmlFor="profile-name" required error={profileErrors.name}>
            <Input
              id="profile-name"
              value={profile.name}
              onChange={(event) => {
                setProfile((current) => ({ ...current, name: event.target.value }));
                setProfileErrors((current) => ({ ...current, name: undefined }));
              }}
              error={profileErrors.name}
              disabled={savingProfile}
              autoComplete="name"
            />
          </Field>
          <Field label="Email address" htmlFor="profile-email" required error={profileErrors.email}>
            <Input
              id="profile-email"
              type="email"
              value={profile.email}
              onChange={(event) => {
                setProfile((current) => ({ ...current, email: event.target.value }));
                setProfileErrors((current) => ({ ...current, email: undefined }));
              }}
              error={profileErrors.email}
              disabled={savingProfile}
              autoComplete="email"
            />
          </Field>
          <div className="flex justify-end">
            <Button type="submit" icon={Save} loading={savingProfile}>
              Save profile
            </Button>
          </div>
        </form>
      </SectionCard>

      <SectionCard title="Change password" description="Changing your password signs out every other session." icon={KeyRound}>
        <form onSubmit={savePassword} noValidate className="space-y-4">
          {passwordError && <Alert tone="danger">{passwordError}</Alert>}
          <Field label="Current password" htmlFor="pw-current" required error={passwordErrors.currentPassword}>
            <Input
              id="pw-current"
              type="password"
              autoComplete="current-password"
              value={passwords.current}
              onChange={(event) => {
                setPasswords((current) => ({ ...current, current: event.target.value }));
                setPasswordErrors((current) => ({ ...current, currentPassword: undefined }));
              }}
              error={passwordErrors.currentPassword}
              disabled={savingPassword}
            />
          </Field>
          <Field label="New password" htmlFor="pw-new" required error={passwordErrors.newPassword}>
            <Input
              id="pw-new"
              type="password"
              autoComplete="new-password"
              value={passwords.next}
              onChange={(event) => {
                setPasswords((current) => ({ ...current, next: event.target.value }));
                setPasswordErrors((current) => ({ ...current, newPassword: undefined }));
              }}
              error={passwordErrors.newPassword}
              disabled={savingPassword}
            />
          </Field>
          <Field label="Confirm new password" htmlFor="pw-confirm" required error={passwordErrors.confirmPassword}>
            <Input
              id="pw-confirm"
              type="password"
              autoComplete="new-password"
              value={passwords.confirm}
              onChange={(event) => {
                setPasswords((current) => ({ ...current, confirm: event.target.value }));
                setPasswordErrors((current) => ({ ...current, confirmPassword: undefined }));
              }}
              error={passwordErrors.confirmPassword}
              disabled={savingPassword}
            />
          </Field>

          <ul className="grid gap-1.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3 sm:grid-cols-2">
            {rules.map((rule) => (
              <li
                key={rule.label}
                className={cx('flex items-center gap-1.5 text-xs', rule.ok ? 'font-medium text-emerald-700' : 'text-slate-500')}
              >
                <CheckCircle2 className={cx('h-3.5 w-3.5', rule.ok ? 'text-emerald-500' : 'text-slate-300')} aria-hidden="true" />
                {rule.label}
              </li>
            ))}
          </ul>

          <div className="flex justify-end">
            <Button type="submit" icon={Lock} loading={savingPassword}>
              Change password
            </Button>
          </div>
        </form>
      </SectionCard>
    </div>
  );
}

// ── Shop & defaults ──────────────────────────────────────────

function ShopTab({ bundle, reload }) {
  const toast = useToast();
  const [shop, setShop] = useState({ name: '', address: '', phone: '', email: '' });
  const [shopErrors, setShopErrors] = useState({});
  const [shopError, setShopError] = useState(null);
  const [savingShop, setSavingShop] = useState(false);

  const [strict, setStrict] = useState(true);
  const [packages, setPackages] = useState([]);
  const [newPackage, setNewPackage] = useState('');
  const [packageError, setPackageError] = useState(null);
  const [savingDefaults, setSavingDefaults] = useState(false);

  useEffect(() => {
    setShop({
      name: bundle.shop.name || '',
      address: bundle.shop.address || '',
      phone: bundle.shop.phone || '',
      email: bundle.shop.email || '',
    });
  }, [bundle.shop.name, bundle.shop.address, bundle.shop.phone, bundle.shop.email]);

  useEffect(() => {
    setStrict(Boolean(bundle.restrictionDefaults.defaultStrictAllowlist));
    setPackages([...(bundle.restrictionDefaults.defaultBlockedPackages || [])]);
  }, [bundle.restrictionDefaults.defaultStrictAllowlist, bundle.restrictionDefaults.defaultBlockedPackages]);

  const saveShop = async (event) => {
    event.preventDefault();
    if (savingShop) return;
    setShopError(null);
    const errors = {};
    if (shop.name.trim().length < 2) errors.name = 'Shop name must be at least 2 characters.';
    if (shop.email.trim() && !/^\S+@\S+\.\S+$/.test(shop.email.trim())) errors.email = 'Enter a valid email address or leave blank.';
    setShopErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setSavingShop(true);
    try {
      await api.put('/settings/shop', {
        name: shop.name.trim(),
        address: shop.address.trim() || null,
        phone: shop.phone.trim() || null,
        email: shop.email.trim() || undefined,
      });
      toast.success('Shop information saved.');
      await reload();
    } catch (err) {
      setShopError(errorMessage(err, 'Could not save shop information.'));
      setShopErrors({ name: fieldError(err, 'name'), email: fieldError(err, 'email'), phone: fieldError(err, 'phone'), address: fieldError(err, 'address') });
    } finally {
      setSavingShop(false);
    }
  };

  const addPackage = () => {
    setPackageError(null);
    const value = newPackage.trim();
    if (!isValidPackageName(value)) {
      setPackageError('Enter a valid Android package name, for example com.roblox.client.');
      return;
    }
    if (packages.some((item) => item.toLowerCase() === value.toLowerCase())) {
      setPackageError('That package is already in the default block list.');
      return;
    }
    if (packages.length >= 50) {
      setPackageError('At most 50 default blocked packages are allowed.');
      return;
    }
    setPackages((current) => [...current, value]);
    setNewPackage('');
  };

  const saveDefaults = async (event) => {
    event.preventDefault();
    if (savingDefaults) return;
    setSavingDefaults(true);
    try {
      const response = await api.put('/settings/restrictions', {
        defaultStrictAllowlist: strict,
        defaultBlockedPackages: packages,
      });
      toast.success(response.data.message || 'Default restriction settings saved.');
      await reload();
    } catch (err) {
      toast.error(errorMessage(err, 'Could not save default restriction settings.'));
    } finally {
      setSavingDefaults(false);
    }
  };

  return (
    <div className="grid items-start gap-6 lg:grid-cols-2">
      <SectionCard title="Shop information" description="Shown on the dashboard and used internally to identify your business." icon={Building2}>
        <form onSubmit={saveShop} noValidate className="space-y-4">
          {shopError && <Alert tone="danger">{shopError}</Alert>}
          <Field label="Shop name" htmlFor="shop-name" required error={shopErrors.name}>
            <Input
              id="shop-name"
              value={shop.name}
              onChange={(event) => {
                setShop((current) => ({ ...current, name: event.target.value }));
                setShopErrors((current) => ({ ...current, name: undefined }));
              }}
              error={shopErrors.name}
              disabled={savingShop}
            />
          </Field>
          <Field label="Address" htmlFor="shop-address" optional error={shopErrors.address}>
            <Textarea
              id="shop-address"
              rows={2}
              value={shop.address}
              onChange={(event) => setShop((current) => ({ ...current, address: event.target.value }))}
              placeholder="Street, city, province"
              error={shopErrors.address}
              disabled={savingShop}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Phone" htmlFor="shop-phone" optional error={shopErrors.phone}>
              <Input
                id="shop-phone"
                value={shop.phone}
                onChange={(event) => setShop((current) => ({ ...current, phone: event.target.value }))}
                placeholder="0917 000 0000"
                error={shopErrors.phone}
                disabled={savingShop}
              />
            </Field>
            <Field label="Email" htmlFor="shop-email" optional error={shopErrors.email}>
              <Input
                id="shop-email"
                type="email"
                value={shop.email}
                onChange={(event) => setShop((current) => ({ ...current, email: event.target.value }))}
                placeholder="shop@example.com"
                error={shopErrors.email}
                disabled={savingShop}
              />
            </Field>
          </div>
          <div className="flex justify-end">
            <Button type="submit" icon={Save} loading={savingShop}>
              Save shop info
            </Button>
          </div>
        </form>
      </SectionCard>

      <SectionCard
        title="Defaults for new policies"
        description="Pre-fills the new-policy editor. Existing policies are not changed."
        icon={ShieldCheck}
      >
        <form onSubmit={saveDefaults} className="space-y-5">
          <Toggle
            label="Start new policies as strict allowlists"
            description="Only apps marked Allowed can be used on managed devices; every other app is blocked."
            checked={strict}
            onChange={setStrict}
          />

          <div>
            <p className="text-sm font-medium text-slate-700">Apps blocked by default</p>
            <p className="mt-0.5 text-xs leading-relaxed text-slate-500">
              These packages are pre-added as Blocked when a new policy is created.
            </p>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {packages.length === 0 ? (
                <p className="text-xs text-slate-400">No default blocked packages.</p>
              ) : (
                packages.map((pkg) => (
                  <span
                    key={pkg}
                    className="inline-flex items-center gap-1.5 rounded-full border border-red-200 bg-red-50 py-1 pl-3 pr-1.5 font-mono text-xs text-red-800"
                  >
                    {pkg}
                    <button
                      type="button"
                      onClick={() => setPackages((current) => current.filter((item) => item !== pkg))}
                      className="rounded-full p-0.5 transition hover:bg-red-100 hover:text-red-900"
                      aria-label={`Remove ${pkg} from default blocked packages`}
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </span>
                ))
              )}
            </div>
            <div className="mt-3 flex flex-col gap-2 sm:flex-row">
              <Input
                value={newPackage}
                onChange={(event) => {
                  setNewPackage(event.target.value);
                  setPackageError(null);
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    addPackage();
                  }
                }}
                placeholder="com.example.game"
                className="font-mono !text-xs"
                error={packageError}
                aria-label="Add default blocked package"
                spellCheck={false}
                disabled={savingDefaults}
              />
              <Button variant="secondary" icon={Plus} onClick={addPackage} disabled={savingDefaults} className="sm:shrink-0">
                Add package
              </Button>
            </div>
            {packageError && (
              <p className="mt-1.5 text-xs font-medium text-red-600" role="alert">
                {packageError}
              </p>
            )}
          </div>

          <div className="flex justify-end">
            <Button type="submit" icon={Save} loading={savingDefaults}>
              Save defaults
            </Button>
          </div>
        </form>
      </SectionCard>
    </div>
  );
}

// ── Device provider ──────────────────────────────────────────

function ProviderOption({ active, icon: Icon, iconClass, name, badge, description, bullets, configured, onActivate, activating, disabled, disabledReason }) {
  return (
    <Card className={cx('flex flex-col overflow-hidden', active && 'border-brand-300 ring-2 ring-brand-500/20')}>
      <div className="flex flex-1 flex-col gap-3 p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <span className={cx('flex h-10 w-10 shrink-0 items-center justify-center rounded-xl', iconClass)}>
              <Icon className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h3 className="text-base font-semibold text-slate-900">{name}</h3>
              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                {badge}
                {active && (
                  <Badge tone="green" icon={CheckCircle2}>
                    Active for new devices
                  </Badge>
                )}
              </div>
            </div>
          </div>
        </div>
        <p className="text-[13px] leading-relaxed text-slate-600">{description}</p>
        <ul className="space-y-1.5 text-xs leading-relaxed text-slate-600">
          {bullets.map((bullet) => (
            <li key={bullet} className="flex items-start gap-2">
              <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-slate-400" aria-hidden="true" />
              {bullet}
            </li>
          ))}
        </ul>
      </div>
      <div className="flex flex-col gap-2 border-t border-slate-100 bg-slate-50/70 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
        <span className="text-[11px] text-slate-500">
          {active ? 'New devices use this provider.' : disabledReason || (configured ? 'Ready to activate.' : 'Not ready yet.')}
        </span>
        <Button
          size="sm"
          variant={active ? 'secondary' : 'primary'}
          disabled={active || disabled}
          loading={activating}
          onClick={onActivate}
          className="sm:shrink-0"
        >
          {active ? 'Currently active' : 'Activate for new devices'}
        </Button>
      </div>
    </Card>
  );
}

function ProviderTab({ bundle, reload, initialToken }) {
  const toast = useToast();
  const { refreshSession } = useAuth();
  const android = bundle.provider.android;

  const [serviceAccountJson, setServiceAccountJson] = useState('');
  const [projectId, setProjectId] = useState(android.projectId || '');
  const [enterpriseName, setEnterpriseName] = useState(android.enterpriseName || '');
  const [callbackUrl, setCallbackUrl] = useState(android.callbackUrl || '');
  const [configErrors, setConfigErrors] = useState({});
  const [configError, setConfigError] = useState(null);
  const [savingConfig, setSavingConfig] = useState(false);
  const [verifying, setVerifying] = useState(false);

  const [activating, setActivating] = useState(null);
  const [confirmDemoOpen, setConfirmDemoOpen] = useState(false);

  const [signupStarting, setSignupStarting] = useState(false);
  const [signup, setSignup] = useState(android.pendingSignup || null);
  const [signupToken, setSignupToken] = useState(initialToken || '');
  const [displayName, setDisplayName] = useState(bundle.shop?.name || 'Phone Rental Shop');
  const [completing, setCompleting] = useState(false);
  const [signupError, setSignupError] = useState(null);
  const [signupMessage, setSignupMessage] = useState(
    initialToken
      ? 'Google redirected back with an enterprise token. Confirm the display name and complete the binding below.'
      : null,
  );

  useEffect(() => {
    setProjectId(android.projectId || '');
    setEnterpriseName(android.enterpriseName || '');
    setCallbackUrl(android.callbackUrl || '');
  }, [android.projectId, android.enterpriseName, android.callbackUrl]);

  const syncSession = async () => {
    await reload();
    await refreshSession();
  };

  const saveConfig = async (event) => {
    event.preventDefault();
    if (savingConfig) return;
    setConfigError(null);
    setConfigErrors({});
    setSavingConfig(true);
    try {
      const payload = {
        projectId: projectId.trim() || null,
        enterpriseName: enterpriseName.trim() || null,
        callbackUrl: callbackUrl.trim() || null,
      };
      if (serviceAccountJson.trim()) payload.serviceAccountJson = serviceAccountJson.trim();
      const response = await api.put('/settings/provider/android', payload);
      setServiceAccountJson('');
      if (response.data.verified) {
        toast.success(response.data.message || 'Saved and verified with the Android Management API.');
      } else if (response.data.verificationError) {
        toast.warning(`Saved, but verification failed: ${response.data.verificationError}`, { duration: 9000 });
      } else {
        toast.info(response.data.message || 'Configuration saved.');
      }
      await syncSession();
    } catch (err) {
      setConfigError(errorMessage(err, 'Could not save provider configuration.'));
      setConfigErrors({
        serviceAccountJson: fieldError(err, 'serviceAccountJson'),
        projectId: fieldError(err, 'projectId'),
        enterpriseName: fieldError(err, 'enterpriseName'),
        callbackUrl: fieldError(err, 'callbackUrl'),
      });
    } finally {
      setSavingConfig(false);
    }
  };

  const verifyConnection = async () => {
    setVerifying(true);
    try {
      const response = await api.post('/settings/provider/android/verify', {});
      toast.success(response.data.message || 'Connected to the Android Management API.');
      await syncSession();
    } catch (err) {
      toast.error(errorMessage(err, 'Could not verify the Android Enterprise connection.'));
      await syncSession();
    } finally {
      setVerifying(false);
    }
  };

  const activateProvider = async (providerKey) => {
    setActivating(providerKey);
    try {
      const response = await api.put('/settings/provider/active', { provider: providerKey });
      toast.success(response.data.message || 'Provider mode updated.');
      setConfirmDemoOpen(false);
      await syncSession();
    } catch (err) {
      toast.error(errorMessage(err, 'Could not change the provider mode.'));
    } finally {
      setActivating(null);
    }
  };

  const startSignup = async () => {
    setSignupStarting(true);
    setSignupError(null);
    setSignupMessage(null);
    try {
      const response = await api.post('/settings/provider/android/signup', {
        callbackUrl: callbackUrl.trim() || null,
      });
      setSignup({
        url: response.data.url,
        callbackUrl: response.data.callbackUrl,
        signupUrlName: response.data.signupUrlName,
      });
      setSignupMessage(response.data.message);
      window.open(response.data.url, '_blank', 'noopener,noreferrer');
      await syncSession();
    } catch (err) {
      setSignupError(errorMessage(err, 'Could not start the Google sign-up flow.'));
    } finally {
      setSignupStarting(false);
    }
  };

  const completeSignup = async (event) => {
    event.preventDefault();
    if (completing) return;
    setSignupError(null);
    if (!signupToken.trim()) {
      setSignupError('Paste the enterprise token from the Google redirect URL, or paste the full redirect URL.');
      return;
    }
    // Accept either the raw token or the whole redirect URL (…?enterpriseToken=…).
    let tokenValue = signupToken.trim();
    if (tokenValue.includes('enterpriseToken=')) {
      try {
        const parsed = new URL(tokenValue);
        tokenValue = parsed.searchParams.get('enterpriseToken') || tokenValue;
      } catch {
        const match = /[?&]enterpriseToken=([^&]+)/.exec(tokenValue);
        if (match) tokenValue = decodeURIComponent(match[1]);
      }
    }

    setCompleting(true);
    try {
      const response = await api.post('/settings/provider/android/complete-signup', {
        enterpriseToken: tokenValue,
        enterpriseDisplayName: displayName.trim() || null,
      });
      toast.success(response.data.message || 'Enterprise bound.');
      setSignup(null);
      setSignupToken('');
      await syncSession();
    } catch (err) {
      setSignupError(errorMessage(err, 'Could not bind the enterprise.'));
    } finally {
      setCompleting(false);
    }
  };

  const activeProvider = bundle.provider.activeProvider;
  const configured = android.configured;

  return (
    <div className="space-y-6">
      {android.lastError && (
        <Alert tone="danger" icon={AlertTriangle} title="Last Android Enterprise request failed">
          {android.lastError}
        </Alert>
      )}

      <section aria-labelledby="provider-mode-heading">
        <div className="mb-3">
          <h2 id="provider-mode-heading" className="text-base font-semibold text-slate-900">
            Provider mode for new devices
          </h2>
          <p className="mt-0.5 text-sm text-slate-500">
            Every device keeps the provider it was registered with. Switching mode only affects devices registered from
            now on.
          </p>
        </div>
        <div className="grid items-stretch gap-4 lg:grid-cols-2">
          <ProviderOption
            active={activeProvider === 'DEMO'}
            icon={FlaskConical}
            iconClass="bg-violet-50 text-violet-600"
            name="Demo provider"
            badge={<Badge tone="violet">SIMULATION ONLY</Badge>}
            description="Demonstrates the full workflow without Google approval or real phones. Enrollment and policy syncs are simulated locally and clearly labelled Demo simulated."
            bullets={[
              'New devices are marked DEMO and never contact a real phone.',
              'Sync results show “Demo simulated”, never “Applied”.',
              'Useful for staff training, testing, and demos.',
            ]}
            configured
            activating={activating === 'DEMO'}
            disabled={activeProvider === 'DEMO'}
            onActivate={() => setConfirmDemoOpen(true)}
          />
          <ProviderOption
            active={activeProvider === 'ANDROID_MANAGEMENT'}
            icon={Smartphone}
            iconClass="bg-indigo-50 text-indigo-600"
            name="Android Enterprise"
            badge={<Badge tone="indigo">Android Management API</Badge>}
            description="Manages real, shop-owned Android phones through Google's Android Management API. Policy results are marked Applied only after the phone confirms the policy version."
            bullets={[
              'Requires a Google Cloud project, service account, and bound enterprise.',
              'Phones must be factory-reset, Google-certified, and enrolled as fully managed.',
              'Google controls eligibility, production access, and quotas.',
            ]}
            configured={configured}
            activating={activating === 'ANDROID_MANAGEMENT'}
            disabled={activeProvider === 'ANDROID_MANAGEMENT' || !configured}
            disabledReason={
              configured
                ? undefined
                : 'Finish and verify the Android Enterprise setup below before activating.'
            }
            onActivate={() => activateProvider('ANDROID_MANAGEMENT')}
          />
        </div>
      </section>

      <SectionCard
        title="Android Enterprise connection"
        description="Credentials are encrypted at rest (AES-256-GCM). A stored service-account key is never sent back to the browser."
        icon={Cloud}
        actions={
          <>
            <Badge tone={configured ? 'green' : 'amber'} dot>
              {configured ? 'Configured' : 'Not configured'}
            </Badge>
            <Button variant="secondary" size="sm" icon={RefreshCw} loading={verifying} onClick={verifyConnection} disabled={!configured || savingConfig}>
              Verify connection
            </Button>
          </>
        }
      >
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
          {/* Status */}
          <div className="space-y-4">
            <dl className="divide-y divide-slate-100">
              <InfoRow label="Google Cloud project">{android.projectId ? <span className="font-mono text-xs">{android.projectId}</span> : 'Not set'}</InfoRow>
              <InfoRow label="Enterprise">
                {android.enterpriseName ? <span className="font-mono text-xs break-all">{android.enterpriseName}</span> : 'Not bound yet'}
              </InfoRow>
              <InfoRow label="Service account">
                {android.hasCredentials ? (
                  <span className="break-all">{android.credentialEmail || 'Stored (email unavailable)'}</span>
                ) : (
                  'No key stored'
                )}
              </InfoRow>
              <InfoRow label="Last verified">
                {android.lastVerifiedAt ? (
                  <span title={formatDateTime(android.lastVerifiedAt)}>{timeAgo(android.lastVerifiedAt)}</span>
                ) : (
                  'Never'
                )}
              </InfoRow>
              <InfoRow label="Sign-up callback">
                {android.callbackUrl ? <span className="break-all font-mono text-[11.5px]">{android.callbackUrl}</span> : `Suggested: ${android.callbackUrlSuggestion}`}
              </InfoRow>
            </dl>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <p className="flex items-center gap-2 text-sm font-semibold text-slate-800">
                <BadgeCheck className="h-4 w-4 text-brand-600" aria-hidden="true" /> Google requirements and approval
              </p>
              <ul className="mt-2 space-y-1.5 text-xs leading-relaxed text-slate-600">
                <li>• A Google Cloud project with the <span className="font-semibold">Android Management API</span> enabled.</li>
                <li>
                  • A service account with the <span className="font-semibold">Android Management User</span> role and a
                  downloaded JSON key.
                </li>
                <li>• A customer-managed enterprise created through Google's sign-up flow (below).</li>
                <li>• Shop-owned, Google-certified phones, factory reset and enrolled as fully managed devices.</li>
                <li>
                  • Eligibility, production access, and API quotas are controlled by Google. PRMS cannot bypass
                  enrollment, approval, or device-owner protections.
                </li>
              </ul>
              <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
                Full setup guide: <span className="font-mono">docs/ANDROID_ENTERPRISE.md</span> in the project repository.
              </p>
            </div>
          </div>

          {/* Configuration form */}
          <form onSubmit={saveConfig} noValidate className="space-y-4">
            {configError && <Alert tone="danger">{configError}</Alert>}
            <Field
              label="Service-account JSON key"
              htmlFor="android-sa"
              optional={android.hasCredentials}
              error={configErrors.serviceAccountJson}
              hint={
                android.hasCredentials
                  ? 'A key is already stored. Leave blank to keep it, or paste a new key to replace it.'
                  : 'Paste the complete JSON key downloaded from Google Cloud (IAM → Service Accounts → Keys).'
              }
            >
              <Textarea
                id="android-sa"
                rows={4}
                value={serviceAccountJson}
                onChange={(event) => setServiceAccountJson(event.target.value)}
                placeholder={
                  android.hasCredentials
                    ? '•••••••• stored key hidden — paste a new JSON key to replace it'
                    : '{ "type": "service_account", "project_id": "…", "private_key": "-----BEGIN PRIVATE KEY-----…" }'
                }
                className="font-mono !text-[11.5px]"
                error={configErrors.serviceAccountJson}
                spellCheck={false}
                autoComplete="off"
                disabled={savingConfig}
              />
            </Field>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Google Cloud project ID" htmlFor="android-project" optional error={configErrors.projectId}>
                <Input
                  id="android-project"
                  value={projectId}
                  onChange={(event) => setProjectId(event.target.value)}
                  placeholder="my-shop-project"
                  className="font-mono !text-xs"
                  error={configErrors.projectId}
                  disabled={savingConfig}
                  autoComplete="off"
                />
              </Field>
              <Field
                label="Enterprise name"
                htmlFor="android-enterprise"
                optional
                error={configErrors.enterpriseName}
                hint="Filled automatically after sign-up, or enter enterprises/LC… manually."
              >
                <Input
                  id="android-enterprise"
                  value={enterpriseName}
                  onChange={(event) => setEnterpriseName(event.target.value)}
                  placeholder="enterprises/LC0123456"
                  className="font-mono !text-xs"
                  error={configErrors.enterpriseName}
                  disabled={savingConfig}
                  autoComplete="off"
                />
              </Field>
              <Field
                label="Sign-up callback URL"
                htmlFor="android-callback"
                optional
                error={configErrors.callbackUrl}
                className="sm:col-span-2"
                hint="Where Google returns after sign-up. Must be HTTPS, except localhost HTTP for local testing."
              >
                <Input
                  id="android-callback"
                  value={callbackUrl}
                  onChange={(event) => setCallbackUrl(event.target.value)}
                  placeholder={android.callbackUrlSuggestion}
                  error={configErrors.callbackUrl}
                  disabled={savingConfig}
                  autoComplete="off"
                />
              </Field>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-[11px] leading-relaxed text-slate-500">
                Saving checks the credentials against the Android Management API when both a key and enterprise name are
                present.
              </p>
              <Button type="submit" icon={Save} loading={savingConfig}>
                Save &amp; verify
              </Button>
            </div>
          </form>
        </div>
      </SectionCard>

      <SectionCard
        title="Bind an enterprise with Google sign-up"
        description="Creates the customer-managed Android Enterprise for your shop. Google sign-up must be completed in a browser by an administrator."
        icon={Link2}
      >
        <div className="grid gap-6 lg:grid-cols-2">
          <ol className="space-y-3 text-[13px] leading-relaxed text-slate-600">
            <li className="flex gap-3">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-900 text-[11px] font-bold text-white">1</span>
              <span>
                Save a valid service-account key above. The project ID is read from the key when present.
              </span>
            </li>
            <li className="flex gap-3">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-900 text-[11px] font-bold text-white">2</span>
              <span>
                Click <span className="font-semibold">Start Google sign-up</span>. A new tab opens Google's sign-up page.
              </span>
            </li>
            <li className="flex gap-3">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-900 text-[11px] font-bold text-white">3</span>
              <span>
                Complete the wizard with the shop's Google account. Google then redirects to your callback URL with{' '}
                <span className="font-mono text-xs">?enterpriseToken=…</span> in the address bar.
              </span>
            </li>
            <li className="flex gap-3">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-900 text-[11px] font-bold text-white">4</span>
              <span>
                Copy the token (or the whole redirect URL) into the form on the right and click{' '}
                <span className="font-semibold">Complete binding</span>. PRMS then stores the enterprise name and verifies
                it.
              </span>
            </li>
          </ol>

          <div className="space-y-4">
            {signupError && <Alert tone="danger">{signupError}</Alert>}
            {signupMessage && !signupError && <Alert tone="info">{signupMessage}</Alert>}

            {signup ? (
              <div className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-4 text-[13px] leading-relaxed text-indigo-950">
                <p className="font-semibold">Sign-up in progress</p>
                <p className="mt-1">
                  Finish the wizard in the Google tab, then copy the <span className="font-mono text-xs">enterpriseToken</span>{' '}
                  from the redirect URL.
                </p>
                <a
                  href={signup.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-2 inline-flex items-center gap-1.5 font-semibold text-indigo-700 underline underline-offset-2 hover:text-indigo-900"
                >
                  Open Google sign-up page <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
                <p className="mt-2 break-all text-[11px] text-indigo-800/80">
                  Callback URL: <span className="font-mono">{signup.callbackUrl}</span>
                </p>
              </div>
            ) : (
              <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-[13px] leading-relaxed text-slate-600">
                  {android.hasCredentials
                    ? 'Start the Google sign-up flow to create or link an enterprise.'
                    : 'Save a service-account key first to enable Google sign-up.'}
                </p>
                <Button icon={ExternalLink} onClick={startSignup} loading={signupStarting} disabled={!android.hasCredentials || savingConfig} className="sm:shrink-0">
                  Start Google sign-up
                </Button>
              </div>
            )}

            <form onSubmit={completeSignup} noValidate className="space-y-4">
              <Field
                label="Enterprise token or redirect URL"
                htmlFor="enterprise-token"
                error={null}
                hint="Paste the enterpriseToken value, or the full callback URL that contains it."
              >
                <Textarea
                  id="enterprise-token"
                  rows={2}
                  value={signupToken}
                  onChange={(event) => setSignupToken(event.target.value)}
                  placeholder="enterpriseToken=… or https://your-prms.example/settings?enterpriseToken=…"
                  className="font-mono !text-[11.5px]"
                  spellCheck={false}
                  autoComplete="off"
                  disabled={completing}
                />
              </Field>
              <Field label="Enterprise display name" htmlFor="enterprise-display" optional>
                <Input
                  id="enterprise-display"
                  value={displayName}
                  onChange={(event) => setDisplayName(event.target.value)}
                  placeholder="Phone Rental Shop"
                  disabled={completing}
                />
              </Field>
              <div className="flex justify-end">
                <Button type="submit" icon={Link2} loading={completing} disabled={!signup && !signupToken.trim()}>
                  Complete binding
                </Button>
              </div>
              {!signup && !signupToken.trim() && (
                <p className="text-right text-[11px] text-slate-400">Start sign-up first; the token is required to complete the binding.</p>
              )}
            </form>
          </div>
        </div>
      </SectionCard>

      <ConfirmDialog
        open={confirmDemoOpen}
        onClose={() => setConfirmDemoOpen(false)}
        onConfirm={() => activateProvider('DEMO')}
        title="Switch new devices to DEMO mode?"
        confirmLabel="Activate DEMO mode"
        variant="primary"
        loading={activating === 'DEMO'}
      >
        <p className="text-sm leading-relaxed text-slate-600">
          Devices registered from now on will be simulation-only DEMO devices — no real phone will be enrolled or
          controlled. Existing devices keep their own provider, so real Android Enterprise devices continue to be
          managed as before.
        </p>
      </ConfirmDialog>
    </div>
  );
}

// ── Security ─────────────────────────────────────────────────

function SecurityTab({ bundle, reload }) {
  const toast = useToast();
  const security = bundle.security;
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [revoking, setRevoking] = useState(false);

  const revokeOthers = async () => {
    setRevoking(true);
    try {
      const response = await api.post('/settings/sessions/revoke-others', {});
      toast.success(response.data.message || 'Other sessions were signed out.');
      setConfirmOpen(false);
      await reload();
    } catch (err) {
      toast.error(errorMessage(err, 'Could not revoke other sessions.'));
    } finally {
      setRevoking(false);
    }
  };

  return (
    <div className="grid items-start gap-6 lg:grid-cols-2">
      <SectionCard title="Session and sign-in security" description="How PRMS protects administrator access." icon={ShieldCheck}>
        <dl className="divide-y divide-slate-100">
          <InfoRow label="Active sessions">
            <span className="font-semibold text-slate-900">{security.activeSessions}</span> (including this one)
          </InfoRow>
          <InfoRow label="Session lifetime">{security.sessionTtlHours} hour(s)</InfoRow>
          <InfoRow label="Session cookie">
            <span className="font-mono text-xs">{security.cookieName}</span> · HttpOnly · SameSite={security.cookieSameSite}
            {security.cookieSecure ? ' · Secure' : ' · not Secure (dev)'}
          </InfoRow>
          <InfoRow label="Password hashing">{security.passwordHashing}</InfoRow>
          <InfoRow label="Sign-in rate limit">{security.rateLimits.login}</InfoRow>
          <InfoRow label="API rate limit">{security.rateLimits.api}</InfoRow>
        </dl>
        <p className="mt-4 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2.5 text-xs leading-relaxed text-slate-600">
          {security.sessionPolicy}
        </p>
        <p className="mt-2 text-xs leading-relaxed text-slate-500">{security.transportNote}</p>
      </SectionCard>

      <SectionCard title="Signed-in sessions" description="Sign out every other browser or device using your account." icon={Lock}>
        <p className="text-sm leading-relaxed text-slate-600">
          If you signed in on a shared computer or think another session may still be open, revoke all other sessions.
          Your current session stays signed in.
        </p>
        <Button variant="dangerOutline" icon={Lock} className="mt-4" onClick={() => setConfirmOpen(true)}>
          Sign out other sessions
        </Button>
        <p className="mt-3 text-xs leading-relaxed text-slate-500">
          Changing your password in the Account tab also signs out all other sessions automatically.
        </p>
      </SectionCard>

      <ConfirmDialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={revokeOthers}
        title="Sign out other sessions?"
        message="Every other active session for your administrator account will be signed out immediately. This session stays active."
        confirmLabel="Sign out other sessions"
        variant="danger"
        loading={revoking}
      />
    </div>
  );
}

// ── Page ─────────────────────────────────────────────────────

export default function SettingsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [bundle, setBundle] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const consumedParams = useRef(false);

  const initialTabRef = useRef(null);
  if (initialTabRef.current === null) {
    const tabParam = searchParams.get('tab');
    const hasToken = Boolean(searchParams.get('enterpriseToken'));
    initialTabRef.current = TABS.some((item) => item.key === tabParam) ? tabParam : hasToken ? 'provider' : 'account';
  }
  const [tab, setTab] = useState(initialTabRef.current);
  const [initialToken] = useState(() => searchParams.get('enterpriseToken') || '');

  const load = useCallback(async ({ silent = false } = {}) => {
    if (silent) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const response = await api.get('/settings');
      setBundle(response.data);
    } catch (err) {
      setError(errorMessage(err, 'Could not load settings.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Strip sign-up parameters from the address bar after reading them.
  useEffect(() => {
    if (consumedParams.current) return;
    consumedParams.current = true;
    if (searchParams.has('enterpriseToken') || searchParams.has('tab')) {
      const next = new URLSearchParams(searchParams);
      next.delete('enterpriseToken');
      next.delete('tab');
      setSearchParams(next, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (loading) return <SettingsSkeleton />;
  if (error || !bundle) return <ErrorBlock message={error || 'Settings are unavailable.'} onRetry={() => load()} />;

  return (
    <div>
      <PageHeader
        title="Settings"
        description="Manage your administrator account, shop details, default restriction behaviour, and the device management provider."
        actions={
          <Button variant="secondary" icon={RefreshCw} loading={refreshing} onClick={() => load({ silent: true })}>
            Refresh
          </Button>
        }
      />

      <div className="mb-6 overflow-x-auto border-b border-slate-200">
        <div className="no-scrollbar flex min-w-max gap-1" role="tablist" aria-label="Settings sections">
          {TABS.map((item) => {
            const active = tab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                role="tab"
                id={`settings-tab-${item.key}`}
                aria-selected={active}
                aria-controls={`settings-panel-${item.key}`}
                onClick={() => setTab(item.key)}
                className={cx(
                  'inline-flex items-center gap-2 whitespace-nowrap border-b-2 px-4 py-3 text-sm font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500',
                  active
                    ? 'border-brand-600 text-brand-700'
                    : 'border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-800',
                )}
              >
                <item.icon className="h-4 w-4" aria-hidden="true" />
                {item.label}
                {item.key === 'provider' && (
                  <span
                    className={cx(
                      'ml-0.5 h-1.5 w-1.5 rounded-full',
                      bundle.provider.activeProvider === 'DEMO' ? 'bg-violet-500' : bundle.provider.android.configured ? 'bg-emerald-500' : 'bg-red-500',
                    )}
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </div>
      </div>

      <div role="tabpanel" id={`settings-panel-${tab}`} aria-labelledby={`settings-tab-${tab}`}>
        {tab === 'account' && <AccountTab bundle={bundle} reload={() => load({ silent: true })} />}
        {tab === 'shop' && <ShopTab bundle={bundle} reload={() => load({ silent: true })} />}
        {tab === 'provider' && (
          <ProviderTab bundle={bundle} reload={() => load({ silent: true })} initialToken={initialToken} />
        )}
        {tab === 'security' && <SecurityTab bundle={bundle} reload={() => load({ silent: true })} />}
      </div>
    </div>
  );
}
