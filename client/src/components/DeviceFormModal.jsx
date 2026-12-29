import { useEffect, useState } from 'react';
import { Save, Smartphone } from 'lucide-react';
import { api, errorMessage, fieldError } from '../lib/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { Alert, Button, Field, Input, Modal, Textarea } from './ui.jsx';

const EMPTY = {
  name: '',
  model: '',
  androidVersion: '',
  deviceCode: '',
  serialNumber: '',
  notes: '',
};

/**
 * Create or edit a device inventory record. Provider assignment is automatic:
 * new devices use the shop's active provider; editing never changes provider.
 */
export default function DeviceFormModal({ open, onClose, device = null, onSaved }) {
  const { provider } = useAuth();
  const toast = useToast();
  const isEdit = Boolean(device);
  const [form, setForm] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setErrors({});
    setFormError(null);
    if (device) {
      setForm({
        name: device.name || '',
        model: device.model || '',
        androidVersion: device.androidVersion || '',
        deviceCode: device.deviceCode || '',
        serialNumber: device.serialNumber || '',
        notes: device.notes || '',
      });
    } else {
      setForm(EMPTY);
    }
  }, [open, device]);

  const update = (field) => (event) => {
    const { value } = event.target;
    setForm((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
  };

  const validate = () => {
    const next = {};
    if (form.name.trim().length < 2) next.name = 'Enter a device name (at least 2 characters).';
    if (!form.model.trim()) next.model = 'Model is required.';
    if (!form.androidVersion.trim()) next.androidVersion = 'Android version is required.';
    if (!isEdit && form.deviceCode.trim() && !/^[A-Za-z0-9][A-Za-z0-9-]{2,23}$/.test(form.deviceCode.trim())) {
      next.deviceCode = 'Use 3–24 letters, numbers, or hyphens (for example PHONE-011).';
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
      name: form.name.trim(),
      model: form.model.trim(),
      androidVersion: form.androidVersion.trim(),
      serialNumber: form.serialNumber.trim() || null,
      notes: form.notes.trim() || null,
    };
    if (!isEdit) payload.deviceCode = form.deviceCode.trim() || undefined;

    setSubmitting(true);
    try {
      const response = isEdit
        ? await api.put(`/devices/${device.id}`, payload)
        : await api.post('/devices', payload);
      const saved = response.data.device;
      toast.success(
        isEdit ? `Device ${saved.deviceCode} updated.` : `Device ${saved.deviceCode} registered for Android Enterprise enrollment.`,
      );
      onSaved?.(saved);
      onClose?.();
    } catch (err) {
      setFormError(errorMessage(err, 'Could not save the device.'));
      setErrors({
        name: fieldError(err, 'name'),
        model: fieldError(err, 'model'),
        androidVersion: fieldError(err, 'androidVersion'),
        deviceCode: fieldError(err, 'deviceCode'),
        serialNumber: fieldError(err, 'serialNumber'),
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
      title={isEdit ? `Edit ${device?.deviceCode}` : 'Register a device'}
      description={
        isEdit
          ? 'Update inventory details. Provider and enrollment state are not changed by editing.'
          : 'Add a rental phone to your inventory. You can enroll and assign a policy afterwards.'
      }
      size="lg"
      hideClose={submitting}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" form="device-form" icon={Save} loading={submitting}>
            {isEdit ? 'Save changes' : 'Register device'}
          </Button>
        </>
      }
    >
      <form id="device-form" onSubmit={handleSubmit} noValidate className="space-y-5">
        {formError && <Alert tone="danger">{formError}</Alert>}

        {!isEdit && (
          <Alert tone="info" icon={Smartphone}>
            {provider.androidConfigured ? (
              <>
                <span className="font-semibold">Android Enterprise is connected.</span> After registering, create an
                enrollment QR and scan it on the factory-reset phone to enroll it as a fully managed device.
              </>
            ) : (
              <>
                <span className="font-semibold">Android Enterprise is not connected yet.</span> You can register the
                device now; it stays Not enrolled until you save your Google service-account key and bind an
                enterprise in Settings.
              </>
            )}
          </Alert>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Device name" htmlFor="device-name" required error={errors.name} className="sm:col-span-2">
            <Input
              id="device-name"
              value={form.name}
              onChange={update('name')}
              placeholder="e.g. Counter A1 or Phone for daily rental"
              error={errors.name}
              disabled={submitting}
              autoFocus
            />
          </Field>

          <Field label="Model" htmlFor="device-model" required error={errors.model}>
            <Input
              id="device-model"
              value={form.model}
              onChange={update('model')}
              placeholder="e.g. Samsung Galaxy A15"
              error={errors.model}
              disabled={submitting}
            />
          </Field>

          <Field label="Android version" htmlFor="device-android" required error={errors.androidVersion}>
            <Input
              id="device-android"
              value={form.androidVersion}
              onChange={update('androidVersion')}
              placeholder="e.g. 14"
              error={errors.androidVersion}
              disabled={submitting}
            />
          </Field>

          <Field
            label="Device code"
            htmlFor="device-code"
            optional={!isEdit}
            error={errors.deviceCode}
            hint={
              isEdit
                ? 'Device codes are permanent identifiers used in rentals and the audit log.'
                : 'Leave blank to generate the next code automatically (PHONE-001, PHONE-002, …).'
            }
          >
            <Input
              id="device-code"
              value={form.deviceCode}
              onChange={update('deviceCode')}
              placeholder="Auto-generated"
              error={errors.deviceCode}
              disabled={submitting || isEdit}
              className={isEdit ? 'font-mono uppercase' : 'font-mono uppercase placeholder:normal-case placeholder:font-sans'}
            />
          </Field>

          <Field label="Serial number" htmlFor="device-serial" optional error={errors.serialNumber}>
            <Input
              id="device-serial"
              value={form.serialNumber}
              onChange={update('serialNumber')}
              placeholder="From the box or Settings → About phone"
              error={errors.serialNumber}
              disabled={submitting}
            />
          </Field>

          <Field label="Notes" htmlFor="device-notes" optional error={errors.notes} className="sm:col-span-2">
            <Textarea
              id="device-notes"
              rows={3}
              value={form.notes}
              onChange={update('notes')}
              placeholder="Included accessories, condition, or anything staff should know."
              error={errors.notes}
              disabled={submitting}
            />
          </Field>
        </div>
      </form>
    </Modal>
  );
}
