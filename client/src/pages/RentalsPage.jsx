import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  Edit3,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Wrench,
  X,
} from 'lucide-react';
import { api, errorMessage, fieldError } from '../lib/api.js';
import {
  addDays,
  cx,
  daysOverdue,
  formatDate,
  formatDateTime,
  isOverdue,
  pluralize,
  toDateInput,
} from '../lib/format.js';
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
  Input,
  Modal,
  PageHeader,
  Select,
  Textarea,
} from '../components/ui.jsx';
import { RentalStatusBadge } from '../components/StatusBadges.jsx';

function dateInputToIso(value) {
  // Noon local time avoids date-only values shifting to the previous day in negative UTC offsets.
  return new Date(`${value}T12:00:00`).toISOString();
}

function SummaryChip({ icon: Icon, label, value, tone, hint }) {
  const tones = {
    blue: 'border-sky-200 bg-sky-50 text-sky-700',
    red: 'border-red-200 bg-red-50 text-red-700',
    amber: 'border-amber-200 bg-amber-50 text-amber-700',
    green: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    slate: 'border-slate-200 bg-white text-slate-600',
  };
  return (
    <div className={cx('flex items-center gap-3 rounded-2xl border px-4 py-3 shadow-card', tones[tone] || tones.slate)}>
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/70">
        <Icon className="h-4 w-4" aria-hidden="true" />
      </span>
      <div className="min-w-0">
        <p className="text-[11px] font-semibold uppercase tracking-wider opacity-80">{label}</p>
        <p className="text-xl font-bold leading-tight text-slate-900">
          {value}
          {hint && <span className="ml-1.5 text-[11px] font-medium text-slate-500">{hint}</span>}
        </p>
      </div>
    </div>
  );
}

const STATUS_OPTIONS_NEW = [
  { value: 'RENTED', label: 'Rented to a customer' },
  { value: 'MAINTENANCE', label: 'In-house service / maintenance' },
];

const STATUS_OPTIONS_EDIT = [
  { value: 'RENTED', label: 'Rented to a customer' },
  { value: 'MAINTENANCE', label: 'In-house service / maintenance' },
  { value: 'RETURNED', label: 'Returned by customer' },
  { value: 'AVAILABLE', label: 'Closed (device available)' },
];

