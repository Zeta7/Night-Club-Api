/// <reference types="jest" />
import 'dotenv/config';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { ClubWorkerStatus, CommerceItemType, UserRole, WorkerPermission } from '@prisma/client';
import { PrismaService } from '@shared/infrastructure/prisma/prisma.service';
import { UploadsService } from '@modules/uploads/application/uploads.service';
import { SimulatedPaymentGateway } from '@modules/commerce/infrastructure/simulated-payment.gateway';
import { CommerceService } from '@modules/commerce/application/commerce.service';
import { AuditService } from '@modules/audit/application/audit.service';
import { MarketplaceFeeService } from '@modules/platform/application/marketplace-fee.service';

jest.setTimeout(60_000);

describe('Club activity (audit feed)', () => {
  const config = new ConfigService();
  const prisma = new PrismaService(config);
  const gateway = new SimulatedPaymentGateway();
  const audit = new AuditService(prisma);
  const marketplaceFees = new MarketplaceFeeService(prisma, config, audit);
  const uploads = {
    createReadableImageUrl: jest.fn(async () => null),
  } as unknown as UploadsService;
  const service = new CommerceService(
    prisma,
    config,
    uploads,
    gateway,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    marketplaceFees,
    undefined,
    audit,
  );
  const suffix = randomUUID().slice(0, 8);
  let clubId: string;
  let adminId: string;
  let workerId: string;
  let outsiderId: string;
  let customerId: string;
  let ticketTypeId: string;

  const admin = () => ({ id: adminId, role: UserRole.ADMIN });
  const worker = () => ({ id: workerId, role: UserRole.WORKER });
  const outsider = () => ({ id: outsiderId, role: UserRole.CUSTOMER });
  const customer = () => ({ id: customerId, role: UserRole.CUSTOMER });

  beforeAll(async () => {
    await prisma.$connect();
    const [adminUser, workerUser, outsiderUser, customerUser] = await Promise.all([
      prisma.user.create({
        data: {
          phoneCountryCode: '+51',
          phoneNumber: `96${Date.now().toString().slice(-7)}`,
          passwordHash: 'test',
          fullName: `Activity Admin ${suffix}`,
          status: 'ACTIVE',
          role: 'ADMIN',
        },
      }),
      prisma.user.create({
        data: {
          phoneCountryCode: '+51',
          phoneNumber: `97${Date.now().toString().slice(-7)}`,
          passwordHash: 'test',
          fullName: `Activity Worker ${suffix}`,
          status: 'ACTIVE',
          role: 'WORKER',
        },
      }),
      prisma.user.create({
        data: {
          phoneCountryCode: '+51',
          phoneNumber: `98${Date.now().toString().slice(-7)}`,
          passwordHash: 'test',
          fullName: `Activity Outsider ${suffix}`,
          status: 'ACTIVE',
        },
      }),
      prisma.user.create({
        data: {
          phoneCountryCode: '+51',
          phoneNumber: `99${Date.now().toString().slice(-7)}`,
          passwordHash: 'test',
          fullName: `Activity Customer ${suffix}`,
          status: 'ACTIVE',
        },
      }),
    ]);
    adminId = adminUser.id;
    workerId = workerUser.id;
    outsiderId = outsiderUser.id;
    customerId = customerUser.id;
    const club = await prisma.club.create({
      data: { name: `Activity Club ${suffix}`, status: 'ACTIVE', acceptsVenuePayment: true },
    });
    clubId = club.id;
    await prisma.clubAdmin.create({ data: { clubId, userId: adminId } });
    await prisma.clubWorker.create({
      data: {
        clubId,
        userId: workerId,
        status: ClubWorkerStatus.ACTIVE,
        permissions: [WorkerPermission.VALIDATE_TICKETS],
      },
    });
    const ticketType = await prisma.ticketType.create({
      data: {
        clubId,
        name: `Activity Entry ${suffix}`,
        priceCents: 2000,
        quantityTotal: 50,
        status: 'ACTIVE',
      },
    });
    ticketTypeId = ticketType.id;
  });

  afterAll(async () => {
    await prisma.auditLogEntry.deleteMany({ where: { clubId } });
    await prisma.ticket.deleteMany({ where: { clubId } });
    await prisma.order.deleteMany({ where: { clubId } });
    await prisma.cart.deleteMany({ where: { userId: { in: [customerId, outsiderId] } } });
    await prisma.clubWorker.deleteMany({ where: { clubId } });
    await prisma.clubAdmin.deleteMany({ where: { clubId } });
    await prisma.ticketType.deleteMany({ where: { id: ticketTypeId } });
    await prisma.club.deleteMany({ where: { id: clubId } });
    await prisma.user.deleteMany({
      where: { id: { in: [adminId, workerId, outsiderId, customerId] } },
    });
    await prisma.$disconnect();
  });

  it('lets a club admin see both their own and a worker action', async () => {
    await audit.record({
      actorUserId: adminId,
      actorRole: UserRole.ADMIN,
      clubId,
      action: 'UPDATE_OPERATIONAL_PROFILE',
      resourceType: 'CLUB',
      resourceId: clubId,
    });
    await audit.record({
      actorUserId: workerId,
      actorRole: UserRole.WORKER,
      clubId,
      action: 'START_WORKER_SHIFT',
      resourceType: 'WORKER_SHIFT',
      resourceId: workerId,
    });
    const page = await service.getClubActivity(admin(), clubId, {
      page: 1,
      pageSize: 25,
    });
    const actions = page.items.map((item) => item.action);
    expect(actions).toContain('UPDATE_OPERATIONAL_PROFILE');
    expect(actions).toContain('START_WORKER_SHIFT');
  });

  it('restricts a non-admin worker to only their own actions', async () => {
    const page = await service.getClubActivity(worker(), clubId, {
      page: 1,
      pageSize: 25,
    });
    expect(page.items.length).toBeGreaterThan(0);
    for (const item of page.items) {
      expect(item.actorUserId).toBe(workerId);
    }
  });

  it('forbids a user with no relationship to the club', async () => {
    await expect(
      service.getClubActivity(outsider(), clubId, { page: 1, pageSize: 25 }),
    ).rejects.toMatchObject({ response: { error: { code: 'CLUB_AUDIT_FORBIDDEN' } } });
  });

  it('paginates results', async () => {
    for (let i = 0; i < 5; i += 1) {
      await audit.record({
        actorUserId: adminId,
        actorRole: UserRole.ADMIN,
        clubId,
        action: 'PAGINATION_SEED',
        resourceType: 'CLUB',
        resourceId: clubId,
      });
    }
    const firstPage = await service.getClubActivity(admin(), clubId, {
      action: 'PAGINATION_SEED',
      page: 1,
      pageSize: 2,
    });
    expect(firstPage.items).toHaveLength(2);
    expect(firstPage.pagination.total).toBe(5);
    expect(firstPage.pagination.totalPages).toBe(3);
    const secondPage = await service.getClubActivity(admin(), clubId, {
      action: 'PAGINATION_SEED',
      page: 2,
      pageSize: 2,
    });
    expect(secondPage.items).toHaveLength(2);
    expect(new Set([...firstPage.items, ...secondPage.items].map((item) => item.id)).size).toBe(4);
  });

  it('filters by action', async () => {
    const page = await service.getClubActivity(admin(), clubId, {
      action: 'UPDATE_OPERATIONAL_PROFILE',
      page: 1,
      pageSize: 25,
    });
    expect(page.items.every((item) => item.action === 'UPDATE_OPERATIONAL_PROFILE')).toBe(true);
  });

  it('records a CREATE_ORDER entry when a customer checks out', async () => {
    await service.addCartItem(customer(), {
      id: ticketTypeId,
      type: CommerceItemType.TICKET,
      quantity: 1,
    });
    const checkout = await service.checkout(customer(), {
      expectedTotalCents: 2000,
      paymentMethod: 'PAGO_PRESENCIAL',
    });
    const page = await service.getClubActivity(admin(), clubId, {
      action: 'CREATE_ORDER',
      page: 1,
      pageSize: 25,
    });
    const entry = page.items.find((item) => item.resourceId === checkout.orderId);
    expect(entry).toBeDefined();
    expect(entry?.actorUserId).toBe(customerId);
    expect(entry?.metadata).toMatchObject({ paymentMethod: 'PAGO_PRESENCIAL' });
  });

  it("lets a customer list only their own activity via 'me/activity'", async () => {
    const mine = await service.listMyActivity(customer(), { page: 1, pageSize: 25 });
    expect(mine.items.length).toBeGreaterThan(0);
    for (const item of mine.items) {
      expect(item.actorUserId).toBe(customerId);
    }
    const outsiderMine = await service.listMyActivity(outsider(), {
      page: 1,
      pageSize: 25,
    });
    expect(outsiderMine.items).toHaveLength(0);
  });
});
