/// <reference types="jest" />
import 'dotenv/config';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { CommerceItemType, OrderPaymentMethod, UserRole } from '@prisma/client';
import { PrismaService } from '@shared/infrastructure/prisma/prisma.service';
import { UploadsService } from '@modules/uploads/application/uploads.service';
import { SimulatedPaymentGateway } from '@modules/commerce/infrastructure/simulated-payment.gateway';
import { CommerceService } from '@modules/commerce/application/commerce.service';
import { LedgerService } from '@modules/wallets/application/ledger.service';

jest.setTimeout(60_000);

describe('Club sales report', () => {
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
  let adminId: string;
  let clubId: string;
  let productA: { id: string; name: string };
  let productB: { id: string; name: string };
  let promotionId: string;
  let promotionName: string;
  let ticketTypeId: string;
  let ticketTypeName: string;
  let eventId: string;
  let eventName: string;
  const orderIds: string[] = [];

  const admin = () => ({ id: adminId, role: UserRole.ADMIN });

  const dayAgo = (days: number) => new Date(Date.now() - days * 86_400_000);

  async function seedPaidOrder(options: {
    paymentMethod: OrderPaymentMethod;
    paidAt: Date;
    items: Array<{
      itemType: CommerceItemType;
      itemId: string;
      nameSnapshot: string;
      quantity: number;
      unitPriceCents: number;
      eventId?: string;
    }>;
    paymentAttempt?: { marketplaceFeeCents?: number; gatewayFeeCents?: number };
  }) {
    const totalCents = options.items.reduce(
      (sum, item) => sum + item.unitPriceCents * item.quantity,
      0,
    );
    const order = await prisma.order.create({
      data: {
        userId: adminId,
        clubId,
        status: 'PAID',
        paidAt: options.paidAt,
        createdAt: options.paidAt,
        totalCents,
        currency: 'PEN',
        paymentMethod: options.paymentMethod,
        items: {
          create: options.items.map((item) => ({
            clubId,
            itemType: item.itemType,
            itemId: item.itemId,
            nameSnapshot: item.nameSnapshot,
            quantity: item.quantity,
            unitPriceCents: item.unitPriceCents,
            totalCents: item.unitPriceCents * item.quantity,
            eventId: item.eventId,
          })),
        },
        ...(options.paymentAttempt
          ? {
              paymentAttempts: {
                create: {
                  status: 'APPROVED',
                  provider: options.paymentMethod.toLowerCase(),
                  amountCents: totalCents,
                  currency: 'PEN',
                  approvedAt: options.paidAt,
                  marketplaceFeeCents: options.paymentAttempt.marketplaceFeeCents,
                  gatewayFeeCents: options.paymentAttempt.gatewayFeeCents,
                },
              },
            }
          : {}),
      },
    });
    orderIds.push(order.id);
    return order;
  }

  beforeAll(async () => {
    await prisma.$connect();
    const adminUser = await prisma.user.create({
      data: {
        phoneCountryCode: '+51',
        phoneNumber: `98${Date.now().toString().slice(-7)}`,
        passwordHash: 'test',
        fullName: `Sales Report Admin ${suffix}`,
        status: 'ACTIVE',
        role: 'ADMIN',
      },
    });
    adminId = adminUser.id;
    const club = await prisma.club.create({
      data: { name: `Sales Report Club ${suffix}`, status: 'ACTIVE' },
    });
    clubId = club.id;
    await prisma.clubAdmin.create({ data: { clubId, userId: adminId } });

    productA = await prisma.product.create({
      data: { clubId, name: `Product A ${suffix}`, priceCents: 1000, stockQuantity: 50, status: 'ACTIVE' },
      select: { id: true, name: true },
    });
    productB = await prisma.product.create({
      data: { clubId, name: `Product B ${suffix}`, priceCents: 500, stockQuantity: 50, status: 'ACTIVE' },
      select: { id: true, name: true },
    });
    const promotion = await prisma.promotion.create({
      data: {
        clubId,
        name: `Promo ${suffix}`,
        pricingMode: 'MANUAL_FINAL_PRICE',
        basePriceCents: 2000,
        finalPriceCents: 1500,
        currency: 'PEN',
        status: 'ACTIVE',
      },
    });
    promotionId = promotion.id;
    promotionName = promotion.name;
    const event = await prisma.event.create({
      data: {
        clubId,
        name: `Event ${suffix}`,
        startsAt: dayAgo(-10),
        endsAt: dayAgo(-9),
        capacity: 100,
        status: 'PUBLISHED',
      },
    });
    eventId = event.id;
    eventName = event.name;
    const ticketType = await prisma.ticketType.create({
      data: { clubId, eventId, name: `VIP ${suffix}`, priceCents: 3000, quantityTotal: 100 },
    });
    ticketTypeId = ticketType.id;
    ticketTypeName = ticketType.name;

    // Day -2: Product A via Mercado Pago, Product B via pago presencial.
    await seedPaidOrder({
      paymentMethod: 'MERCADO_PAGO',
      paidAt: dayAgo(2),
      items: [
        { itemType: CommerceItemType.PRODUCT, itemId: productA.id, nameSnapshot: productA.name, quantity: 2, unitPriceCents: 1000 },
      ],
    });
    await seedPaidOrder({
      paymentMethod: 'PAGO_PRESENCIAL',
      paidAt: dayAgo(2),
      items: [
        { itemType: CommerceItemType.PRODUCT, itemId: productB.id, nameSnapshot: productB.name, quantity: 1, unitPriceCents: 500 },
      ],
    });
    // Day -1: Promotion via Mercado Pago, Ticket via billetera.
    await seedPaidOrder({
      paymentMethod: 'MERCADO_PAGO',
      paidAt: dayAgo(1),
      items: [
        { itemType: CommerceItemType.PROMOTION, itemId: promotionId, nameSnapshot: promotionName, quantity: 1, unitPriceCents: 1500 },
      ],
    });
    await seedPaidOrder({
      paymentMethod: 'BEERRY_WALLET',
      paidAt: dayAgo(1),
      items: [
        {
          itemType: CommerceItemType.TICKET,
          itemId: ticketTypeId,
          nameSnapshot: ticketTypeName,
          quantity: 3,
          unitPriceCents: 3000,
          eventId,
        },
      ],
    });
    // A non-PAID order and an out-of-range order, both must be excluded.
    await prisma.order.create({
      data: {
        userId: adminId,
        clubId,
        status: 'PENDING',
        totalCents: 999_999,
        currency: 'PEN',
        paymentMethod: 'MERCADO_PAGO',
        items: {
          create: [
            {
              clubId,
              itemType: CommerceItemType.PRODUCT,
              itemId: productA.id,
              nameSnapshot: productA.name,
              quantity: 1,
              unitPriceCents: 999_999,
              totalCents: 999_999,
            },
          ],
        },
      },
    }).then((order) => orderIds.push(order.id));
    await seedPaidOrder({
      paymentMethod: 'MERCADO_PAGO',
      paidAt: dayAgo(60),
      items: [
        { itemType: CommerceItemType.PRODUCT, itemId: productA.id, nameSnapshot: productA.name, quantity: 1, unitPriceCents: 1000 },
      ],
    });
  });

  afterAll(async () => {
    await prisma.orderItem.deleteMany({ where: { orderId: { in: orderIds } } });
    await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
    await prisma.ticketType.deleteMany({ where: { id: ticketTypeId } });
    await prisma.event.deleteMany({ where: { id: eventId } });
    await prisma.promotion.deleteMany({ where: { id: promotionId } });
    await prisma.product.deleteMany({ where: { id: { in: [productA.id, productB.id] } } });
    await prisma.clubAdmin.deleteMany({ where: { clubId } });
    await prisma.club.deleteMany({ where: { id: clubId } });
    await prisma.user.deleteMany({ where: { id: adminId } });
    await prisma.$disconnect();
  });

  it('builds the full report scoped to the requested date range', async () => {
    const report = await service.getClubSalesReport(admin(), clubId, {
      from: dayAgo(3).toISOString(),
      to: dayAgo(0).toISOString(),
    });

    // 2000 (productA) + 500 (productB) + 1500 (promo) + 9000 (3 tickets) = 13000
    expect(report.summary.totalRevenueCents).toBe(13_000);
    expect(report.summary.totalOrders).toBe(4);
    expect(report.summary.averageOrderValueCents).toBe(3_250);

    const byCategory = Object.fromEntries(
      report.byCategory.map((row) => [row.itemType, row]),
    );
    expect(byCategory.PRODUCT).toMatchObject({ revenueCents: 2_500, unitsSold: 3, orderCount: 2 });
    expect(byCategory.PROMOTION).toMatchObject({ revenueCents: 1_500, unitsSold: 1, orderCount: 1 });
    expect(byCategory.TICKET).toMatchObject({ revenueCents: 9_000, unitsSold: 3, orderCount: 1 });

    const byPayment = Object.fromEntries(
      report.byPaymentMethod.map((row) => [row.paymentMethod, row]),
    );
    expect(byPayment.MERCADO_PAGO).toMatchObject({ revenueCents: 2_000 + 1_500 });
    expect(byPayment.PAGO_PRESENCIAL).toMatchObject({ revenueCents: 500 });
    expect(byPayment.BEERRY_WALLET).toMatchObject({ revenueCents: 9_000 });

    expect(report.topProducts).toEqual([
      expect.objectContaining({ itemId: productA.id, revenueCents: 2_000, unitsSold: 2 }),
      expect.objectContaining({ itemId: productB.id, revenueCents: 500, unitsSold: 1 }),
    ]);
    expect(report.topPromotions).toEqual([
      expect.objectContaining({ itemId: promotionId, revenueCents: 1_500, unitsSold: 1 }),
    ]);
    expect(report.topTicketTypes).toEqual([
      expect.objectContaining({ itemId: ticketTypeId, revenueCents: 9_000, unitsSold: 3 }),
    ]);
    expect(report.topEvents).toEqual([
      expect.objectContaining({ eventId, name: eventName, revenueCents: 9_000, unitsSold: 3 }),
    ]);

    expect(report.dailySeries).toHaveLength(2);
    const totalFromSeries = report.dailySeries.reduce((sum, point) => sum + point.revenueCents, 0);
    expect(totalFromSeries).toBe(13_000);
  });

  it('excludes orders outside the requested date range', async () => {
    const report = await service.getClubSalesReport(admin(), clubId, {
      from: dayAgo(1.5).toISOString(),
      to: dayAgo(0).toISOString(),
    });
    expect(report.summary.totalRevenueCents).toBe(1_500 + 9_000);
    expect(report.summary.totalOrders).toBe(2);
  });

  describe('commission breakdown', () => {
    beforeAll(async () => {
      // Mercado Pago: Beerry's cut + the gateway's own processing cut.
      await seedPaidOrder({
        paymentMethod: 'MERCADO_PAGO',
        paidAt: dayAgo(0.2),
        items: [
          { itemType: CommerceItemType.PRODUCT, itemId: productA.id, nameSnapshot: productA.name, quantity: 1, unitPriceCents: 10_000 },
        ],
        paymentAttempt: { marketplaceFeeCents: 1_000, gatewayFeeCents: 350 },
      });
      // Pago presencial: only Beerry's cut (no external gateway involved).
      await seedPaidOrder({
        paymentMethod: 'PAGO_PRESENCIAL',
        paidAt: dayAgo(0.2),
        items: [
          { itemType: CommerceItemType.PRODUCT, itemId: productB.id, nameSnapshot: productB.name, quantity: 1, unitPriceCents: 5_000 },
        ],
        paymentAttempt: { marketplaceFeeCents: 500 },
      });
    });

    it('sums Beerry and gateway commissions separately and nets them out', async () => {
      const report = await service.getClubSalesReport(admin(), clubId, {
        from: dayAgo(0.5).toISOString(),
        to: dayAgo(0).toISOString(),
      });

      expect(report.summary.totalRevenueCents).toBe(15_000);
      expect(report.summary.beerryCommissionCents).toBe(1_500);
      expect(report.summary.gatewayCommissionCents).toBe(350);
      expect(report.summary.netRevenueCents).toBe(15_000 - 1_500 - 350);

      const byPayment = Object.fromEntries(
        report.byPaymentMethod.map((row) => [row.paymentMethod, row]),
      );
      expect(byPayment.MERCADO_PAGO).toMatchObject({
        revenueCents: 10_000,
        marketplaceFeeCents: 1_000,
        gatewayFeeCents: 350,
        netRevenueCents: 10_000 - 1_000 - 350,
      });
      expect(byPayment.PAGO_PRESENCIAL).toMatchObject({
        revenueCents: 5_000,
        marketplaceFeeCents: 500,
        gatewayFeeCents: 0,
        netRevenueCents: 5_000 - 500,
      });
    });
  });
});
