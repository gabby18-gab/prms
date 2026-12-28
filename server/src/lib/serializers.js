export function serializeAdmin(admin) {
  if (!admin) return null;
  return {
    id: admin.id,
    name: admin.name,
    email: admin.email,
    role: admin.role,
    lastLoginAt: admin.lastLoginAt,
    createdAt: admin.createdAt,
    updatedAt: admin.updatedAt,
  };
}

export function serializeDevice(device, { includeQr = false } = {}) {
  if (!device) return null;
  const { enrollmentQrData, ...rest } = device;
  return {
    ...rest,
    enrollmentQrAvailable: Boolean(enrollmentQrData),
    ...(includeQr ? { enrollmentQrData } : {}),
  };
}

export function serializePolicy(policy) {
  if (!policy) return null;
  return {
    id: policy.id,
    name: policy.name,
    description: policy.description,
    strictAllowlist: policy.strictAllowlist,
    version: policy.version,
    createdById: policy.createdById,
    createdAt: policy.createdAt,
    updatedAt: policy.updatedAt,
    applications: (policy.applications || [])
      .map((entry) => ({
        id: entry.id,
        access: entry.access,
        managedConfiguration: entry.managedConfiguration ?? null,
        application: entry.application
          ? {
              id: entry.application.id,
              packageName: entry.application.packageName,
              appName: entry.application.appName,
              category: entry.application.category,
            }
          : undefined,
      }))
      .sort((a, b) => {
        if (a.access !== b.access) return a.access === 'BLOCKED' ? -1 : 1;
        return (a.application?.appName || '').localeCompare(b.application?.appName || '');
      }),
  };
}
