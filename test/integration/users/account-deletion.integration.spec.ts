/// <reference types="jest" />
import { UploadsService } from '@modules/uploads/application/uploads.service';
import { UsersService } from '@modules/users/application/users.service';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { UserRole, UserStatus } from '@prisma/client';
import { PrismaService } from '@shared/infrastructure/prisma/prisma.service';
import 'dotenv/config';
import { randomUUID } from 'node:crypto';

jest.setTimeout(60_000);

describe('Account deletion - DELETE /users/me', () => {
  const config = new ConfigService();
  const prisma = new PrismaService(config);
  let users: UsersService;
  let module: TestingModule;
  const suffix = randomUUID().slice(0, 8);

  beforeAll(async () => {
    module = await Test.createTestingModule({
      providers: [
        UsersService,
        UploadsService,
        { provide: PrismaService, useValue: prisma },
        { provide: ConfigService, useValue: config },
      ],
    }).compile();
    users = module.get(UsersService);
    await prisma.$connect();
  });

  afterAll(async () => {
    await prisma.$disconnect();
    await module.close();
  });

  const createCustomer = async (phoneSuffix: string) => {
    const stamp = Date.now().toString().slice(-6);
    return prisma.user.create({
      data: {
        phoneCountryCode: '+51',
        phoneNumber: `9${stamp}${phoneSuffix}`,
        passwordHash: 'test',
        fullName: `Customer ${suffix} ${phoneSuffix}`,
        email: `${suffix}-${phoneSuffix}@account-deletion.test`,
        status: UserStatus.ACTIVE,
        role: UserRole.CUSTOMER,
      },
    });
  };

  it('anonymizes the user, revokes tokens and deletes device tokens', async () => {
    const user = await createCustomer('1');
    await prisma.refreshToken.create({
      data: {
        userId: user.id,
        tokenHash: 'hash',
        expiresAt: new Date(Date.now() + 60_000),
      },
    });
    await prisma.deviceToken.create({
      data: { userId: user.id, token: `token-${user.id}`, platform: 'ANDROID' },
    });

    const result = await users.deleteMyAccount({ id: user.id, role: UserRole.CUSTOMER });
    expect(result.message).toBeTruthy();

    const updated = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(updated.status).toBe(UserStatus.DELETED);
    expect(updated.fullName).toBe('Usuario eliminado');
    expect(updated.email).toBeNull();
    expect(updated.phoneNumber).toBe(`deleted-${user.id}`);

    const tokens = await prisma.refreshToken.findMany({ where: { userId: user.id } });
    expect(tokens.every((token) => token.revokedAt !== null)).toBe(true);

    const deviceTokens = await prisma.deviceToken.findMany({ where: { userId: user.id } });
    expect(deviceTokens).toHaveLength(0);
  });

  it('rejects deletion when the wallet balance is not zero', async () => {
    const user = await createCustomer('2');
    await prisma.wallet.create({
      data: { userId: user.id, balanceCents: 500 },
    });

    await expect(
      users.deleteMyAccount({ id: user.id, role: UserRole.CUSTOMER }),
    ).rejects.toMatchObject({ response: { error: { code: 'WALLET_BALANCE_NOT_ZERO' } } });

    const unchanged = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(unchanged.status).toBe(UserStatus.ACTIVE);
  });

  it('allows deletion when the wallet balance is zero', async () => {
    const user = await createCustomer('3');
    await prisma.wallet.create({
      data: { userId: user.id, balanceCents: 0 },
    });

    await expect(
      users.deleteMyAccount({ id: user.id, role: UserRole.CUSTOMER }),
    ).resolves.toMatchObject({ message: expect.any(String) });
  });

  it('rejects deletion when the user administers a club', async () => {
    const user = await createCustomer('4');
    const club = await prisma.club.create({
      data: { name: `Account deletion club ${suffix}`, status: 'ACTIVE' },
    });
    await prisma.clubAdmin.create({ data: { clubId: club.id, userId: user.id } });

    await expect(
      users.deleteMyAccount({ id: user.id, role: UserRole.ADMIN }),
    ).rejects.toMatchObject({ response: { error: { code: 'ACTIVE_BUSINESS_ADMIN' } } });

    const unchanged = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(unchanged.status).toBe(UserStatus.ACTIVE);
  });

  it('rejects deleting an already-deleted account', async () => {
    const user = await createCustomer('5');
    await users.deleteMyAccount({ id: user.id, role: UserRole.CUSTOMER });

    await expect(
      users.deleteMyAccount({ id: user.id, role: UserRole.CUSTOMER }),
    ).rejects.toMatchObject({ response: { error: { code: 'ACCOUNT_ALREADY_DELETED' } } });
  });
});
