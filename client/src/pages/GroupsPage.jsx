import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Edit3,
  Layers,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { api, errorMessage, fieldError } from '../lib/api.js';
import { cx } from '../lib/format.js';
import { useToast } from '../context/ToastContext.jsx';
import {
  Alert,
  Badge,
  Button,
  Card,
  Checkbox,
  ConfirmDialog,
  EmptyState,
  ErrorBlock,
  Field,
  Input,
  Modal,
  PageHeader,
  Select,
  Spinner,
  Textarea,
} from '../components/ui.jsx';
import { ProviderBadge, SyncStatusBadge } from '../components/StatusBadges.jsx';

const EMPTY_FORM = { name: '', description: '', policyId: '', deviceIds: [], syncNow: false };

function GroupFormModal({ open, onClose, group, policies, devices, onSaved }) {
  const toast = useToast();
  const isEdit = Boolean(group);
  const [form, setForm] = useState(EMPTY_FORM);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [memberSearch, setMemberSearch] = useState('');

  useEffect(() => {
    if (!open) return;
    setErrors({});
    setFormError(null);
    setMemberSearch('');
    if (group) {
      setForm({
        name: group.name || '',
        description: group.description || '',
        policyId: group.policyId || '',
        deviceIds: (group.members || []).map((member) => member.id),
        syncNow: false,
      });
    } else {
      setForm(EMPTY_FORM);
    }
  }, [open, group]);

  const filteredDevices = useMemo(() => {
    const term = memberSearch.trim().toLowerCase();
    if (!term) return devices;
    return devices.filter((device) =>
      [device.deviceCode, device.name, device.model].some((value) => String(value || '').toLowerCase().includes(term)),
    );
  }, [devices, memberSearch]);

  const toggleDevice = (deviceId, checked) => {
    setForm((current) => ({
      ...current,
      deviceIds: checked ? [...new Set([...current.deviceIds, deviceId])] : current.deviceIds.filter((id) => id !== deviceId),
    }));
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (submitting) return;
    setFormError(null);

    const nextErrors = {};
    if (form.name.trim().length < 2) nextErrors.name = 'Group name must be at least 2 characters.';
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    const payload = {
      name: form.name.trim(),
      description: form.description.trim() || null,
      policyId: form.policyId || null,
      deviceIds: form.deviceIds,
      syncNow: form.syncNow,
    };

    setSubmitting(true);
    try {
      const response = isEdit ? await api.put(`/groups/${group.id}`, payload) : await api.post('/groups', payload);
      toast.success(
        isEdit
          ? `Group “${response.data.group.name}” updated.`
          : `Group “${response.data.group.name}” created with ${response.data.group.memberCount} member(s).`,
      );
      onSaved?.(response.data.group);
      onClose?.();
    } catch (err) {
      setFormError(errorMessage(err, 'Could not save the device group.'));
      setErrors({ name: fieldError(err, 'name'), policyId: fieldError(err, 'policyId') });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={submitting ? undefined : onClose}
      title={isEdit ? `Edit group` : 'New device group'}
      description="Groups make it easy to assign one app-restriction policy to several phones at once."
      size="lg"
      hideClose={submitting}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" form="group-form" loading={submitting} icon={isEdit ? undefined : Plus}>
            {isEdit ? 'Save changes' : 'Create group'}
          </Button>
        </>
      }
    >
      <form id="group-form" onSubmit={handleSubmit} noValidate className="space-y-5">
        {formError && <Alert tone="danger">{formError}</Alert>}

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Group name" htmlFor="group-name" required error={errors.name}>
            <Input
              id="group-name"
              value={form.name}
              onChange={(event) => {
                setForm((current) => ({ ...current, name: event.target.value }));
                setErrors((current) => ({ ...current, name: undefined }));
              }}
              placeholder="e.g. Rental Group A"
              error={errors.name}
              disabled={submitting}
              autoFocus
            />
          </Field>
          <Field
            label="Default policy"
            htmlFor="group-policy"
            optional
            error={errors.policyId}
            hint="Assigning a policy here applies it to every member device."
          >
            <Select
              id="group-policy"
              value={form.policyId}
              onChange={(event) => setForm((current) => ({ ...current, policyId: event.target.value }))}
              error={errors.policyId}
              disabled={submitting}
            >
              <option value="">No policy</option>
              {policies.map((policy) => (
                <option key={policy.id} value={policy.id}>
                  {policy.name} · v{policy.version}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Description" htmlFor="group-description" optional className="sm:col-span-2">
            <Textarea
              id="group-description"
              rows={2}
              value={form.description}
              onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))}
              placeholder="What is this group used for?"
              disabled={submitting}
            />
          </Field>
        </div>

        <div>
          <div className="mb-2 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-sm font-medium text-slate-700">
                Member devices <span className="font-normal text-slate-400">({form.deviceIds.length} selected)</span>
              </p>
              <p className="text-xs text-slate-500">Retired devices are not shown.</p>
            </div>
            <div className="relative sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
              <Input
                value={memberSearch}
                onChange={(event) => setMemberSearch(event.target.value)}
                placeholder="Filter devices…"
                className="pl-9"
                aria-label="Filter devices for group membership"
                disabled={submitting}
              />
            </div>
          </div>

          <div className="prms-scrollbar max-h-64 space-y-1 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50/60 p-2">
            {devices.length === 0 ? (
              <p className="px-2 py-6 text-center text-sm text-slate-500">
                No active devices exist yet.{' '}
                <Link to="/devices?new=1" className="link">
                  Register a device
                </Link>{' '}
                first.
              </p>
            ) : filteredDevices.length === 0 ? (
              <p className="px-2 py-6 text-center text-sm text-slate-500">No devices match “{memberSearch}”.</p>
            ) : (
              filteredDevices.map((device) => {
                const checked = form.deviceIds.includes(device.id);
                return (
                  <label
                    key={device.id}
                    className={cx(
                      'flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2.5 transition',
                      checked ? 'border-brand-200 bg-white shadow-sm' : 'border-transparent bg-white/70 hover:bg-white',
                    )}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(event) => toggleDevice(device.id, event.target.checked)}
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
                );
              })
            )}
          </div>
        </div>

        <Checkbox
          label="Synchronize devices after saving"
          description="Attempts to push the group's policy to members right away. Demo devices are only simulated; real devices are confirmed by Android Enterprise."
          checked={form.syncNow}
          onChange={(event) => setForm((current) => ({ ...current, syncNow: event.target.checked }))}
          disabled={submitting}
        />
      </form>
    </Modal>
  );
}

