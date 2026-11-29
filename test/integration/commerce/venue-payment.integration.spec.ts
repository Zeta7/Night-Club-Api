/// <reference types="jest" />
import { ok } from 'node:assert';
import 'dotenv/config';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { ClubWorkerStatus, CommerceItemType, UserRole, WorkerPermission } from '@prisma/client';
import { PrismaService } from '@shared/infrastructure/prisma/prisma.service';
import { UploadsService } from '@modules/uploads/application/uploads.service';
import { SimulatedPaymentGateway } from '@modules/commerce/infrastructure/simulated-payment.gateway';
import { CommerceService } from '@modules/commerce/application/commerce.service';
import { LedgerService } from '@modules/wallets/application/ledger.service';
import { MarketplaceFeeService } from '@modules/platform/application/marketplace-fee.service';
import { AuditService } from '@modules/audit/application/audit.service';

jest.setTimeout(180_000);

describe('Venue payment (pago presencial)', () => {
  const config = new ConfigService();
  const prisma = new PrismaService(config);
  const gateway = new SimulatedPaymentGateway();
  const ledger = new LedgerService(prisma, config);
  const marketplaceFees = new MarketplaceFeeService(prisma, config, new AuditService(prisma));
  const uploads = {
    createReadableImageUrl: jest.fn(async () => null),
  } as unknown as UploadsService;
  const service = new CommerceService(
    prisma,
    config,
    uploads,
    gateway,
    undefined,
    ledger,
    undefined,
    undefined,
    undefined,
    marketplaceFees,
  );
  const suffix = randomUUID().slice(0, 8);
  let customerId: string;
  let doorWorkerId: string;
  let scannerOnlyWorkerId: string;
  let clubId: string;
  let ticketTypeId: string;

  const customer = () => ({ id: customerId, role: UserRole.CUSTOMER });
  const doorWorker = () => ({ id: doorWorkerId, role: UserRole.WORKER });
  const scannerOnlyWorker = () => ({ id: scannerOnlyWorkerId, role: UserRole.WORKER });

  beforeAll(async () => {
    await prisma.$connect();
    const [customerUser, doorWorkerUser, scannerOnlyWorkerUser] = await Promise.all([
      prisma.user.create({
        data: {
          phoneCountryCode: '+51',
          phoneNumber: `93${Date.now().toString().slice(-7)}`,
          passwordHash: 'test',
          fullName: `Venue Customer ${suffix}`,
          status: 'ACTIVE',
        },
      }),
      prisma.user.create({
        data: {
          phoneCountryCode: '+51',
          phoneNumber: `94${Date.now().toString().slice(-7)}`,
          passwordHash: 'test',
          fullName: `Door Worker ${suffix}`,
          status: 'ACTIVE',
          role: 'WORKER',
        },
      }),
      prisma.user.create({
        data: {
          phoneCountryCode: '+51',
          phoneNumber: `95${Date.now().toString().slice(-7)}`,
          passwordHash: 'test',
          fullName: `Scanner Only Worker ${suffix}`,
          status: 'ACTIVE',
          role: 'WORKER',
        },
      }),
    ]);
    customerId = customerUser.id;
    doorWorkerId = doorWorkerUser.id;
    scannerOnlyWorkerId = scannerOnlyWorkerUser.id;
    const club = await prisma.club.create({
      data: { name: `Venue Payment Club ${suffix}`, status: 'ACTIVE', acceptsVenuePayment: true },
    });
    clubId = club.id;
    const ticketType = await prisma.ticketType.create({
      data: {
        clubId,
        name: `Venue Entry ${suffix}`,
        priceCents: 3000,
        quantityTotal: 50,
        status: 'ACTIVE',
      },
    });
    ticketTypeId = ticketType.id;
    await prisma.clubWorker.createMany({
      data: [
        {
          clubId,
          userId: doorWorkerId,
          status: ClubWorkerStatus.ACTIVE,
          permissions: [WorkerPermission.VALIDATE_TICKETS, WorkerPermission.CONFIRM_VENUE_PAYMENT],
        },
        {
          clubId,
          userId: scannerOnlyWorkerId,
          status: ClubWorkerStatus.ACTIVE,
          permissions: [WorkerPermission.VALIDATE_TICKETS],
        },
      ],
    });
  });

  afterAll(async () => {
    await prisma.qrValidationAttempt.deleteMany({ where: { clubId } });
    await prisma.auditLogEntry.deleteMany({ where: { clubId } });
    await prisma.ticket.deleteMany({ where: { ownerUserId: customerId } });
    const orders = await prisma.order.findMany({
      where: { userId: customerId },
      select: { id: true },
    });
    const orderIds = orders.map((order) => order.id);
    await prisma.ledgerEntry.deleteMany({ where: { transaction: { orderId: { in: orderIds } } } });
    await prisma.ledgerTransaction.deleteMany({ where: { orderId: { in: orderIds } } });
    await prisma.order.deleteMany({ where: { userId: customerId } });
    await prisma.cart.deleteMany({ where: { userId: customerId } });
    await prisma.wallet.deleteMany({ where: { userId: customerId } });
    await prisma.clubWorker.deleteMany({ where: { clubId } });
    await prisma.ticketType.deleteMany({ where: { id: ticketTypeId } });
    await prisma.club.deleteMany({ where: { id: clubId } });
    await prisma.user.deleteMany({
      where: { id: { in: [customerId, doorWorkerId, scannerOnlyWorkerId] } },
    });
    await prisma.$disconnect();
  });

  async function reserveAtVenue() {
    await service.addCartItem(customer(), {
      id: ticketTypeId,
      type: CommerceItemType.TICKET,
      quantity: 1,
    });
    const checkout = await service.checkout(customer(), {
      expectedTotalCents: 3000,
      paymentMethod: 'PAGO_PRESENCIAL',
    });
    const ticket = await prisma.ticket.findFirstOrThrow({ where: { orderId: checkout.orderId } });
    return { checkout, ticket };
  }

  it('rejects checkout when the club has not opted in', async () => {
    const otherClub = await prisma.club.create({
      data: { name: `No Venue Payment ${suffix}`, status: 'ACTIVE' },
    });
    const ticketType = await prisma.ticketType.create({
      data: {
        clubId: otherClub.id,
        name: `No Venue Entry ${suffix}`,
        priceCents: 1000,
        quantityTotal: 10,
        status: 'ACTIVE',
      },
    });
    await service.addCartItem(customer(), {
      id: ticketType.id,
      type: CommerceItemType.TICKET,
      quantity: 1,
    });
    await expect(
      service.checkout(customer(), { expectedTotalCents: 1000, paymentMethod: 'PAGO_PRESENCIAL' }),
    ).rejects.toMatchObject({ response: { error: { code: 'VENUE_PAYMENT_NOT_ACCEPTED' } } });
    await prisma.cart.deleteMany({ where: { userId: customerId } });
    await prisma.ticketType.deleteMany({ where: { id: ticketType.id } });
    await prisma.club.deleteMany({ where: { id: otherClub.id } });
  });

  it('issues a scannable, unpaid ticket at checkout', async () => {
    const { checkout, ticket } = await reserveAtVenue();
    const order = await prisma.order.findUniqueOrThrow({ where: { id: checkout.orderId } });
    expect(order.status).toBe('PENDING');
    expect(order.paymentMethod).toBe('PAGO_PRESENCIAL');
    expect(ticket.status).toBe('AVAILABLE');
  });

  it(
    'clears the reserved item from the cart at checkout, instead of leaving it there ' +
      'as if it were never bought (regression: unlike every other payment method, ' +
      'PAGO_PRESENCIAL never went through the cart-clearing step that runs on payment ' +
      'approval, since it never raises a separate approval event)',
    async () => {
      await reserveAtVenue();
      const cart = await prisma.cart.findUnique({
        where: { userId: customerId },
        include: { items: true },
      });
      expect(cart?.items.some((item) => item.itemId === ticketTypeId)).toBe(false);
    },
  );

  it("flags the ticket as payment-pending in the owner's own list until paid", async () => {
    const { checkout, ticket } = await reserveAtVenue();
    const beforePayment = await service.listTickets(customer());
    const beforeItem = beforePayment.items.find((item) => item.id === ticket.id);
    expect(beforeItem).toMatchObject({ paymentPending: true, amountDueCents: 3000 });
    expect(beforeItem?.paymentDueAt).not.toBeNull();

    await service.validateCode(
      doorWorker(),
      clubId,
      CommerceItemType.TICKET,
      ticket.code,
      true,
      undefined,
      true,
    );

    const afterPayment = await service.listTickets(customer());
    expect(afterPayment.items.find((item) => item.id === ticket.id)).toMatchObject({
      paymentPending: false,
      amountDueCents: null,
      paymentDueAt: null,
    });
  });

  it('previews a pending venue payment without charging or redeeming', async () => {
    const { ticket } = await reserveAtVenue();
    const preview = await service.validateCode(
      doorWorker(),
      clubId,
      CommerceItemType.TICKET,
      ticket.code,
      false,
    );
    expect(preview.validation).toMatchObject({
      isValid: true,
      requiresVenuePayment: true,
      amountDueCents: 3000,
    });
    const unchanged = await prisma.ticket.findUniqueOrThrow({ where: { id: ticket.id } });
    expect(unchanged.status).toBe('AVAILABLE');
    expect(unchanged.redemptionCount).toBe(0);
  });

  it('rejects confirming payment without the CONFIRM_VENUE_PAYMENT permission', async () => {
    const { ticket } = await reserveAtVenue();
    await expect(
      service.validateCode(
        scannerOnlyWorker(),
        clubId,
        CommerceItemType.TICKET,
        ticket.code,
        true,
        undefined,
        true,
      ),
    ).rejects.toMatchObject({
      status: 403,
      response: { error: { code: 'VENUE_PAYMENT_PERMISSION_REQUIRED' } },
    });
    const unchanged = await prisma.ticket.findUniqueOrThrow({ where: { id: ticket.id } });
    expect(unchanged.status).toBe('AVAILABLE');
  });

  it('pays without redeeming, then redeems separately in a later scan', async () => {
    const { checkout, ticket } = await reserveAtVenue();

    const paid = await service.validateCode(
      doorWorker(),
      clubId,
      CommerceItemType.TICKET,
      ticket.code,
      false,
      undefined,
      true,
    );
    expect(paid.validation).toMatchObject({ isValid: true });
    expect((paid.validation as { requiresVenuePayment?: boolean }).requiresVenuePayment).toBeFalsy();

    const stillAvailable = await prisma.ticket.findUniqueOrThrow({ where: { id: ticket.id } });
    expect(stillAvailable.status).toBe('AVAILABLE');
    expect(stillAvailable.redemptionCount).toBe(0);
    const paidOrder = await prisma.order.findUniqueOrThrow({ where: { id: checkout.orderId } });
    expect(paidOrder.status).toBe('PAID');

    // Regression: PAGO_PRESENCIAL used to never snapshot Beerry's commission
    // on the PaymentAttempt (it was only resolved for BEERRY_WALLET/Mercado
    // Pago), so a presencial sale always reported S/0 of Beerry commission.
    const approvedAttempt = await prisma.paymentAttempt.findFirstOrThrow({
      where: { orderId: checkout.orderId, status: 'APPROVED' },
    });
    expect(approvedAttempt.marketplaceFeeCents).not.toBeNull();
    expect(approvedAttempt.feeSource).not.toBeNull();

    const redeemed = await service.validateCode(
      doorWorker(),
      clubId,
      CommerceItemType.TICKET,
      ticket.code,
      true,
    );
    expect(redeemed.validation).toMatchObject({
      isValid: true,
      statusLabel: 'CANJEADO CORRECTAMENTE',
    });
    const finalTicket = await prisma.ticket.findUniqueOrThrow({ where: { id: ticket.id } });
    expect(finalTicket.status).toBe('USED');
  });

  it('confirms payment and redeems the ticket in one action, crediting the club ledger', async () => {
    const { checkout, ticket } = await reserveAtVenue();
    const confirmed = await service.validateCode(
      doorWorker(),
      clubId,
      CommerceItemType.TICKET,
      ticket.code,
      true,
      undefined,
      true,
    );
    expect(confirmed.validation).toMatchObject({
      isValid: true,
      statusLabel: 'CANJEADO CORRECTAMENTE',
    });

    const order = await prisma.order.findUniqueOrThrow({ where: { id: checkout.orderId } });
    expect(order.status).toBe('PAID');
    expect(order.paidAt).not.toBeNull();

    const redeemed = await prisma.ticket.findUniqueOrThrow({ where: { id: ticket.id } });
    expect(redeemed.status).toBe('USED');
    expect(redeemed.redemptionCount).toBe(1);

    const attempt = await prisma.paymentAttempt.findFirstOrThrow({
      where: { orderId: checkout.orderId },
    });
    expect(attempt.status).toBe('APPROVED');
    expect(attempt.provider).toBe('pago_presencial');

    const clubAccount = await prisma.financialAccount.findUniqueOrThrow({
      where: { code: `CLUB:${clubId}` },
    });
    expect(clubAccount.pendingCents).toBeGreaterThanOrEqual(2700);
  });

  it('expires an unpaid reservation and revokes its ticket', async () => {
    const { checkout, ticket } = await reserveAtVenue();
    const past = new Date(Date.now() - 1000);
    const attempt = await prisma.paymentAttempt.findFirstOrThrow({
      where: { orderId: checkout.orderId },
    });
    await Promise.all([
      prisma.paymentAttempt.update({ where: { id: attempt.id }, data: { expiresAt: past } }),
      prisma.inventoryReservation.updateMany({
        where: { orderId: checkout.orderId },
        data: { expiresAt: past },
      }),
    ]);

    await service.expirePendingOrders();

    const order = await prisma.order.findUniqueOrThrow({ where: { id: checkout.orderId } });
    expect(order.status).toBe('EXPIRED');
    const revoked = await prisma.ticket.findUniqueOrThrow({ where: { id: ticket.id } });
    expect(revoked.status).toBe('CANCELLED');
    expect(revoked.revokedReason).toBe('VENUE_PAYMENT_EXPIRED');

    await expect(
      service.validateCode(doorWorker(), clubId, CommerceItemType.TICKET, ticket.code, false),
    ).resolves.toMatchObject({
      validation: { isValid: false, statusLabel: 'CÓDIGO NO DISPONIBLE' },
    });
  });

  it('rejects confirming a reservation that already expired', async () => {
    const { checkout, ticket } = await reserveAtVenue();
    await prisma.paymentAttempt.updateMany({
      where: { orderId: checkout.orderId },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    await prisma.inventoryReservation.updateMany({
      where: { orderId: checkout.orderId },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });

    await expect(
      service.validateCode(
        doorWorker(),
        clubId,
        CommerceItemType.TICKET,
        ticket.code,
        true,
        undefined,
        true,
      ),
    ).rejects.toMatchObject({ response: { error: { code: 'VENUE_RESERVATION_EXPIRED' } } });
  });
});
