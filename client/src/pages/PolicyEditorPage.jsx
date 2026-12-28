import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Ban,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Plus,
  Save,
  Search,
  Settings2,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import { api, errorMessage, fieldError, nestedFieldError } from '../lib/api.js';
import {
  cx,
  isValidPackageName,
  pluralize,
} from '../lib/format.js';
import { useToast } from '../context/ToastContext.jsx';
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorBlock,
  Field,
  Input,
  SectionCard,
  Select,
  Skeleton,
  Spinner,
  Textarea,
  Toggle,
} from '../components/ui.jsx';

function makeEntry({ packageName, appName, category, access = 'BLOCKED', managedConfiguration = null }) {
  return {
    packageName,
    appName: appName || packageName,
    category: category || '',
    access,
    mcText: managedConfiguration ? JSON.stringify(managedConfiguration, null, 2) : '',
    mcOpen: false,
  };
}

function ApplicationRow({ entry, index, error, onChange, onRemove }) {
  const setAccess = (access) => onChange(index, { ...entry, access, mcOpen: access === 'ALLOWED' ? entry.mcOpen : false });
  return (
    <li className="rounded-xl border border-slate-200 bg-white p-3.5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span
            className={cx(
              'mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl',
              entry.access === 'BLOCKED' ? 'bg-red-50 text-red-600' : 'bg-emerald-50 text-emerald-600',
            )}
          >
            {entry.access === 'BLOCKED' ? <Ban className="h-4 w-4" aria-hidden="true" /> : <CheckCircle2 className="h-4 w-4" aria-hidden="true" />}
          </span>
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-900">
              <span className="break-all">{entry.appName}</span>
              {entry.category && <Badge tone="slate">{entry.category}</Badge>}
            </p>
            <p className="mt-0.5 break-all font-mono text-[11.5px] text-slate-500">{entry.packageName}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => onRemove(index)}
          className="shrink-0 rounded-lg p-1.5 text-slate-400 transition hover:bg-red-50 hover:text-red-600"
          aria-label={`Remove ${entry.appName} from policy`}
          title="Remove from policy"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      </div>

      <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="inline-flex w-fit rounded-lg bg-slate-100 p-0.5" role="group" aria-label={`Access for ${entry.appName}`}>
          <button
            type="button"
            onClick={() => setAccess('BLOCKED')}
            aria-pressed={entry.access === 'BLOCKED'}
            className={cx(
              'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition',
              entry.access === 'BLOCKED' ? 'bg-white text-red-700 shadow-sm ring-1 ring-slate-200' : 'text-slate-500 hover:text-slate-800',
            )}
          >
            <Ban className="h-3.5 w-3.5" aria-hidden="true" />
            Blocked
          </button>
          <button
            type="button"
            onClick={() => setAccess('ALLOWED')}
            aria-pressed={entry.access === 'ALLOWED'}
            className={cx(
              'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition',
              entry.access === 'ALLOWED' ? 'bg-white text-emerald-700 shadow-sm ring-1 ring-slate-200' : 'text-slate-500 hover:text-slate-800',
            )}
          >
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            Allowed
          </button>
        </div>

        {entry.access === 'ALLOWED' && (
          <button
            type="button"
            onClick={() => onChange(index, { ...entry, mcOpen: !entry.mcOpen })}
            className={cx(
              'inline-flex items-center gap-1.5 self-start rounded-lg px-2 py-1.5 text-xs font-semibold transition sm:self-auto',
              entry.mcText.trim() ? 'text-brand-700 hover:bg-brand-50' : 'text-slate-500 hover:bg-slate-100 hover:text-slate-800',
            )}
            aria-expanded={entry.mcOpen}
          >
            <Settings2 className="h-3.5 w-3.5" aria-hidden="true" />
            {entry.mcText.trim() ? 'Managed configuration set' : 'Managed configuration'}
            {entry.mcOpen ? <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" /> : <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />}
          </button>
        )}
      </div>

      {entry.access === 'ALLOWED' && entry.mcOpen && (
        <div className="mt-3 space-y-1.5">
          <label htmlFor={`mc-${entry.packageName}`} className="block text-xs font-medium text-slate-600">
            Managed configuration JSON for {entry.appName}
          </label>
          <Textarea
            id={`mc-${entry.packageName}`}
            rows={3}
            value={entry.mcText}
            onChange={(event) => onChange(index, { ...entry, mcText: event.target.value })}
            placeholder='{"IncognitoModeAvailability": 1}'
            className="font-mono !text-xs"
            error={error}
            spellCheck={false}
          />
          <p className="text-[11px] leading-relaxed text-slate-500">
            Optional app-specific settings supported by that app (for example Chrome policy keys). Must be a JSON object.
            Only sent when this app is Allowed and the device is managed by Android Enterprise.
          </p>
        </div>
      )}

      {error && !(entry.access === 'ALLOWED' && entry.mcOpen) && (
        <p className="mt-2 text-xs font-medium text-red-600" role="alert">
          {error}
        </p>
      )}
    </li>
  );
}

