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

jest.setTimeout(180_000);

describe('Partial product delivery (canje individual de ítems)', () => {
  const config = new ConfigService();
  const prisma = new PrismaService(config);
  const gateway = new SimulatedPaymentGateway();
  const ledger = new LedgerService(prisma, config);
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
  );
  const suffix = randomUUID().slice(0, 8);
  let customerId: string;
  let workerId: string;
  let clubId: string;
  const productIds: string[] = [];

  const customer = () => ({ id: customerId, role: UserRole.CUSTOMER });
  const worker = () => ({ id: workerId, role: UserRole.WORKER });

  beforeAll(async () => {
    await prisma.$connect();
    const [customerUser, workerUser] = await Promise.all([
      prisma.user.create({
        data: {
          phoneCountryCode: '+51',
          phoneNumber: `96${Date.now().toString().slice(-7)}`,
          passwordHash: 'test',
          fullName: `Partial Delivery Customer ${suffix}`,
          status: 'ACTIVE',
        },
      }),
      prisma.user.create({
        data: {
          phoneCountryCode: '+51',
          phoneNumber: `97${Date.now().toString().slice(-7)}`,
          passwordHash: 'test',
          fullName: `Partial Delivery Worker ${suffix}`,
          status: 'ACTIVE',
          role: 'WORKER',
        },
      }),
    ]);
    customerId = customerUser.id;
    workerId = workerUser.id;
    const club = await prisma.club.create({
      data: { name: `Partial Delivery Club ${suffix}`, status: 'ACTIVE' },
    });
    clubId = club.id;
    await prisma.clubWorker.create({
      data: {
        clubId,
        userId: workerId,
        status: ClubWorkerStatus.ACTIVE,
        permissions: [WorkerPermission.VALIDATE_PRODUCTS],
      },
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
    await prisma.paymentAttempt.deleteMany({ where: { orderId: { in: orderIds } } });
    await prisma.inventoryReservation.deleteMany({ where: { orderId: { in: orderIds } } });
    await prisma.notification.deleteMany({ where: { userId: customerId } });
    await prisma.order.deleteMany({ where: { userId: customerId } });
    await prisma.cart.deleteMany({ where: { userId: customerId } });
    await prisma.product.deleteMany({ where: { id: { in: productIds } } });
    await prisma.clubWorker.deleteMany({ where: { clubId } });
    await prisma.club.deleteMany({ where: { id: clubId } });
    await prisma.user.deleteMany({ where: { id: { in: [customerId, workerId] } } });
    await prisma.$disconnect();
  });

  async function createProduct(label: string, priceCents = 1000) {
    const product = await prisma.product.create({
      data: {
        clubId,
        name: `${label} ${suffix}`,
        priceCents,
        stockQuantity: 50,
        status: 'ACTIVE',
      },
    });
    productIds.push(product.id);
    return product;
  }

  async function payCheckout(checkout: { paymentAttemptId: string | null }) {
    const attempt = await prisma.paymentAttempt.findUniqueOrThrow({
      where: { id: checkout.paymentAttemptId! },
    });
    const event = gateway.createSimulatedEvent(attempt.externalPaymentId!, 'APPROVED');
    await service.processPaymentEvent(event);
  }

  async function buyQuantity(productId: string, quantity: number, priceCents: number) {
    await service.addCartItem(customer(), { id: productId, type: CommerceItemType.PRODUCT, quantity });
    const checkout = await service.checkout(customer(), { expectedTotalCents: priceCents * quantity });
    await payCheckout(checkout);
    const delivery = await prisma.productDelivery.findFirstOrThrow({
      where: { orderId: checkout.orderId },
      include: { items: true },
    });
    return delivery;
  }

  async function buyCombined(entries: Array<{ productId: string; quantity: number; priceCents: number }>) {
    for (const entry of entries) {
      await service.addCartItem(customer(), {
        id: entry.productId,
        type: CommerceItemType.PRODUCT,
        quantity: entry.quantity,
      });
    }
    await service.updateProductDelivery(customer(), { combineProducts: true });
    const total = entries.reduce((sum, entry) => sum + entry.priceCents * entry.quantity, 0);
    const checkout = await service.checkout(customer(), { expectedTotalCents: total });
    await payCheckout(checkout);
    const delivery = await prisma.productDelivery.findFirstOrThrow({
      where: { orderId: checkout.orderId },
      include: { items: true },
    });
    return delivery;
  }

  it('previews accessItems with id/deliveredQuantity for a multi-unit product', async () => {
    const product = await createProduct('Preview');
    const delivery = await buyQuantity(product.id, 3, 1000);
    const itemId = delivery.items[0]!.id;

    const preview = await service.validateCode(
      worker(),
      clubId,
      CommerceItemType.PRODUCT,
      delivery.code,
      false,
    );
    expect(preview.validation).toMatchObject({
      accessItems: [expect.objectContaining({ id: itemId, quantity: 3, deliveredQuantity: 0 })],
    });
  });

  it('confirms a partial quantity, leaving the delivery AVAILABLE for the rest', async () => {
    const product = await createProduct('Partial quantity');
    const delivery = await buyQuantity(product.id, 3, 1000);
    const itemId = delivery.items[0]!.id;

    const partial = await service.validateCode(
      worker(),
      clubId,
      CommerceItemType.PRODUCT,
      delivery.code,
      true,
      [{ id: itemId, quantity: 2 }],
    );
    expect(partial.validation).toMatchObject({
      isValid: true,
      statusLabel: 'ENTREGA PARCIAL',
      accessItems: [expect.objectContaining({ id: itemId, quantity: 3, deliveredQuantity: 2 })],
    });

    const afterPartial = await prisma.productDelivery.findUniqueOrThrow({
      where: { id: delivery.id },
      include: { items: true },
    });
    expect(afterPartial.status).toBe('AVAILABLE');
    expect(afterPartial.items[0]!.deliveredQuantity).toBe(2);

    const final = await service.validateCode(
      worker(),
      clubId,
      CommerceItemType.PRODUCT,
      delivery.code,
      true,
      [{ id: itemId, quantity: 1 }],
    );
    expect(final.validation).toMatchObject({ isValid: true, statusLabel: 'ENTREGADO CORRECTAMENTE' });

    const afterFinal = await prisma.productDelivery.findUniqueOrThrow({ where: { id: delivery.id } });
    expect(afterFinal.status).toBe('USED');
  });

  it('confirms one of two distinct products in a combined QR, leaving the other pending', async () => {
    const productA = await createProduct('Combined A');
    const productB = await createProduct('Combined B');
    const delivery = await buyCombined([
      { productId: productA.id, quantity: 1, priceCents: 1000 },
      { productId: productB.id, quantity: 1, priceCents: 1000 },
    ]);
    expect(delivery.items).toHaveLength(2);
    const itemA = delivery.items.find((item) => item.productId === productA.id)!;
    const itemB = delivery.items.find((item) => item.productId === productB.id)!;

    const partial = await service.validateCode(
      worker(),
      clubId,
      CommerceItemType.PRODUCT,
      delivery.code,
      true,
      [{ id: itemA.id, quantity: 1 }],
    );
    expect(partial.validation.statusLabel).toBe('ENTREGA PARCIAL');

    const stillAvailable = await prisma.productDelivery.findUniqueOrThrow({
      where: { id: delivery.id },
    });
    expect(stillAvailable.status).toBe('AVAILABLE');

    const confirmed = await service.validateCode(
      worker(),
      clubId,
      CommerceItemType.PRODUCT,
      delivery.code,
      true,
      [{ id: itemB.id, quantity: 1 }],
    );
    expect(confirmed.validation.statusLabel).toBe('ENTREGADO CORRECTAMENTE');
  });

  it('omitting items still redeems everything pending (legacy one-tap behavior)', async () => {
    const product = await createProduct('Legacy full redeem');
    const delivery = await buyQuantity(product.id, 2, 1000);

    const confirmed = await service.validateCode(
      worker(),
      clubId,
      CommerceItemType.PRODUCT,
      delivery.code,
      true,
    );
    expect(confirmed.validation.statusLabel).toBe('ENTREGADO CORRECTAMENTE');

    const after = await prisma.productDelivery.findUniqueOrThrow({
      where: { id: delivery.id },
      include: { items: true },
    });
    expect(after.status).toBe('USED');
    expect(after.items[0]!.deliveredQuantity).toBe(2);
  });

  it('rejects confirming more than the remaining quantity', async () => {
    const product = await createProduct('Over request');
    const delivery = await buyQuantity(product.id, 2, 1000);
    const itemId = delivery.items[0]!.id;

    await expect(
      service.validateCode(worker(), clubId, CommerceItemType.PRODUCT, delivery.code, true, [
        { id: itemId, quantity: 3 },
      ]),
    ).rejects.toMatchObject({
      response: { error: { code: 'ITEM_QUANTITY_EXCEEDS_REMAINING' } },
    });

    const unchanged = await prisma.productDelivery.findUniqueOrThrow({
      where: { id: delivery.id },
      include: { items: true },
    });
    expect(unchanged.status).toBe('AVAILABLE');
    expect(unchanged.items[0]!.deliveredQuantity).toBe(0);
  });

  it('rejects an item id that does not belong to this delivery', async () => {
    const productA = await createProduct('Foreign A');
    const productB = await createProduct('Foreign B');
    const deliveryA = await buyQuantity(productA.id, 1, 1000);
    const deliveryB = await buyQuantity(productB.id, 1, 1000);

    await expect(
      service.validateCode(worker(), clubId, CommerceItemType.PRODUCT, deliveryA.code, true, [
        { id: deliveryB.items[0]!.id, quantity: 1 },
      ]),
    ).rejects.toMatchObject({
      response: { error: { code: 'UNKNOWN_DELIVERY_ITEM' } },
    });
  });

  it('lets only one of two concurrent confirmations win the same remaining unit', async () => {
    const product = await createProduct('Concurrent');
    const delivery = await buyQuantity(product.id, 1, 1000);
    const itemId = delivery.items[0]!.id;

    const results = await Promise.allSettled([
      service.validateCode(worker(), clubId, CommerceItemType.PRODUCT, delivery.code, true, [
        { id: itemId, quantity: 1 },
      ]),
      service.validateCode(worker(), clubId, CommerceItemType.PRODUCT, delivery.code, true, [
        { id: itemId, quantity: 1 },
      ]),
    ]);
    const fulfilled = results.filter((result) => result.status === 'fulfilled');
    const rejected = results.filter((result) => result.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);

    const after = await prisma.productDelivery.findUniqueOrThrow({ where: { id: delivery.id } });
    expect(after.status).toBe('USED');
  });
});
