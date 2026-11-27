/// <reference types="jest" />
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

// validateProductDelivery never had a `pendingVenuePayment` branch before this
// session: a club accepting venue payment for a PRODUCT issued a QR that
// could never be confirmed from the scanner. These tests cover that path now
// that it mirrors the TICKET path's pay/redeem separation.
describe('Venue payment for product deliveries (pago presencial)', () => {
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
  let productId: string;

  const customer = () => ({ id: customerId, role: UserRole.CUSTOMER });
  const doorWorker = () => ({ id: doorWorkerId, role: UserRole.WORKER });
  const scannerOnlyWorker = () => ({ id: scannerOnlyWorkerId, role: UserRole.WORKER });

  beforeAll(async () => {
    await prisma.$connect();
    const [customerUser, doorWorkerUser, scannerOnlyWorkerUser] = await Promise.all([
      prisma.user.create({
        data: {
          phoneCountryCode: '+51',
          phoneNumber: `91${Date.now().toString().slice(-7)}`,
          passwordHash: 'test',
          fullName: `Product Venue Customer ${suffix}`,
          status: 'ACTIVE',
        },
      }),
      prisma.user.create({
        data: {
          phoneCountryCode: '+51',
          phoneNumber: `92${Date.now().toString().slice(-7)}`,
          passwordHash: 'test',
          fullName: `Product Venue Door Worker ${suffix}`,
          status: 'ACTIVE',
          role: 'WORKER',
        },
      }),
      prisma.user.create({
        data: {
          phoneCountryCode: '+51',
          phoneNumber: `93${Date.now().toString().slice(-7)}`,
          passwordHash: 'test',
          fullName: `Product Venue Scanner Only ${suffix}`,
          status: 'ACTIVE',
          role: 'WORKER',
        },
      }),
    ]);
    customerId = customerUser.id;
    doorWorkerId = doorWorkerUser.id;
    scannerOnlyWorkerId = scannerOnlyWorkerUser.id;
    const club = await prisma.club.create({
      data: { name: `Product Venue Club ${suffix}`, status: 'ACTIVE', acceptsVenuePayment: true },
    });
    clubId = club.id;
    const product = await prisma.product.create({
      data: {
        clubId,
        name: `Venue Beer ${suffix}`,
        priceCents: 1000,
        stockQuantity: 50,
        status: 'ACTIVE',
      },
    });
    productId = product.id;
    await prisma.clubWorker.createMany({
      data: [
        {
          clubId,
          userId: doorWorkerId,
          status: ClubWorkerStatus.ACTIVE,
          permissions: [WorkerPermission.VALIDATE_PRODUCTS, WorkerPermission.CONFIRM_VENUE_PAYMENT],
        },
        {
          clubId,
          userId: scannerOnlyWorkerId,
          status: ClubWorkerStatus.ACTIVE,
          permissions: [WorkerPermission.VALIDATE_PRODUCTS],
        },
      ],
    });
  });

  afterAll(async () => {
    await prisma.qrValidationAttempt.deleteMany({ where: { clubId } });
    await prisma.auditLogEntry.deleteMany({ where: { clubId } });
    await prisma.productDelivery.deleteMany({ where: { ownerUserId: customerId } });
    const orders = await prisma.order.findMany({ where: { userId: customerId }, select: { id: true } });
    const orderIds = orders.map((order) => order.id);
    await prisma.ledgerEntry.deleteMany({ where: { transaction: { orderId: { in: orderIds } } } });
    await prisma.ledgerTransaction.deleteMany({ where: { orderId: { in: orderIds } } });
    await prisma.order.deleteMany({ where: { userId: customerId } });
    await prisma.cart.deleteMany({ where: { userId: customerId } });
    await prisma.wallet.deleteMany({ where: { userId: customerId } });
    await prisma.clubWorker.deleteMany({ where: { clubId } });
    await prisma.product.deleteMany({ where: { id: productId } });
    await prisma.club.deleteMany({ where: { id: clubId } });
    await prisma.user.deleteMany({
      where: { id: { in: [customerId, doorWorkerId, scannerOnlyWorkerId] } },
    });
    await prisma.$disconnect();
  });

  async function reserveAtVenue() {
    await service.addCartItem(customer(), {
      id: productId,
      type: CommerceItemType.PRODUCT,
      quantity: 1,
    });
    const checkout = await service.checkout(customer(), {
      expectedTotalCents: 1000,
      paymentMethod: 'PAGO_PRESENCIAL',
    });
    const delivery = await prisma.productDelivery.findFirstOrThrow({
      where: { orderId: checkout.orderId },
    });
    return { checkout, delivery };
  }

  it('issues a scannable, unpaid product delivery at checkout', async () => {
    const { checkout, delivery } = await reserveAtVenue();
    const order = await prisma.order.findUniqueOrThrow({ where: { id: checkout.orderId } });
    expect(order.status).toBe('PENDING');
    expect(delivery.status).toBe('AVAILABLE');
  });

  it('previews a pending venue payment without charging or delivering', async () => {
    const { delivery } = await reserveAtVenue();
    const preview = await service.validateCode(
      doorWorker(),
      clubId,
      CommerceItemType.PRODUCT,
      delivery.code,
      false,
    );
    expect(preview.validation).toMatchObject({
      isValid: true,
      requiresVenuePayment: true,
      amountDueCents: 1000,
    });
    const unchanged = await prisma.productDelivery.findUniqueOrThrow({ where: { id: delivery.id } });
    expect(unchanged.status).toBe('AVAILABLE');
  });

  it('rejects confirming payment without the CONFIRM_VENUE_PAYMENT permission', async () => {
    const { delivery } = await reserveAtVenue();
    await expect(
      service.validateCode(
        scannerOnlyWorker(),
        clubId,
        CommerceItemType.PRODUCT,
        delivery.code,
        false,
        undefined,
        true,
      ),
    ).rejects.toMatchObject({
      status: 403,
      response: { error: { code: 'VENUE_PAYMENT_PERMISSION_REQUIRED' } },
    });
  });

  it('pays without delivering, then delivers separately in a later scan', async () => {
    const { checkout, delivery } = await reserveAtVenue();

    const paid = await service.validateCode(
      doorWorker(),
      clubId,
      CommerceItemType.PRODUCT,
      delivery.code,
      false,
      undefined,
      true,
    );
    expect(paid.validation).toMatchObject({ isValid: true });
    expect((paid.validation as { requiresVenuePayment?: boolean }).requiresVenuePayment).toBeFalsy();

    const stillAvailable = await prisma.productDelivery.findUniqueOrThrow({
      where: { id: delivery.id },
    });
    expect(stillAvailable.status).toBe('AVAILABLE');
    const paidOrder = await prisma.order.findUniqueOrThrow({ where: { id: checkout.orderId } });
    expect(paidOrder.status).toBe('PAID');

    const delivered = await service.validateCode(
      doorWorker(),
      clubId,
      CommerceItemType.PRODUCT,
      delivery.code,
      true,
    );
    expect(delivered.validation).toMatchObject({
      isValid: true,
      statusLabel: 'ENTREGADO CORRECTAMENTE',
    });
    const finalDelivery = await prisma.productDelivery.findUniqueOrThrow({
      where: { id: delivery.id },
    });
    expect(finalDelivery.status).toBe('USED');
  });

  it('pays and delivers in one action (combined shortcut), crediting the club ledger', async () => {
    const { checkout, delivery } = await reserveAtVenue();
    const confirmed = await service.validateCode(
      doorWorker(),
      clubId,
      CommerceItemType.PRODUCT,
      delivery.code,
      true,
      undefined,
      true,
    );
    expect(confirmed.validation).toMatchObject({
      isValid: true,
      statusLabel: 'ENTREGADO CORRECTAMENTE',
    });

    const order = await prisma.order.findUniqueOrThrow({ where: { id: checkout.orderId } });
    expect(order.status).toBe('PAID');
    const finalDelivery = await prisma.productDelivery.findUniqueOrThrow({
      where: { id: delivery.id },
    });
    expect(finalDelivery.status).toBe('USED');

    const clubAccount = await prisma.financialAccount.findUniqueOrThrow({
      where: { code: `CLUB:${clubId}` },
    });
    expect(clubAccount.pendingCents).toBeGreaterThanOrEqual(700);
  });

  it('blocks delivery before payment is confirmed', async () => {
    const { delivery } = await reserveAtVenue();
    await expect(
      service.validateCode(doorWorker(), clubId, CommerceItemType.PRODUCT, delivery.code, true),
    ).rejects.toMatchObject({
      response: { error: { code: 'ORDER_NOT_REDEEMABLE' } },
    });
    const unchanged = await prisma.productDelivery.findUniqueOrThrow({ where: { id: delivery.id } });
    expect(unchanged.status).toBe('AVAILABLE');
  });
});