function RentalFormModal({ open, onClose, rental, devices, onSaved }) {
  const toast = useToast();
  const isEdit = Boolean(rental);
  const [form, setForm] = useState({});
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setErrors({});
    setFormError(null);
    if (rental) {
      setForm({
        deviceId: rental.deviceId,
        customerName: rental.customerName || '',
        customerContact: rental.customerContact || '',
        startDate: toDateInput(rental.startDate),
        expectedReturnDate: toDateInput(rental.expectedReturnDate),
        actualReturnDate: toDateInput(rental.actualReturnDate),
        status: rental.status,
        notes: rental.notes || '',
      });
    } else {
      setForm({
        deviceId: '',
        customerName: '',
        customerContact: '',
        startDate: toDateInput(new Date()),
        expectedReturnDate: toDateInput(addDays(1)),
        actualReturnDate: '',
        status: 'RENTED',
        notes: '',
      });
    }
  }, [open, rental]);

  const update = (field) => (event) => {
    const { value } = event.target;
    setForm((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
  };

  const availableDevices = useMemo(() => devices.filter((device) => !device.archivedAt && device.availability === 'AVAILABLE'), [devices]);
  const isReleasedStatus = ['RETURNED', 'AVAILABLE'].includes(form.status);

  const validate = () => {
    const next = {};
    if (!isEdit && !form.deviceId) next.deviceId = 'Choose an available device.';
    if ((form.customerName || '').trim().length < 2) next.customerName = 'Enter the customer or renter name.';
    if (!form.startDate) next.startDate = 'Start date is required.';
    if (!form.expectedReturnDate) next.expectedReturnDate = 'Expected return date is required.';
    if (form.startDate && form.expectedReturnDate && form.expectedReturnDate < form.startDate) {
      next.expectedReturnDate = 'Must be on or after the start date.';
    }
    if (isEdit && isReleasedStatus && form.actualReturnDate && form.startDate && form.actualReturnDate < form.startDate) {
      next.actualReturnDate = 'Must be on or after the start date.';
    }
    return next;
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (submitting) return;
    setFormError(null);
    const nextErrors = validate();
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    const payload = {
      customerName: form.customerName.trim(),
      customerContact: form.customerContact.trim() || null,
      startDate: dateInputToIso(form.startDate),
      expectedReturnDate: dateInputToIso(form.expectedReturnDate),
      status: form.status,
      notes: form.notes.trim() || null,
    };
    if (!isEdit) payload.deviceId = form.deviceId;
    if (isEdit && isReleasedStatus) {
      payload.actualReturnDate = form.actualReturnDate ? dateInputToIso(form.actualReturnDate) : null;
    }

    setSubmitting(true);
    try {
      const response = isEdit ? await api.put(`/rentals/${rental.id}`, payload) : await api.post('/rentals', payload);
      const saved = response.data.rental;
      const returnedNow = isEdit && ['RENTED', 'MAINTENANCE'].includes(rental.status) && isReleasedStatus.includes(saved.status);
      if (!isEdit) {
        toast.success(`Rental ${saved.referenceNumber} created for ${saved.device?.deviceCode || 'the device'}.`);
      } else if (returnedNow) {
        toast.success(`Rental ${saved.referenceNumber} closed. ${saved.device?.deviceCode || 'The device'} is available again.`);
      } else {
        toast.success(response.data.message || `Rental ${saved.referenceNumber} updated.`);
      }
      onSaved?.(saved);
      onClose?.();
    } catch (err) {
      setFormError(errorMessage(err, 'Could not save the rental.'));
      setErrors({
        deviceId: fieldError(err, 'deviceId'),
        customerName: fieldError(err, 'customerName'),
        customerContact: fieldError(err, 'customerContact'),
        startDate: fieldError(err, 'startDate'),
        expectedReturnDate: fieldError(err, 'expectedReturnDate'),
        actualReturnDate: fieldError(err, 'actualReturnDate'),
        status: fieldError(err, 'status'),
        notes: fieldError(err, 'notes'),
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={submitting ? undefined : onClose}
      title={isEdit ? `Edit rental ${rental?.referenceNumber}` : 'New rental'}
      description={
        isEdit
          ? 'Update customer details, dates, or status. Returning or closing a rental makes the device available again.'
          : 'Record a phone going out to a customer. Only available devices can be rented.'
      }
      size="lg"
      hideClose={submitting}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" form="rental-form" loading={submitting} icon={isEdit ? undefined : Plus}>
            {isEdit ? 'Save changes' : 'Create rental'}
          </Button>
        </>
      }
    >
      <form id="rental-form" onSubmit={handleSubmit} noValidate className="space-y-5">
        {formError && <Alert tone="danger">{formError}</Alert>}

        {isEdit ? (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-slate-400">Device</p>
              <p className="mt-0.5 text-sm font-semibold text-slate-900">
                <span className="font-mono">{rental.device?.deviceCode}</span> · {rental.device?.name}
              </p>
            </div>
            <Button variant="ghost" size="sm" onClick={() => setForm((current) => ({ ...current, status: 'RETURNED' }))}>
              Mark returned
            </Button>
          </div>
        ) : (
          <Field
            label="Device"
            htmlFor="rental-device"
            required
            error={errors.deviceId}
            hint="Only devices marked Available are listed. Devices in maintenance or already rented are excluded."
          >
            <Select
              id="rental-device"
              value={form.deviceId}
              onChange={update('deviceId')}
              error={errors.deviceId}
              disabled={submitting || availableDevices.length === 0}
            >
              <option value="">{availableDevices.length === 0 ? 'No available devices' : 'Select an available device…'}</option>
              {availableDevices.map((device) => (
                <option key={device.id} value={device.id}>
                  {device.deviceCode} · {device.name} · {device.model}
                </option>
              ))}
            </Select>
          </Field>
        )}

        {!isEdit && availableDevices.length === 0 && (
          <Alert tone="warning" icon={AlertTriangle}>
            There are no available devices right now. Return an active rental or register a new device first.{' '}
            <Link to="/devices" className="font-semibold underline underline-offset-2">
              Go to Devices
            </Link>
          </Alert>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Customer name" htmlFor="rental-customer" required error={errors.customerName}>
            <Input
              id="rental-customer"
              value={form.customerName || ''}
              onChange={update('customerName')}
              placeholder="Full name of the renter"
              error={errors.customerName}
              disabled={submitting}
            />
          </Field>
          <Field label="Contact number or email" htmlFor="rental-contact" optional error={errors.customerContact}>
            <Input
              id="rental-contact"
              value={form.customerContact || ''}
              onChange={update('customerContact')}
              placeholder="e.g. 0917 555 0102"
              error={errors.customerContact}
              disabled={submitting}
            />
          </Field>
          <Field label="Start date" htmlFor="rental-start" required error={errors.startDate}>
            <Input
              id="rental-start"
              type="date"
              value={form.startDate || ''}
              onChange={update('startDate')}
              error={errors.startDate}
              disabled={submitting}
            />
          </Field>
          <Field label="Expected return date" htmlFor="rental-due" required error={errors.expectedReturnDate}>
            <Input
              id="rental-due"
              type="date"
              value={form.expectedReturnDate || ''}
              onChange={update('expectedReturnDate')}
              error={errors.expectedReturnDate}
              disabled={submitting}
            />
          </Field>
          <Field
            label="Status"
            htmlFor="rental-status"
            required
            error={errors.status}
            hint={isEdit ? 'Choose Returned or Closed when the phone comes back.' : undefined}
          >
            <Select
              id="rental-status"
              value={form.status}
              onChange={update('status')}
              error={errors.status}
              disabled={submitting}
            >
              {(isEdit ? STATUS_OPTIONS_EDIT : STATUS_OPTIONS_NEW).map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </Field>
          {isEdit && isReleasedStatus && (
            <Field
              label="Actual return date"
              htmlFor="rental-returned"
              optional
              error={errors.actualReturnDate}
              hint="Defaults to today when left blank."
            >
              <Input
                id="rental-returned"
                type="date"
                value={form.actualReturnDate || ''}
                onChange={update('actualReturnDate')}
                error={errors.actualReturnDate}
                disabled={submitting}
              />
            </Field>
          )}
          <Field label="Notes" htmlFor="rental-notes" optional error={errors.notes} className="sm:col-span-2">
            <Textarea
              id="rental-notes"
              rows={2}
              value={form.notes || ''}
              onChange={update('notes')}
              placeholder="ID verified, accessories included, condition at pickup…"
              error={errors.notes}
              disabled={submitting}
            />
          </Field>
        </div>
      </form>
    </Modal>
  );
}

export default function RentalsPage() {
  const toast = useToast();
  const [rentals, setRentals] = useState([]);
  const [allRentals, setAllRentals] = useState([]);
  const [devices, setDevices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);
  const [statusFilter, setStatusFilter] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);

  const [formOpen, setFormOpen] = useState(false);
  const [editingRental, setEditingRental] = useState(null);
  const [returnTarget, setReturnTarget] = useState(null);
  const [returning, setReturning] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(searchInput.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const load = useCallback(
    async ({ silent = false } = {}) => {
      if (silent) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const params = {};
        if (statusFilter) params.status = statusFilter;
        if (search) params.search = search;
        const hasFilters = Object.keys(params).length > 0;
        const [listRes, allRes, devicesRes] = await Promise.all([
          api.get('/rentals', { params }),
          hasFilters ? api.get('/rentals') : Promise.resolve(null),
          api.get('/devices'),
        ]);
        setRentals(listRes.data.items || []);
        setAllRentals((allRes || listRes).data.items || []);
        setDevices(devicesRes.data.items || []);
        setHasLoadedOnce(true);
      } catch (err) {
        setError(errorMessage(err, 'Could not load rentals.'));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [statusFilter, search],
  );

  useEffect(() => {
    load();
  }, [load]);

  const stats = useMemo(() => {
    const active = allRentals.filter((rental) => ['RENTED', 'MAINTENANCE'].includes(rental.status));
    const rented = active.filter((rental) => rental.status === 'RENTED');
    const maintenance = active.filter((rental) => rental.status === 'MAINTENANCE');
    const overdue = active.filter(isOverdue);
    const returned = allRentals.filter((rental) => rental.status === 'RETURNED');
    return { active: active.length, rented: rented.length, maintenance: maintenance.length, overdue: overdue.length, returned: returned.length };
  }, [allRentals]);

  const hasFilters = Boolean(statusFilter || search);

  const clearFilters = () => {
    setStatusFilter('');
    setSearchInput('');
    setSearch('');
  };

  const openCreate = () => {
    setEditingRental(null);
    setFormOpen(true);
  };

  const openEdit = (rental) => {
    setEditingRental(rental);
    setFormOpen(true);
  };

  const handleQuickReturn = async () => {
    if (!returnTarget) return;
    setReturning(true);
    try {
      const response = await api.put(`/rentals/${returnTarget.id}`, {
        status: 'RETURNED',
        actualReturnDate: new Date().toISOString(),
      });
      const saved = response.data.rental;
      toast.success(
        `Rental ${saved.referenceNumber} marked returned. ${saved.device?.deviceCode || 'The device'} is available again.`,
      );
      setReturnTarget(null);
      load({ silent: true });
    } catch (err) {
      toast.error(errorMessage(err, 'Could not return the rental.'));
    } finally {
      setReturning(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Rental Management"
        description="Track which phones are with customers, what is due back, and which units are in maintenance."
        actions={
          <>
            <Button variant="secondary" icon={RefreshCw} loading={refreshing} onClick={() => load({ silent: true })}>
              Refresh
            </Button>
            <Button icon={Plus} onClick={openCreate}>
              New rental
            </Button>
          </>
        }
      />

      <div className="space-y-5">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <SummaryChip icon={ClipboardList} label="Active rentals" value={stats.active} tone="blue" hint={`${stats.rented} rented`} />
          <SummaryChip icon={AlertTriangle} label="Overdue" value={stats.overdue} tone={stats.overdue > 0 ? 'red' : 'slate'} hint={stats.overdue > 0 ? 'follow up' : 'none'} />
          <SummaryChip icon={Wrench} label="In maintenance" value={stats.maintenance} tone="amber" />
          <SummaryChip icon={CheckCircle2} label="Returned" value={stats.returned} tone="green" />
        </div>

        <Card className="p-3.5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
              <Input
                type="search"
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
                placeholder="Search reference, customer, contact, or device…"
                className="pl-9"
                aria-label="Search rentals"
              />
            </div>
            <div className="flex items-center gap-2 sm:shrink-0">
              <Select
                value={statusFilter}
                onChange={(event) => setStatusFilter(event.target.value)}
                aria-label="Filter by rental status"
                className="sm:w-48"
              >
                <option value="">All statuses</option>
                <option value="RENTED">Rented</option>
                <option value="MAINTENANCE">Maintenance</option>
                <option value="RETURNED">Returned</option>
                <option value="AVAILABLE">Closed</option>
              </Select>
              {hasFilters && (
                <Button variant="ghost" size="sm" icon={X} onClick={clearFilters}>
                  Clear
                </Button>
              )}
            </div>
          </div>
        </Card>

        {error && rentals.length === 0 ? (
          <ErrorBlock message={error} onRetry={() => load()} />
        ) : (
          <Card className="overflow-hidden">
            {loading && !hasLoadedOnce ? (
              <div className="divide-y divide-slate-100">
                {[0, 1, 2, 3, 4].map((row) => (
                  <div key={row} className="flex items-center gap-4 px-4 py-4">
                    <div className="h-3.5 w-32 animate-pulse rounded bg-slate-200/80" />
                    <div className="h-3.5 w-28 animate-pulse rounded bg-slate-100" />
                    <div className="hidden h-3.5 w-36 animate-pulse rounded bg-slate-100 sm:block" />
                    <div className="ml-auto h-5 w-20 animate-pulse rounded-full bg-slate-100" />
                  </div>
                ))}
              </div>
            ) : rentals.length === 0 ? (
              hasFilters ? (
                <EmptyState
                  icon={Search}
                  title="No rentals match these filters"
                  message="Try a different search term or status, or clear the filters."
                  action={
                    <Button variant="secondary" icon={X} onClick={clearFilters}>
                      Clear filters
                    </Button>
                  }
                />
              ) : (
                <EmptyState
                  icon={ClipboardList}
                  title="No rentals yet"
                  message="When a customer takes a phone, create a rental here. The device is marked Rented until it comes back."
                  action={
                    <Button icon={Plus} onClick={openCreate}>
                      New rental
                    </Button>
                  }
                />
              )
            ) : (
              <div className={cx('overflow-x-auto', refreshing && 'opacity-60 transition')}>
                <table className="min-w-full divide-y divide-slate-200">
                  <thead className="bg-slate-50/80">
                    <tr>
                      <th scope="col" className="table-head">Reference</th>
                      <th scope="col" className="table-head">Device</th>
                      <th scope="col" className="table-head">Customer</th>
                      <th scope="col" className="table-head">Start</th>
                      <th scope="col" className="table-head">Due back</th>
                      <th scope="col" className="table-head">Returned</th>
                      <th scope="col" className="table-head">Status</th>
                      <th scope="col" className="table-head text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {rentals.map((rental) => {
                      const overdue = isOverdue(rental);
                      const active = ['RENTED', 'MAINTENANCE'].includes(rental.status);
                      return (
                        <tr key={rental.id} className={cx('transition hover:bg-slate-50/70', overdue && 'bg-red-50/30')}>
                          <td className="table-cell align-top">
                            <p className="font-mono text-xs font-semibold text-slate-800">{rental.referenceNumber}</p>
                            <p className="mt-0.5 text-[11px] text-slate-400">by {rental.createdBy?.name || 'admin'}</p>
                          </td>
                          <td className="table-cell align-top">
                            <Link
                              to={`/devices/${rental.deviceId}`}
                              className="font-mono text-[13px] font-semibold text-slate-900 hover:text-brand-600"
                            >
                              {rental.device?.deviceCode}
                            </Link>
                            <p className="max-w-[170px] truncate text-xs text-slate-500">{rental.device?.name}</p>
                          </td>
                          <td className="table-cell align-top">
                            <p className="text-sm font-medium text-slate-800">{rental.customerName}</p>
                            {rental.customerContact && <p className="text-xs text-slate-500">{rental.customerContact}</p>}
                          </td>
                          <td className="table-cell align-top text-slate-600">{formatDate(rental.startDate)}</td>
                          <td className="table-cell align-top">
                            <span className={cx(overdue ? 'font-semibold text-red-600' : 'text-slate-600')}>
                              {formatDate(rental.expectedReturnDate)}
                            </span>
                            {overdue && (
                              <p className="mt-0.5 flex items-center gap-1 text-[11px] font-semibold text-red-600">
                                <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                                {pluralize(daysOverdue(rental.expectedReturnDate), 'day')} overdue
                              </p>
                            )}
                          </td>
                          <td className="table-cell align-top text-slate-600">
                            {rental.actualReturnDate ? (
                              <span title={formatDateTime(rental.actualReturnDate)}>{formatDate(rental.actualReturnDate)}</span>
                            ) : (
                              <span className="text-slate-300">—</span>
                            )}
                          </td>
                          <td className="table-cell align-top">
                            <RentalStatusBadge status={rental.status} />
                          </td>
                          <td className="table-cell align-top text-right">
                            <div className="inline-flex items-center gap-1.5">
                              {active && (
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  icon={RotateCcw}
                                  onClick={() => setReturnTarget(rental)}
                                >
                                  Return
                                </Button>
                              )}
                              <button
                                type="button"
                                onClick={() => openEdit(rental)}
                                className="rounded-lg p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                                aria-label={`Edit rental ${rental.referenceNumber}`}
                                title="Edit rental"
                              >
                                <Edit3 className="h-4 w-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        )}

        <p className="flex items-center justify-center gap-2 text-[11px] text-slate-400">
          <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
          Creating or returning a rental automatically updates the device’s availability.
        </p>
      </div>

      <RentalFormModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        rental={editingRental}
        devices={devices}
        onSaved={() => load({ silent: true })}
      />

      <ConfirmDialog
        open={Boolean(returnTarget)}
        onClose={() => setReturnTarget(null)}
        onConfirm={handleQuickReturn}
        title="Mark rental as returned?"
        confirmLabel="Mark returned"
        variant="primary"
        loading={returning}
      >
        <div className="space-y-2 text-sm leading-relaxed text-slate-600">
          <p>
            Rental <span className="font-mono font-semibold text-slate-800">{returnTarget?.referenceNumber}</span> for{' '}
            <span className="font-semibold text-slate-800">{returnTarget?.customerName}</span> will be closed with
            today as the actual return date.
          </p>
          <p className="rounded-lg bg-slate-50 px-3 py-2 text-[13px] ring-1 ring-inset ring-slate-200">
            <span className="font-mono font-semibold">{returnTarget?.device?.deviceCode}</span> will be marked{' '}
            <span className="font-semibold">Available</span> for the next customer. You can change the return date
            afterwards with Edit.
          </p>
        </div>
      </ConfirmDialog>
    </div>
  );
}