export default function GroupsPage() {
  const toast = useToast();
  const [groups, setGroups] = useState([]);
  const [policies, setPolicies] = useState([]);
  const [devices, setDevices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editingGroup, setEditingGroup] = useState(null);
  const [deletingGroup, setDeletingGroup] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async ({ silent = false } = {}) => {
    if (silent) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const [groupsRes, policiesRes, devicesRes] = await Promise.all([
        api.get('/groups'),
        api.get('/policies'),
        api.get('/devices'),
      ]);
      setGroups(groupsRes.data.items || []);
      setPolicies(policiesRes.data.items || []);
      setDevices(devicesRes.data.items || []);
    } catch (err) {
      setError(errorMessage(err, 'Could not load device groups.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const openCreate = () => {
    setEditingGroup(null);
    setFormOpen(true);
  };

  const openEdit = (group) => {
    setEditingGroup(group);
    setFormOpen(true);
  };

  const handleDelete = async () => {
    if (!deletingGroup) return;
    setDeleting(true);
    try {
      const response = await api.delete(`/groups/${deletingGroup.id}`);
      toast.success(response.data.message || 'Device group deleted.');
      setDeletingGroup(null);
      load({ silent: true });
    } catch (err) {
      toast.error(errorMessage(err, 'Could not delete the device group.'));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Device Groups"
        description="Organise rental phones into groups and apply one app-restriction policy to every member at once."
        actions={
          <>
            <Button variant="secondary" icon={RefreshCw} loading={refreshing} onClick={() => load({ silent: true })}>
              Refresh
            </Button>
            <Button icon={Plus} onClick={openCreate}>
              New group
            </Button>
          </>
        }
      />

      <div className="space-y-6">
        {error && groups.length === 0 ? (
          <ErrorBlock message={error} onRetry={() => load()} />
        ) : loading ? (
          <div className="grid gap-5 md:grid-cols-2">
            {[0, 1, 2, 3].map((index) => (
              <div key={index} className="h-64 animate-pulse rounded-2xl border border-slate-200 bg-white" />
            ))}
          </div>
        ) : groups.length === 0 ? (
          <Card>
            <EmptyState
              icon={Users}
              title="No device groups yet"
              message="Create a group such as “Rental Group A”, add devices, and give it a default policy. New members automatically receive the group's policy."
              action={
                <Button icon={Plus} onClick={openCreate}>
                  Create your first group
                </Button>
              }
            />
          </Card>
        ) : (
          <div className={cx('grid gap-5 md:grid-cols-2', refreshing && 'opacity-60 transition')}>
            {groups.map((group) => (
              <Card key={group.id} className="flex flex-col overflow-hidden">
                <div className="border-b border-slate-100 px-5 py-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-start gap-3">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
                        <Layers className="h-5 w-5" aria-hidden="true" />
                      </span>
                      <div className="min-w-0">
                        <h2 className="truncate text-base font-semibold text-slate-900">{group.name}</h2>
                        <p className="mt-0.5 text-xs text-slate-500">
                          {group.memberCount} member{group.memberCount === 1 ? '' : 's'}
                        </p>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openEdit(group)}
                        className="rounded-lg p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                        aria-label={`Edit group ${group.name}`}
                        title="Edit group"
                      >
                        <Edit3 className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeletingGroup(group)}
                        className="rounded-lg p-2 text-slate-400 transition hover:bg-red-50 hover:text-red-600"
                        aria-label={`Delete group ${group.name}`}
                        title="Delete group"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                  {group.description && <p className="mt-2 text-[13px] leading-relaxed text-slate-600">{group.description}</p>}
                </div>

                <div className="flex flex-1 flex-col gap-4 px-5 py-4">
                  <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2.5">
                    <ShieldAlert className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
                    {group.policy ? (
                      <>
                        <span className="text-sm font-medium text-slate-800">{group.policy.name}</span>
                        <Badge tone="slate">v{group.policy.version}</Badge>
                        <Badge tone={group.policy.strictAllowlist ? 'indigo' : 'slate'}>
                          {group.policy.strictAllowlist ? 'Strict allowlist' : 'Blocklist'}
                        </Badge>
                      </>
                    ) : (
                      <span className="text-[13px] text-slate-500">
                        No default policy —{' '}
                        <button type="button" onClick={() => openEdit(group)} className="link">
                          assign one
                        </button>
                      </span>
                    )}
                  </div>

                  <div className="min-h-0 flex-1">
                    <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">Members</p>
                    {group.members.length === 0 ? (
                      <p className="flex items-center gap-2 rounded-xl border border-dashed border-slate-200 px-3 py-4 text-[13px] text-slate-500">
                        <UserPlus className="h-4 w-4" aria-hidden="true" /> No devices in this group yet.
                      </p>
                    ) : (
                      <ul className="space-y-1.5">
                        {group.members.map((member) => (
                          <li
                            key={member.id}
                            className="flex flex-col gap-1.5 rounded-lg border border-slate-100 bg-white px-3 py-2 sm:flex-row sm:items-center sm:justify-between"
                          >
                            <div className="flex min-w-0 items-center gap-2">
                              <Link
                                to={`/devices/${member.id}`}
                                className="font-mono text-[13px] font-semibold text-slate-900 hover:text-brand-600"
                              >
                                {member.deviceCode}
                              </Link>
                              <span className="truncate text-xs text-slate-500">{member.name}</span>
                            </div>
                            <div className="flex shrink-0 items-center gap-1.5">
                              {member.policySyncStatus && <SyncStatusBadge status={member.policySyncStatus} />}
                              <ProviderBadge provider={member.managementProvider} />
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              </Card>
            ))}
          </div>
        )}

        {policies.length === 0 && !loading && groups.length > 0 && (
          <Alert tone="info">
            No application policies exist yet. Create one under{' '}
            <Link to="/policies/new" className="font-semibold underline underline-offset-2">
              App Restrictions
            </Link>{' '}
            to assign it to a group.
          </Alert>
        )}
      </div>

      <GroupFormModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        group={editingGroup}
        policies={policies}
        devices={devices}
        onSaved={() => load({ silent: true })}
      />

      <ConfirmDialog
        open={Boolean(deletingGroup)}
        onClose={() => setDeletingGroup(null)}
        onConfirm={handleDelete}
        title={`Delete group “${deletingGroup?.name || ''}”?`}
        message="The group is removed. Its member devices, their policies, and rental history are not deleted."
        confirmLabel="Delete group"
        loading={deleting}
      />
    </div>
  );
}
