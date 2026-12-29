import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverRoot = path.resolve(__dirname, '../..');

dotenv.config({ path: path.join(serverRoot, '.env') });

function required(name) {
  const value = process.env[name];
  if (!value || !value.trim()) {
    throw new Error(`Missing required environment variable: ${name}. Copy server/.env.example to server/.env and fill it in.`);
  }
  return value.trim();
}

function parseOrigins(value) {
  return String(value || 'http://localhost:5173')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
}

const encryptionKey = required('PROVIDER_ENCRYPTION_KEY');
if (Buffer.from(encryptionKey, 'base64').length !== 32) {
  throw new Error('PROVIDER_ENCRYPTION_KEY must be a base64-encoded 32-byte key.');
}

// PRMS is real-device-first: Android Enterprise (Android Management API) is the
// only provider used for new devices. The clearly-labelled DEMO simulation is
// an optional training aid that must be enabled explicitly with ENABLE_DEMO_MODE=true.
const enableDemoMode = process.env.ENABLE_DEMO_MODE === 'true';
const requestedProvider = String(process.env.DEVICE_PROVIDER || 'ANDROID_MANAGEMENT').toUpperCase();

export const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  isProduction: process.env.NODE_ENV === 'production',
  isTest: process.env.NODE_ENV === 'test',
  port: Number(process.env.PORT || 5000),
  serverRoot,
  clientDist: path.resolve(serverRoot, '../client/dist'),
  databaseUrl: required('DATABASE_URL'),
  clientOrigins: parseOrigins(process.env.CLIENT_ORIGIN),
  sessionTtlHours: Number(process.env.SESSION_TTL_HOURS || 12),
  cookieSecure: process.env.COOKIE_SECURE === 'true',
  providerEncryptionKey: encryptionKey,
  defaultDeviceProvider: enableDemoMode && requestedProvider === 'DEMO' ? 'DEMO' : 'ANDROID_MANAGEMENT',
  enableDemoMode,
  adminEmail: process.env.ADMIN_EMAIL || 'admin@prms.local',
  adminPassword: process.env.ADMIN_PASSWORD || '',
  adminName: process.env.ADMIN_NAME || 'Shop Administrator',
  seedDemoData: enableDemoMode && process.env.SEED_DEMO_DATA === 'true',
  trustProxy: Number(process.env.TRUST_PROXY || 0),
  android: {
    projectId: process.env.GOOGLE_CLOUD_PROJECT_ID || '',
    enterpriseName: process.env.ANDROID_ENTERPRISE_NAME || '',
    serviceAccountJson: process.env.GOOGLE_SERVICE_ACCOUNT_JSON || '',
  },
  onlineThresholdMinutes: Number(process.env.ONLINE_THRESHOLD_MINUTES || 15),
  sessionCookieName: 'prms_session',
};
