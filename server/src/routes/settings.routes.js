import { Router } from 'express';
import { env } from '../config/env.js';
import { requireAuth } from '../middleware/auth.js';
import { parse } from '../lib/validation.js';
import {
  activateProviderSchema,
  androidCompleteSignupSchema,
  androidConfigSchema,
  androidSignupSchema,
  changePasswordSchema,
  updateProfileSchema,
  updateRestrictionDefaultsSchema,
  updateShopSchema,
} from '../validators/schemas.js';
import { writeAudit } from '../lib/audit.js';
import {
  changePassword,
  getRestrictionDefaults,
  getSecurityInfo,
  getSettingsBundle,
  getShopInfo,
  revokeOtherSessions,
  updateProfile,
  updateRestrictionDefaults,
  updateShopInfo,
} from '../services/settings.service.js';
import {
  completeAndroidSignup,
  getProviderSummary,
  saveAndroidConfiguration,
  setActiveProvider,
  startAndroidSignup,
  verifyAndroidConnection,
} from '../services/providerConfig.service.js';

const router = Router();
router.use(requireAuth);

router.get('/', async (req, res) => {
  res.json(await getSettingsBundle(req.admin, req.session.id, req));
});

router.put('/profile', async (req, res) => {
  const data = parse(updateProfileSchema, req.body);
  const admin = await updateProfile(req.admin.id, data, req);
  res.json({ admin, message: 'Profile updated.' });
});

router.put('/password', async (req, res) => {
  const data = parse(changePasswordSchema, req.body);
  const result = await changePassword(req.admin.id, data, req);
  res.json(result);
});

router.put('/shop', async (req, res) => {
  const data = parse(updateShopSchema, req.body);
  const shop = await updateShopInfo(data, req);
  res.json({ shop, message: 'Shop information saved.' });
});

router.get('/restrictions', async (_req, res) => {
  res.json({ restrictionDefaults: await getRestrictionDefaults() });
});

router.put('/restrictions', async (req, res) => {
  const data = parse(updateRestrictionDefaultsSchema, req.body);
  const restrictionDefaults = await updateRestrictionDefaults(data, req);
  res.json({ restrictionDefaults, message: 'Default restriction settings saved.' });
});

router.get('/security', async (req, res) => {
  res.json({ security: await getSecurityInfo(req.admin.id) });
});

router.post('/sessions/revoke-others', async (req, res) => {
  const result = await revokeOtherSessions(req.admin.id, req.session.id, req);
  res.json({ ...result, message: `${result.revokedCount} other session(s) signed out.` });
});

// ── Device management provider configuration ─────────────────
function requestOrigin(req) {
  const forwarded = String(req.get('x-forwarded-proto') || '').split(',')[0].trim();
  const protocol = env.trustProxy > 0 && forwarded ? forwarded : req.protocol;
  return `${protocol}://${req.get('host')}`;
}

router.put('/provider/active', async (req, res) => {
  const { provider } = parse(activateProviderSchema, req.body);
  const activeProvider = await setActiveProvider(provider);
  await writeAudit({
    adminId: req.admin.id,
    action: 'PROVIDER_ACTIVATED',
    entityType: 'provider',
    entityId: activeProvider,
    description:
      activeProvider === 'DEMO'
        ? 'Activated DEMO provider mode. New devices will be registered as simulation-only devices.'
        : 'Activated Android Enterprise mode. New devices will require Android Management enrollment.',
    metadata: { provider: activeProvider },
    req,
  });
  const summary = await getProviderSummary(req);
  res.json({
    activeProvider,
    message:
      activeProvider === 'DEMO'
        ? 'DEMO mode is active. New devices are simulation-only. Existing devices keep their original provider.'
        : summary.android.configured
          ? 'Android Enterprise is active for new device registrations. Existing devices keep their original provider.'
          : 'Android Enterprise is selected for new devices. Save your Google service-account key and bind an enterprise to start enrolling phones.',
    provider: summary,
  });
});

router.put('/provider/android', async (req, res) => {
  const data = parse(androidConfigSchema, req.body);
  const outcome = await saveAndroidConfiguration(data);
  await writeAudit({
    adminId: req.admin.id,
    action: 'PROVIDER_CONFIG_UPDATED',
    entityType: 'provider',
    entityId: 'ANDROID_MANAGEMENT',
    description: 'Updated Android Enterprise provider configuration.',
    metadata: {
      credentialsUpdated: Boolean(data.serviceAccountJson),
      enterpriseName: outcome.row.enterpriseName,
      projectId: outcome.row.projectId,
      verified: Boolean(outcome.verified),
    },
    req,
  });
  res.json({
    saved: true,
    verified: Boolean(outcome.verified),
    verificationError: outcome.verificationError || null,
    message: outcome.verified
      ? outcome.verified.message
      : outcome.verificationError || 'Configuration saved. Add an enterprise name to verify the connection.',
    provider: await getProviderSummary(req),
  });
});

router.post('/provider/android/verify', async (req, res) => {
  const result = await verifyAndroidConnection();
  await writeAudit({
    adminId: req.admin.id,
    action: 'PROVIDER_VERIFIED',
    entityType: 'provider',
    entityId: 'ANDROID_MANAGEMENT',
    description: 'Verified Android Enterprise connection with the Android Management API.',
    metadata: { enterpriseName: result.enterpriseName },
    req,
  });
  res.json({ message: result.message, verification: result, provider: await getProviderSummary(req) });
});

router.post('/provider/android/signup', async (req, res) => {
  const data = parse(androidSignupSchema, req.body);
  const result = await startAndroidSignup(data.callbackUrl, { origin: requestOrigin(req) });
  await writeAudit({
    adminId: req.admin.id,
    action: 'PROVIDER_SIGNUP_STARTED',
    entityType: 'provider',
    entityId: 'ANDROID_MANAGEMENT',
    description: 'Started Google Android Enterprise sign-up flow.',
    metadata: { callbackUrl: result.callbackUrl, signupUrlName: result.signupUrlName },
    req,
  });
  res.json({
    ...result,
    message: 'Open the Google sign-up URL, complete the wizard, then return here to finish binding the enterprise.',
    provider: await getProviderSummary(req),
  });
});

router.post('/provider/android/complete-signup', async (req, res) => {
  const data = parse(androidCompleteSignupSchema, req.body);
  const result = await completeAndroidSignup(data);
  await writeAudit({
    adminId: req.admin.id,
    action: 'PROVIDER_ENTERPRISE_BOUND',
    entityType: 'provider',
    entityId: 'ANDROID_MANAGEMENT',
    description: `Bound Android Enterprise ${result.enterpriseName} to PRMS.`,
    metadata: { enterpriseName: result.enterpriseName },
    req,
  });
  res.json({
    ...result,
    message: `Enterprise ${result.enterpriseName} is bound. You can now activate Android Enterprise mode.`,
    provider: await getProviderSummary(req),
  });
});

export default router;
