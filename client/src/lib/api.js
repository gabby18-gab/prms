import axios from 'axios';

/**
 * Shared Axios instance for the PRMS REST API.
 * The session lives in an HttpOnly cookie, so no token is ever kept in JS.
 */
export const api = axios.create({
  baseURL: '/api',
  withCredentials: true,
  timeout: 45000,
  headers: { 'Content-Type': 'application/json' },
});

let unauthorizedHandler = null;

/** Registers a callback fired when an authenticated request returns 401. */
export function setUnauthorizedHandler(handler) {
  unauthorizedHandler = handler;
}

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const url = String(error.config?.url || '');
    const status = error.response?.status || 0;
    const serverError = error.response?.data?.error;

    const isAuthProbe = url.startsWith('/auth/login') || url.startsWith('/auth/me');
    if (status === 401 && !isAuthProbe && unauthorizedHandler) {
      unauthorizedHandler();
    }

    let message = serverError?.message;
    if (!message) {
      if (error.code === 'ECONNABORTED') {
        message = 'The request timed out. The server may be busy — please try again.';
      } else if (!error.response) {
        message = 'Cannot reach the PRMS server. Check that the backend is running and try again.';
      } else if (status === 413) {
        message = 'The request is too large.';
      } else {
        message = 'Something went wrong. Please try again.';
      }
    }

    return Promise.reject({
      message,
      code: serverError?.code || (error.response ? 'REQUEST_FAILED' : 'NETWORK_ERROR'),
      status,
      details: serverError?.details || null,
      isNetworkError: !error.response,
      original: error,
    });
  },
);

/** True when an error came from the API with a normalized shape. */
export function isApiError(error) {
  return Boolean(error && typeof error === 'object' && 'message' in error && 'code' in error);
}

export function errorMessage(error, fallback = 'Something went wrong. Please try again.') {
  if (isApiError(error)) return error.message || fallback;
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

export function fieldError(error, field) {
  const details = isApiError(error) ? error.details : null;
  if (!details) return null;
  if (Array.isArray(details[field])) return details[field][0] || null;
  if (typeof details[field] === 'string') return details[field];
  return null;
}

/** Returns the first validation message for a field, including nested keys like "applications.0.access". */
export function nestedFieldError(error, prefix) {
  const details = isApiError(error) ? error.details : null;
  if (!details) return null;
  const match = Object.keys(details).find((key) => key === prefix || key.startsWith(`${prefix}.`));
  if (!match) return null;
  const value = details[match];
  return Array.isArray(value) ? value[0] : value;
}
