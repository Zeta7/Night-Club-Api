/// <reference types="jest" />
import 'dotenv/config';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '@shared/infrastructure/prisma/prisma.service';
import { AuditService } from '@modules/audit/application/audit.service';
import { PlatformService } from '@modules/platform/application/platform.service';
import { UserRole } from '@prisma/client';
import { randomUUID } from 'node:crypto';

jest.setTimeout(30_000);

describe('App version check (GET /app-version)', () => {
  const config = new ConfigService();
  const prisma = new PrismaService(config);
  const audit = new AuditService(prisma);
  const service = new PlatformService(prisma, config, audit);
  const suffix = randomUUID().slice(0, 8);

  let actorId: string;
  const superAdmin = () => ({ id: actorId, role: UserRole.SUPER_ADMIN }) as never;

  // PlatformSettings es una fila única y global (no se puede sembrar una
  // copia aislada por test como el resto de entidades), así que se guarda
  // una foto de "appVersion" tal como estaba antes de esta suite y se
  // restaura al final, sin tocar ninguna otra clave de configuración.
  let originalAppVersion: unknown;

  beforeAll(async () => {
    await prisma.$connect();
    const actor = await prisma.user.create({
      data: {
        phoneCountryCode: '+51',
        phoneNumber: `97${Date.now().toString().slice(-7)}`,
        passwordHash: 'test',
        fullName: `App Version Probe ${suffix}`,
        status: 'ACTIVE',
        role: 'SUPER_ADMIN',
      },
    });
    actorId = actor.id;
    originalAppVersion = (await service.getSettings()).appVersion;
  });

  afterAll(async () => {
    await service.updateSettings(superAdmin(), {
      settings: { appVersion: originalAppVersion ?? {} },
    });
    await prisma.auditLogEntry.deleteMany({ where: { actorUserId: actorId } });
    await prisma.user.delete({ where: { id: actorId } });
    await prisma.$disconnect();
  });

  it('never blocks by default when nothing is configured', async () => {
    await service.updateSettings(superAdmin(), { settings: { appVersion: {} } });

    const android = await service.getAppVersionInfo('android');
    const ios = await service.getAppVersionInfo('ios');
    expect(android).toEqual({
      minSupportedVersion: '0.0.0',
      latestVersion: '0.0.0',
      storeUrl: null,
    });
    expect(ios).toEqual({
      minSupportedVersion: '0.0.0',
      latestVersion: '0.0.0',
      storeUrl: null,
    });
  });

  it('returns the configured thresholds per platform once set', async () => {
    await service.updateSettings(superAdmin(), {
      settings: {
        appVersion: {
          android: {
            minSupportedVersion: '2.1.0',
            latestVersion: '2.3.0',
            storeUrl: 'https://play.google.com/store/apps/details?id=com.beerry.app',
          },
          ios: { minSupportedVersion: '2.0.0', latestVersion: '2.3.0', storeUrl: null },
        },
      },
    });

    const android = await service.getAppVersionInfo('android');
    expect(android).toEqual({
      minSupportedVersion: '2.1.0',
      latestVersion: '2.3.0',
      storeUrl: 'https://play.google.com/store/apps/details?id=com.beerry.app',
    });

    const ios = await service.getAppVersionInfo('ios');
    expect(ios).toEqual({ minSupportedVersion: '2.0.0', latestVersion: '2.3.0', storeUrl: null });
  });
});
