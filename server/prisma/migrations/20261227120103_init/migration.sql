-- CreateEnum
CREATE TYPE "AdminRole" AS ENUM ('ADMIN');

-- CreateEnum
CREATE TYPE "ManagementProvider" AS ENUM ('UNMANAGED', 'DEMO', 'ANDROID_MANAGEMENT');

-- CreateEnum
CREATE TYPE "EnrollmentStatus" AS ENUM ('NOT_ENROLLED', 'PENDING', 'ENROLLED', 'FAILED');

-- CreateEnum
CREATE TYPE "ConnectionStatus" AS ENUM ('ONLINE', 'OFFLINE', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "DeviceAvailability" AS ENUM ('AVAILABLE', 'RENTED', 'MAINTENANCE');

-- CreateEnum
CREATE TYPE "SyncStatus" AS ENUM ('NOT_CONFIGURED', 'PENDING', 'SYNCED', 'FAILED', 'DEMO_SIMULATED');

-- CreateEnum
CREATE TYPE "AppAccess" AS ENUM ('ALLOWED', 'BLOCKED');

-- CreateEnum
CREATE TYPE "RentalStatus" AS ENUM ('AVAILABLE', 'RENTED', 'RETURNED', 'MAINTENANCE');

-- CreateEnum
CREATE TYPE "ProviderType" AS ENUM ('DEMO', 'ANDROID_MANAGEMENT');

-- CreateTable
CREATE TABLE "admins" (
    "id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "email" VARCHAR(190) NOT NULL,
    "passwordHash" VARCHAR(255) NOT NULL,
    "role" "AdminRole" NOT NULL DEFAULT 'ADMIN',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "lastLoginAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "admins_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sessions" (
    "id" UUID NOT NULL,
    "adminId" UUID NOT NULL,
    "tokenHash" VARCHAR(64) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "ipAddress" VARCHAR(64),
    "userAgent" VARCHAR(500),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "devices" (
    "id" UUID NOT NULL,
    "deviceCode" VARCHAR(24) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "model" VARCHAR(120) NOT NULL,
    "androidVersion" VARCHAR(40) NOT NULL,
    "serialNumber" VARCHAR(80),
    "notes" TEXT,
    "managementProvider" "ManagementProvider" NOT NULL DEFAULT 'UNMANAGED',
    "providerDeviceName" VARCHAR(255),
    "enrollmentStatus" "EnrollmentStatus" NOT NULL DEFAULT 'NOT_ENROLLED',
    "connectionStatus" "ConnectionStatus" NOT NULL DEFAULT 'UNKNOWN',
    "availability" "DeviceAvailability" NOT NULL DEFAULT 'AVAILABLE',
    "lastSyncAt" TIMESTAMP(3),
    "lastStatusReportAt" TIMESTAMP(3),
    "enrollmentTokenName" VARCHAR(255),
    "enrollmentTokenExpiresAt" TIMESTAMP(3),
    "enrollmentQrData" TEXT,
    "failureReason" TEXT,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "devices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "device_groups" (
    "id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "description" TEXT,
    "policyId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "device_groups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "device_group_members" (
    "deviceId" UUID NOT NULL,
    "groupId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "device_group_members_pkey" PRIMARY KEY ("deviceId","groupId")
);

-- CreateTable
CREATE TABLE "applications" (
    "id" UUID NOT NULL,
    "packageName" VARCHAR(200) NOT NULL,
    "appName" VARCHAR(120) NOT NULL,
    "category" VARCHAR(80),
    "description" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "applications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app_policies" (
    "id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "description" TEXT,
    "strictAllowlist" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "app_policies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "policy_applications" (
    "id" UUID NOT NULL,
    "policyId" UUID NOT NULL,
    "applicationId" UUID NOT NULL,
    "access" "AppAccess" NOT NULL,
    "managedConfiguration" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "policy_applications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "device_policies" (
    "id" UUID NOT NULL,
    "deviceId" UUID NOT NULL,
    "policyId" UUID NOT NULL,
    "desiredVersion" INTEGER NOT NULL,
    "appliedVersion" INTEGER,
    "providerPolicyName" VARCHAR(255),
    "providerPolicyVersion" VARCHAR(64),
    "syncStatus" "SyncStatus" NOT NULL DEFAULT 'NOT_CONFIGURED',
    "syncMessage" TEXT,
    "lastAttemptAt" TIMESTAMP(3),
    "lastSyncedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "device_policies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rentals" (
    "id" UUID NOT NULL,
    "referenceNumber" VARCHAR(40) NOT NULL,
    "deviceId" UUID NOT NULL,
    "customerName" VARCHAR(120) NOT NULL,
    "customerContact" VARCHAR(120),
    "startDate" TIMESTAMP(3) NOT NULL,
    "expectedReturnDate" TIMESTAMP(3) NOT NULL,
    "actualReturnDate" TIMESTAMP(3),
    "status" "RentalStatus" NOT NULL DEFAULT 'RENTED',
    "notes" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "rentals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" UUID NOT NULL,
    "adminId" UUID,
    "action" VARCHAR(80) NOT NULL,
    "entityType" VARCHAR(60),
    "entityId" VARCHAR(120),
    "description" TEXT NOT NULL,
    "metadata" JSONB,
    "ipAddress" VARCHAR(64),
    "userAgent" VARCHAR(500),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "provider_configurations" (
    "id" UUID NOT NULL,
    "provider" "ProviderType" NOT NULL,
    "enterpriseName" VARCHAR(120),
    "projectId" VARCHAR(120),
    "callbackUrl" VARCHAR(500),
    "credentialCiphertext" TEXT,
    "credentialEmail" VARCHAR(190),
    "pendingSignupName" VARCHAR(255),
    "pendingSignupUrl" TEXT,
    "pendingCallbackUrl" VARCHAR(500),
    "lastVerifiedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "provider_configurations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "settings" (
    "key" VARCHAR(80) NOT NULL,
    "value" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "settings_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE UNIQUE INDEX "admins_email_key" ON "admins"("email");

-- CreateIndex
CREATE UNIQUE INDEX "sessions_tokenHash_key" ON "sessions"("tokenHash");

-- CreateIndex
CREATE INDEX "sessions_adminId_idx" ON "sessions"("adminId");

-- CreateIndex
CREATE INDEX "sessions_expiresAt_idx" ON "sessions"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "devices_deviceCode_key" ON "devices"("deviceCode");

-- CreateIndex
CREATE UNIQUE INDEX "devices_serialNumber_key" ON "devices"("serialNumber");

-- CreateIndex
CREATE UNIQUE INDEX "devices_providerDeviceName_key" ON "devices"("providerDeviceName");

-- CreateIndex
CREATE INDEX "devices_managementProvider_idx" ON "devices"("managementProvider");

-- CreateIndex
CREATE INDEX "devices_enrollmentStatus_idx" ON "devices"("enrollmentStatus");

-- CreateIndex
CREATE INDEX "devices_connectionStatus_idx" ON "devices"("connectionStatus");

-- CreateIndex
CREATE INDEX "devices_availability_idx" ON "devices"("availability");

-- CreateIndex
CREATE INDEX "devices_archivedAt_idx" ON "devices"("archivedAt");

-- CreateIndex
CREATE UNIQUE INDEX "device_groups_name_key" ON "device_groups"("name");

-- CreateIndex
CREATE INDEX "device_groups_policyId_idx" ON "device_groups"("policyId");

-- CreateIndex
CREATE INDEX "device_group_members_groupId_idx" ON "device_group_members"("groupId");

-- CreateIndex
CREATE UNIQUE INDEX "applications_packageName_key" ON "applications"("packageName");

-- CreateIndex
CREATE UNIQUE INDEX "app_policies_name_key" ON "app_policies"("name");

-- CreateIndex
CREATE INDEX "app_policies_createdById_idx" ON "app_policies"("createdById");

-- CreateIndex
CREATE INDEX "policy_applications_policyId_idx" ON "policy_applications"("policyId");

-- CreateIndex
CREATE INDEX "policy_applications_applicationId_idx" ON "policy_applications"("applicationId");

-- CreateIndex
CREATE UNIQUE INDEX "policy_applications_policyId_applicationId_key" ON "policy_applications"("policyId", "applicationId");

-- CreateIndex
CREATE UNIQUE INDEX "device_policies_deviceId_key" ON "device_policies"("deviceId");

-- CreateIndex
CREATE INDEX "device_policies_policyId_idx" ON "device_policies"("policyId");

-- CreateIndex
CREATE INDEX "device_policies_syncStatus_idx" ON "device_policies"("syncStatus");

-- CreateIndex
CREATE UNIQUE INDEX "rentals_referenceNumber_key" ON "rentals"("referenceNumber");

-- CreateIndex
CREATE INDEX "rentals_deviceId_idx" ON "rentals"("deviceId");

-- CreateIndex
CREATE INDEX "rentals_status_idx" ON "rentals"("status");

-- CreateIndex
CREATE INDEX "rentals_startDate_idx" ON "rentals"("startDate");

-- CreateIndex
CREATE INDEX "rentals_expectedReturnDate_idx" ON "rentals"("expectedReturnDate");

-- CreateIndex
CREATE INDEX "audit_logs_createdAt_idx" ON "audit_logs"("createdAt");

-- CreateIndex
CREATE INDEX "audit_logs_adminId_idx" ON "audit_logs"("adminId");

-- CreateIndex
CREATE INDEX "audit_logs_action_idx" ON "audit_logs"("action");

-- CreateIndex
CREATE INDEX "audit_logs_entityType_entityId_idx" ON "audit_logs"("entityType", "entityId");

-- CreateIndex
CREATE UNIQUE INDEX "provider_configurations_provider_key" ON "provider_configurations"("provider");

-- AddForeignKey
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_adminId_fkey" FOREIGN KEY ("adminId") REFERENCES "admins"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "device_groups" ADD CONSTRAINT "device_groups_policyId_fkey" FOREIGN KEY ("policyId") REFERENCES "app_policies"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "device_group_members" ADD CONSTRAINT "device_group_members_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "devices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "device_group_members" ADD CONSTRAINT "device_group_members_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "device_groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app_policies" ADD CONSTRAINT "app_policies_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "admins"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "policy_applications" ADD CONSTRAINT "policy_applications_policyId_fkey" FOREIGN KEY ("policyId") REFERENCES "app_policies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "policy_applications" ADD CONSTRAINT "policy_applications_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "applications"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "device_policies" ADD CONSTRAINT "device_policies_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "devices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "device_policies" ADD CONSTRAINT "device_policies_policyId_fkey" FOREIGN KEY ("policyId") REFERENCES "app_policies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rentals" ADD CONSTRAINT "rentals_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "devices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rentals" ADD CONSTRAINT "rentals_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "admins"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_adminId_fkey" FOREIGN KEY ("adminId") REFERENCES "admins"("id") ON DELETE SET NULL ON UPDATE CASCADE;
