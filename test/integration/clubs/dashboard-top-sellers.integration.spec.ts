/// <reference types="jest" />
import 'dotenv/config';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { CommerceItemType, UserRole } from '@prisma/client';
import { PrismaService } from '@shared/infrastructure/prisma/prisma.service';
import { UploadsService } from '@modules/uploads/application/uploads.service';
import { FeaturedCampaignsService } from '@modules/featured-campaigns/application/featured-campaigns.service';
import { ClubsService } from '@modules/clubs/application/clubs.service';

jest.setTimeout(60_000);

// topProducts/topPromotions used to sort by stockQuantity/updatedAt instead of
// actual revenue, and that same stock-sorted query doubled as the low-stock
// alert source (so a shop with many products never saw real low-stock alerts).
describe('Admin dashboard top sellers', () => {
  const config = new ConfigService();
  const prisma = new PrismaService(config);
  const uploads = {
    createReadableImageUrl: jest.fn(async () => null),
  } as unknown as UploadsService;
  const featuredCampaigns = {} as unknown as FeaturedCampaignsService;
  const service = new ClubsService(prisma, config, uploads, featuredCampaigns);
  const suffix = randomUUID().slice(0, 8);
  let adminId: string;
  let clubId: string;
  let highStockLowRevenue: { id: string; name: string };
  let lowStockHighRevenue: { id: string; name: string };
  const orderIds: string[] = [];

  const admin = () => ({ id: adminId, role: UserRole.ADMIN });

  beforeAll(async () => {
    await prisma.$connect();
    const adminUser = await prisma.user.create({
      data: {
        phoneCountryCode: '+51',
        phoneNumber: `99${Date.now().toString().slice(-7)}`,
        passwordHash: 'test',
        fullName: `Dashboard Admin ${suffix}`,
        status: 'ACTIVE',
        role: 'ADMIN',
      },
    });
    adminId = adminUser.id;
    const club = await prisma.club.create({
      data: { name: `Dashboard Club ${suffix}`, status: 'ACTIVE' },
    });
    clubId = club.id;
    await prisma.clubAdmin.create({ data: { clubId, userId: adminId } });

    highStockLowRevenue = await prisma.product.create({
      data: {
        clubId,
        name: `High stock, no sales ${suffix}`,
        priceCents: 1000,
        stockQuantity: 200,
        status: 'ACTIVE',
      },
      select: { id: true, name: true },
    });
    lowStockHighRevenue = await prisma.product.create({
      data: {
        clubId,
        name: `Low stock, best seller ${suffix}`,
        priceCents: 1000,
        stockQuantity: 2,
        status: 'ACTIVE',
      },
      select: { id: true, name: true },
    });

    const order = await prisma.order.create({
      data: {
        userId: adminId,
        clubId,
        status: 'PAID',
        paidAt: new Date(),
        totalCents: 10_000,
        currency: 'PEN',
        paymentMethod: 'MERCADO_PAGO',
        items: {
          create: [
            {
              clubId,
              itemType: CommerceItemType.PRODUCT,
              itemId: lowStockHighRevenue.id,
              nameSnapshot: lowStockHighRevenue.name,
              quantity: 10,
              unitPriceCents: 1000,
              totalCents: 10_000,
            },
          ],
        },
      },
    });
    orderIds.push(order.id);
  });

  afterAll(async () => {
    await prisma.orderItem.deleteMany({ where: { orderId: { in: orderIds } } });
    await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
    await prisma.product.deleteMany({
      where: { id: { in: [highStockLowRevenue.id, lowStockHighRevenue.id] } },
    });
    await prisma.clubAdmin.deleteMany({ where: { clubId } });
    await prisma.club.deleteMany({ where: { id: clubId } });
    await prisma.user.deleteMany({ where: { id: adminId } });
    await prisma.$disconnect();
  });

  it('ranks topProducts by revenue, not by stock level', async () => {
    const dashboard = await service.getAdminDashboard(admin());
    expect(dashboard.hasClub).toBe(true);
    if (!dashboard.hasClub) return;
    const productIds = dashboard.topProducts.map((product) => product.id);
    expect(productIds).toContain(lowStockHighRevenue.id);
    expect(productIds).not.toContain(highStockLowRevenue.id);
    const bestSeller = dashboard.topProducts.find(
      (product) => product.id === lowStockHighRevenue.id,
    );
    expect(bestSeller).toMatchObject({ revenueCents: 10_000, unitsSold: 10 });
  });

  it('still surfaces the low-stock product as an alert, independent of its sales rank', async () => {
    const dashboard = await service.getAdminDashboard(admin());
    if (!dashboard.hasClub) return;
    const alertResourceIds = dashboard.alerts.map((alert) => alert.resourceId);
    expect(alertResourceIds).toContain(lowStockHighRevenue.id);
    expect(alertResourceIds).not.toContain(highStockLowRevenue.id);
  });
});