export default function PolicyEditorPage() {
  const { id } = useParams();
  const isEdit = Boolean(id);
  const navigate = useNavigate();
  const toast = useToast();

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [catalog, setCatalog] = useState([]);
  const [originalVersion, setOriginalVersion] = useState(null);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [strictAllowlist, setStrictAllowlist] = useState(true);
  const [entries, setEntries] = useState([]);

  const [errors, setErrors] = useState({});
  const [entryErrors, setEntryErrors] = useState({});
  const [formError, setFormError] = useState(null);
  const [saving, setSaving] = useState(false);

  const [catalogSearch, setCatalogSearch] = useState('');
  const [custom, setCustom] = useState({ packageName: '', appName: '', category: '', access: 'BLOCKED' });
  const [customError, setCustomError] = useState(null);
  const initialized = useRef(false);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [catalogRes, policyRes, defaultsRes] = await Promise.all([
        api.get('/applications'),
        isEdit ? api.get(`/policies/${id}`) : Promise.resolve(null),
        !isEdit ? api.get('/settings/restrictions') : Promise.resolve(null),
      ]);
      const apps = catalogRes.data.items || [];
      setCatalog(apps);

      if (isEdit) {
        const policy = policyRes.data.policy;
        setOriginalVersion(policy.version);
        setName(policy.name);
        setDescription(policy.description || '');
        setStrictAllowlist(Boolean(policy.strictAllowlist));
        setEntries(
          (policy.applications || []).map((entry) =>
            makeEntry({
              packageName: entry.application.packageName,
              appName: entry.application.appName,
              category: entry.application.category,
              access: entry.access,
              managedConfiguration: entry.managedConfiguration,
            }),
          ),
        );
      } else if (!initialized.current) {
        initialized.current = true;
        const defaults = defaultsRes.data.restrictionDefaults;
        setStrictAllowlist(Boolean(defaults.defaultStrictAllowlist));
        const byPackage = new Map(apps.map((app) => [app.packageName, app]));
        setEntries(
          (defaults.defaultBlockedPackages || []).map((packageName) => {
            const app = byPackage.get(packageName);
            return makeEntry({
              packageName,
              appName: app?.appName || packageName,
              category: app?.category || '',
              access: 'BLOCKED',
            });
          }),
        );
      }
    } catch (err) {
      setLoadError(errorMessage(err, 'Could not load this policy.'));
    } finally {
      setLoading(false);
    }
  }, [id, isEdit]);

  useEffect(() => {
    load();
  }, [load]);

  const selectedPackages = useMemo(() => new Set(entries.map((entry) => entry.packageName)), [entries]);
  const blockedCount = entries.filter((entry) => entry.access === 'BLOCKED').length;
  const allowedCount = entries.filter((entry) => entry.access === 'ALLOWED').length;

  const catalogApps = useMemo(() => {
    const term = catalogSearch.trim().toLowerCase();
    const sorted = [...catalog].sort((a, b) => a.appName.localeCompare(b.appName));
    if (!term) return sorted;
    return sorted.filter((app) =>
      [app.appName, app.packageName, app.category || ''].some((value) => value.toLowerCase().includes(term)),
    );
  }, [catalog, catalogSearch]);

  const addFromCatalog = (app, access) => {
    if (selectedPackages.has(app.packageName)) return;
    setEntries((current) => [
      ...current,
      makeEntry({
        packageName: app.packageName,
        appName: app.appName,
        category: app.category || '',
        access,
      }),
    ]);
    setEntryErrors({});
  };

  const addCustom = () => {
    setCustomError(null);
    const packageName = custom.packageName.trim();
    const appName = custom.appName.trim();
    if (!isValidPackageName(packageName)) {
      setCustomError('Enter a valid Android package name, for example com.example.game.');
      return;
    }
    if (!appName) {
      setCustomError('Enter the app’s display name.');
      return;
    }
    if (selectedPackages.has(packageName)) {
      setCustomError('That package is already in this policy.');
      return;
    }
    setEntries((current) => [
      ...current,
      makeEntry({ packageName, appName, category: custom.category.trim(), access: custom.access }),
    ]);
    if (!catalog.some((app) => app.packageName === packageName)) {
      setCatalog((current) => [
        ...current,
        { id: `custom-${packageName}`, packageName, appName, category: custom.category.trim() || null },
      ]);
    }
    setCustom({ packageName: '', appName: '', category: '', access: 'BLOCKED' });
  };

  const updateEntry = (index, next) => {
    setEntries((current) => current.map((entry, i) => (i === index ? next : entry)));
    setEntryErrors((current) => {
      if (!current[next.packageName]) return current;
      const copy = { ...current };
      delete copy[next.packageName];
      return copy;
    });
  };

  const removeEntry = (index) => {
    setEntries((current) => current.filter((_, i) => i !== index));
  };

  const validate = () => {
    const nextErrors = {};
    const nextEntryErrors = {};
    if (name.trim().length < 2) nextErrors.name = 'Policy name must be at least 2 characters.';

    for (const entry of entries) {
      if (entry.access === 'ALLOWED' && entry.mcText.trim()) {
        let parsed;
        try {
          parsed = JSON.parse(entry.mcText);
        } catch {
          nextEntryErrors[entry.packageName] = 'Managed configuration must be valid JSON.';
          continue;
        }
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          nextEntryErrors[entry.packageName] = 'Managed configuration must be a JSON object, for example {"key": "value"}.';
        } else if (JSON.stringify(parsed).length > 4000) {
          nextEntryErrors[entry.packageName] = 'Managed configuration must be 4000 characters or fewer.';
        }
      }
    }
    return { nextErrors, nextEntryErrors };
  };

  const handleSubmit = async (event) => {
    event?.preventDefault();
    if (saving) return;
    setFormError(null);
    const { nextErrors, nextEntryErrors } = validate();
    setErrors(nextErrors);
    setEntryErrors(nextEntryErrors);
    if (Object.keys(nextErrors).length > 0 || Object.keys(nextEntryErrors).length > 0) {
      if (Object.keys(nextEntryErrors).length > 0) setFormError('Fix the highlighted application settings before saving.');
      return;
    }

    const applications = entries.map((entry) => {
      let managedConfiguration = null;
      if (entry.access === 'ALLOWED' && entry.mcText.trim()) {
        managedConfiguration = JSON.parse(entry.mcText);
      }
      return {
        packageName: entry.packageName,
        appName: entry.appName,
        category: entry.category || null,
        access: entry.access,
        managedConfiguration,
      };
    });

    const payload = {
      name: name.trim(),
      description: description.trim() || null,
      strictAllowlist,
      applications,
    };

    setSaving(true);
    try {
      const response = isEdit ? await api.put(`/policies/${id}`, payload) : await api.post('/policies', payload);
      const saved = response.data.policy;
      toast.success(
        isEdit
          ? `Policy “${saved.name}” updated to version ${saved.version}. Assigned devices now show Pending sync until synchronized.`
          : `Policy “${saved.name}” created (version ${saved.version}). Assign it to devices or groups next.`,
      );
      navigate('/policies');
    } catch (err) {
      setFormError(errorMessage(err, 'Could not save the policy.'));
      setErrors({ name: fieldError(err, 'name'), description: fieldError(err, 'description') });
      const appError = nestedFieldError(err, 'applications');
      if (appError) setErrors((current) => ({ ...current, applications: appError }));
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div>
        <Skeleton className="mb-4 h-4 w-32" />
        <Skeleton className="mb-6 h-9 w-72" />
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="space-y-6 lg:col-span-2">
            <Skeleton className="h-56 rounded-2xl" />
            <Skeleton className="h-80 rounded-2xl" />
          </div>
          <Skeleton className="h-72 rounded-2xl" />
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div>
        <Link to="/policies" className="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-slate-800">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to App Restrictions
        </Link>
        <ErrorBlock message={loadError} onRetry={() => load()} />
      </div>
    );
  }

  return (
    <div>
      <Link
        to="/policies"
        className="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 transition hover:text-slate-800"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to App Restrictions
      </Link>

      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-[28px]">
            {isEdit ? `Edit policy${name ? `: ${name}` : ''}` : 'New app restriction policy'}
          </h1>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-slate-500">
            {isEdit
              ? `Saving creates version ${(originalVersion || 1) + 1}. Assigned devices stay Pending sync until their provider confirms the new version.`
              : 'Choose which apps are blocked and which stay available on rental phones. You can assign the policy after saving.'}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button variant="secondary" onClick={() => navigate('/policies')} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="policy-form" icon={Save} loading={saving}>
            {isEdit ? 'Save new version' : 'Create policy'}
          </Button>
        </div>
      </div>

      <form id="policy-form" onSubmit={handleSubmit} noValidate>
        <div className="grid items-start gap-6 lg:grid-cols-3">
          <div className="space-y-6 lg:col-span-2">
            {formError && <Alert tone="danger">{formError}</Alert>}

            <SectionCard title="Policy details" description="A clear name and description help staff pick the right policy.">
              <div className="space-y-4">
                <Field label="Policy name" htmlFor="policy-name" required error={errors.name}>
                  <Input
                    id="policy-name"
                    value={name}
                    onChange={(event) => {
                      setName(event.target.value);
                      setErrors((current) => ({ ...current, name: undefined }));
                    }}
                    placeholder="e.g. NO GAMES"
                    error={errors.name}
                    disabled={saving}
                    maxLength={120}
                  />
                </Field>
                <Field label="Description" htmlFor="policy-description" optional error={errors.description}>
                  <Textarea
                    id="policy-description"
                    rows={2}
                    value={description}
                    onChange={(event) => setDescription(event.target.value)}
                    placeholder="What is this policy for, and who should it be assigned to?"
                    error={errors.description}
                    disabled={saving}
                    maxLength={1000}
                  />
                </Field>
              </div>
            </SectionCard>

            <SectionCard
              title="Applications in this policy"
              description="Use Blocked or Allowed for each app. The list is saved in the order shown below with this policy's version."
              icon={ShieldAlert}
              actions={<Badge tone="slate">{pluralize(entries.length, 'app')}</Badge>}
            >
              {errors.applications && (
                <Alert tone="danger" className="mb-4">
                  {errors.applications}
                </Alert>
              )}
              {entries.length === 0 ? (
                <EmptyState
                  icon={ShieldAlert}
                  title="No applications selected"
                  message="Add apps from the catalog on the right, or add a custom package name. Without apps, a strict allowlist blocks every app."
                  className="py-8"
                />
              ) : (
                <ul className="space-y-2.5">
                  {entries.map((entry, index) => (
                    <ApplicationRow
                      key={entry.packageName}
                      entry={entry}
                      index={index}
                      error={entryErrors[entry.packageName]}
                      onChange={updateEntry}
                      onRemove={removeEntry}
                    />
                  ))}
                </ul>
              )}
            </SectionCard>
          </div>

          <div className="space-y-6 lg:sticky lg:top-24">
            <SectionCard title="Mode" description="How devices treat apps that are not listed.">
              <Toggle
                label="Strict allowlist"
                description={
                  strictAllowlist
                    ? 'Only apps marked Allowed can be used. Every other app is blocked, and apps marked Blocked are explicitly rejected.'
                    : 'Only apps marked Blocked are blocked. All other apps remain available to the customer.'
                }
                checked={strictAllowlist}
                onChange={setStrictAllowlist}
                disabled={saving}
              />
              <div className="mt-4 grid grid-cols-2 gap-2">
                <div className="rounded-xl border border-red-100 bg-red-50/60 px-3 py-2.5">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-red-600">Blocked</p>
                  <p className="mt-0.5 text-2xl font-bold text-slate-900">{blockedCount}</p>
                </div>
                <div className="rounded-xl border border-emerald-100 bg-emerald-50/60 px-3 py-2.5">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-700">Allowed</p>
                  <p className="mt-0.5 text-2xl font-bold text-slate-900">{allowedCount}</p>
                </div>
              </div>
              {strictAllowlist && allowedCount === 0 && (
                <p className="mt-3 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-900">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  With a strict allowlist and no allowed apps, managed phones will block every app — including Phone and
                  Settings. Add the essentials (Chrome, Maps, Calculator) as Allowed.
                </p>
              )}
              {!strictAllowlist && (
                <p className="mt-3 text-xs leading-relaxed text-slate-500">
                  Blocklist mode: select the apps to forbid (for example Roblox) and leave everything else available.
                </p>
              )}
            </SectionCard>

            <Card className="p-5">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Search className="h-4 w-4 text-slate-400" aria-hidden="true" /> Add from app catalog
              </h2>
              <div className="relative mt-3">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                <Input
                  value={catalogSearch}
                  onChange={(event) => setCatalogSearch(event.target.value)}
                  placeholder="Search apps or packages…"
                  className="pl-9"
                  aria-label="Search app catalog"
                  disabled={saving}
                />
              </div>

              <ul className="prms-scrollbar mt-3 max-h-80 space-y-1.5 overflow-y-auto pr-1">
                {catalogApps.length === 0 ? (
                  <li className="rounded-lg border border-dashed border-slate-200 px-3 py-4 text-center text-xs text-slate-500">
                    {catalog.length === 0 ? 'The catalog is empty. Add a custom package below.' : 'No apps match your search.'}
                  </li>
                ) : (
                  catalogApps.map((app) => {
                    const added = selectedPackages.has(app.packageName);
                    return (
                      <li
                        key={app.id || app.packageName}
                        className={cx(
                          'flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5',
                          added ? 'border-brand-100 bg-brand-50/40' : 'border-slate-200 bg-white',
                        )}
                      >
                        <div className="min-w-0">
                          <p className="truncate text-[13px] font-medium text-slate-800">{app.appName}</p>
                          <p className="truncate font-mono text-[11px] text-slate-500">{app.packageName}</p>
                        </div>
                        {added ? (
                          <Badge tone="indigo" className="shrink-0">
                            In policy
                          </Badge>
                        ) : (
                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              onClick={() => addFromCatalog(app, 'BLOCKED')}
                              className="rounded-md px-2 py-1 text-[11px] font-semibold text-red-700 ring-1 ring-inset ring-red-200 transition hover:bg-red-50"
                              title={`Add ${app.appName} as Blocked`}
                              disabled={saving}
                            >
                              Block
                            </button>
                            <button
                              type="button"
                              onClick={() => addFromCatalog(app, 'ALLOWED')}
                              className="rounded-md px-2 py-1 text-[11px] font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-200 transition hover:bg-emerald-50"
                              title={`Add ${app.appName} as Allowed`}
                              disabled={saving}
                            >
                              Allow
                            </button>
                          </div>
                        )}
                      </li>
                    );
                  })
                )}
              </ul>

              <div className="mt-4 border-t border-slate-100 pt-4">
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Add a custom package</p>
                <div className="mt-2 space-y-2.5">
                  <Field label="Package name" htmlFor="custom-package">
                    <Input
                      id="custom-package"
                      value={custom.packageName}
                      onChange={(event) => setCustom((current) => ({ ...current, packageName: event.target.value }))}
                      placeholder="com.example.game"
                      className="font-mono !text-xs"
                      disabled={saving}
                      spellCheck={false}
                    />
                  </Field>
                  <Field label="App name" htmlFor="custom-name">
                    <Input
                      id="custom-name"
                      value={custom.appName}
                      onChange={(event) => setCustom((current) => ({ ...current, appName: event.target.value }))}
                      placeholder="Display name"
                      disabled={saving}
                    />
                  </Field>
                  <div className="grid grid-cols-2 gap-2">
                    <Field label="Category" htmlFor="custom-category" optional>
                      <Input
                        id="custom-category"
                        value={custom.category}
                        onChange={(event) => setCustom((current) => ({ ...current, category: event.target.value }))}
                        placeholder="Games"
                        disabled={saving}
                      />
                    </Field>
                    <Field label="Access" htmlFor="custom-access">
                      <Select
                        id="custom-access"
                        value={custom.access}
                        onChange={(event) => setCustom((current) => ({ ...current, access: event.target.value }))}
                        disabled={saving}
                      >
                        <option value="BLOCKED">Blocked</option>
                        <option value="ALLOWED">Allowed</option>
                      </Select>
                    </Field>
                  </div>
                  {customError && (
                    <p className="text-xs font-medium text-red-600" role="alert">
                      {customError}
                    </p>
                  )}
                  <Button variant="secondary" size="sm" icon={Plus} onClick={addCustom} disabled={saving} className="w-full">
                    Add custom app to policy
                  </Button>
                  <p className="text-[11px] leading-relaxed text-slate-500">
                    New packages are added to the shared catalog when you save the policy.
                  </p>
                </div>
              </div>
            </Card>

            <Button type="submit" icon={Save} loading={saving} className="w-full">
              {isEdit ? 'Save new version' : 'Create policy'}
            </Button>
            {saving && (
              <p className="flex items-center justify-center gap-2 text-xs text-slate-500">
                <Spinner className="h-3.5 w-3.5" /> Saving policy…
              </p>
            )}
          </div>
        </div>
      </form>
    </div>
  );
}
