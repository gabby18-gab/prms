const DATE_TIME = new Intl.DateTimeFormat(undefined, {
  year: 'numeric',
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});

const DATE_ONLY = new Intl.DateTimeFormat(undefined, {
  year: 'numeric',
  month: 'short',
  day: 'numeric',
});

export function cx(...values) {
  return values.filter(Boolean).join(' ');
}

export function formatDateTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return DATE_TIME.format(date);
}

export function formatDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return DATE_ONLY.format(date);
}

/** Returns a friendly relative time such as "5 min ago". */
export function timeAgo(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  const diffMs = Date.now() - date.getTime();
  const future = diffMs < 0;
  const seconds = Math.round(Math.abs(diffMs) / 1000);

  let text;
  if (seconds < 45) text = 'just now';
  else if (seconds < 3600) text = `${Math.round(seconds / 60)} min`;
  else if (seconds < 86400) text = `${Math.round(seconds / 3600)} hr`;
  else if (seconds < 86400 * 30) text = `${Math.round(seconds / 86400)} d`;
  else return formatDate(value);

  if (text === 'just now') return text;
  return future ? `in ${text}` : `${text} ago`;
}

/** Formats a date as yyyy-mm-dd in local time for <input type="date">. */
export function toDateInput(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function addDays(days, from = new Date()) {
  const date = new Date(from);
  date.setDate(date.getDate() + days);
  return date;
}

/** Number of whole days a rental is past its expected return date (0 if not overdue). */
export function daysOverdue(expectedReturnDate) {
  if (!expectedReturnDate) return 0;
  const due = new Date(expectedReturnDate);
  if (Number.isNaN(due.getTime())) return 0;
  const diff = Date.now() - due.getTime();
  if (diff <= 0) return 0;
  return Math.max(1, Math.floor(diff / (24 * 60 * 60 * 1000)));
}

export function isOverdue(rental) {
  return Boolean(
    rental?.status === 'RENTED' &&
      rental?.expectedReturnDate &&
      new Date(rental.expectedReturnDate).getTime() < Date.now(),
  );
}

export function pluralize(count, singular, plural) {
  return `${count} ${count === 1 ? singular : plural || `${singular}s`}`;
}

/** Client-side mirror of the server's Android package-name rule. */
export const ANDROID_PACKAGE_RE = /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/;

export function isValidPackageName(value) {
  return ANDROID_PACKAGE_RE.test(String(value || '').trim());
}

export const ACTION_LABELS = {
  AUTH_LOGIN: 'Signed in',
  AUTH_LOGOUT: 'Signed out',
  PROFILE_UPDATED: 'Profile updated',
  PASSWORD_CHANGED: 'Password changed',
  SESSIONS_REVOKED: 'Sessions revoked',
  DEVICE_REGISTERED: 'Device registered',
  DEVICE_UPDATED: 'Device updated',
  DEVICE_RETIRED: 'Device retired',
  DEVICE_ENROLLMENT_DEMO: 'Demo enrollment simulated',
  DEVICE_ENROLLMENT_TOKEN_CREATED: 'Enrollment QR created',
  DEVICE_ENROLLMENT_REFRESH: 'Enrollment checked',
  POLICY_CREATED: 'Policy created',
  POLICY_UPDATED: 'Policy updated',
  POLICY_DELETED: 'Policy deleted',
  POLICY_ASSIGNED: 'Policy assigned',
  POLICY_UNASSIGNED: 'Policy unassigned',
  POLICY_SYNC: 'Policy sync',
  GROUP_CREATED: 'Group created',
  GROUP_UPDATED: 'Group updated',
  GROUP_DELETED: 'Group deleted',
  APPLICATION_CREATED: 'App added',
  RENTAL_CREATED: 'Rental created',
  RENTAL_UPDATED: 'Rental updated',
  RENTAL_RETURNED: 'Rental returned',
  SHOP_INFO_UPDATED: 'Shop info updated',
  RESTRICTION_DEFAULTS_UPDATED: 'Restriction defaults updated',
  PROVIDER_ACTIVATED: 'Provider mode changed',
  PROVIDER_CONFIG_UPDATED: 'Provider config updated',
  PROVIDER_VERIFIED: 'Provider verified',
  PROVIDER_SIGNUP_STARTED: 'Google sign-up started',
  PROVIDER_ENTERPRISE_BOUND: 'Enterprise bound',
};

export function actionLabel(action) {
  return ACTION_LABELS[action] || action;
}
