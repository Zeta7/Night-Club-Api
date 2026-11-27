/// <reference types="jest" />
import 'dotenv/config';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { CommerceItemType, UserRole } from '@prisma/client';
import { PrismaService } from '@shared/infrastructure/prisma/prisma.service';
import { UploadsService } from '@modules/uploads/application/uploads.service';
import { SimulatedPaymentGateway } from '@modules/commerce/infrastructure/simulated-payment.gateway';
import { CommerceService } from '@modules/commerce/application/commerce.service';
import { LedgerService } from '@modules/wallets/application/ledger.service';
import { MarketplaceFeeService } from '@modules/platform/application/marketplace-fee.service';
import { AuditService } from '@modules/audit/application/audit.service';

jest.setTimeout(60_000);

// A club-wide acceptsVenuePayment=true is the prerequisite; venuePaymentOverride
// on a listing can only narrow it (force gateway-only), never widen it.
describe('Per-listing venue payment override', () => {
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
  let clubId: string;
  const productIds: string[] = [];

  const customer = () => ({ id: customerId, role: UserRole.CUSTOMER });

  beforeAll(async () => {
    await prisma.$connect();
    const customerUser = await prisma.user.create({
      data: {
        phoneCountryCode: '+51',
        phoneNumber: `94${Date.now().toString().slice(-7)}`,
        passwordHash: 'test',
        fullName: `Override Customer ${suffix}`,
        status: 'ACTIVE',
      },
    });
    customerId = customerUser.id;
    const club = await prisma.club.create({
      data: { name: `Override Club ${suffix}`, status: 'ACTIVE', acceptsVenuePayment: true },
    });
    clubId = club.id;
  });

  afterAll(async () => {
    await prisma.productDelivery.deleteMany({ where: { ownerUserId: customerId } });
    const orders = await prisma.order.findMany({ where: { userId: customerId }, select: { id: true } });
    const orderIds = orders.map((order) => order.id);
    await prisma.paymentAttempt.deleteMany({ where: { orderId: { in: orderIds } } });
    await prisma.inventoryReservation.deleteMany({ where: { orderId: { in: orderIds } } });
    await prisma.order.deleteMany({ where: { userId: customerId } });
    await prisma.cart.deleteMany({ where: { userId: customerId } });
    await prisma.product.deleteMany({ where: { id: { in: productIds } } });
    await prisma.club.deleteMany({ where: { id: clubId } });
    await prisma.user.deleteMany({ where: { id: customerId } });
    await prisma.$disconnect();
  });

  async function createProduct(label: string, venuePaymentOverride: boolean | null) {
    const product = await prisma.product.create({
      data: {
        clubId,
        name: `${label} ${suffix}`,
        priceCents: 1000,
        stockQuantity: 10,
        status: 'ACTIVE',
        venuePaymentOverride,
      },
    });
    productIds.push(product.id);
    return product;
  }

  it('allows PAGO_PRESENCIAL when the item has no override (inherits the club flag)', async () => {
    const product = await createProduct('Inherits', null);
    await service.addCartItem(customer(), {
      id: product.id,
      type: CommerceItemType.PRODUCT,
      quantity: 1,
    });
    const options = await service.paymentOptions(customer());
    expect(options.acceptsVenuePayment).toBe(true);

    const checkout = await service.checkout(customer(), {
      expectedTotalCents: 1000,
      paymentMethod: 'PAGO_PRESENCIAL',
    });
    expect(checkout.orderStatus).toBe('PENDING');
    await prisma.cart.deleteMany({ where: { userId: customerId } });
  });

  it('blocks PAGO_PRESENCIAL for the whole cart when one item forces gateway-only', async () => {
    const product = await createProduct('Gateway only', false);
    await service.addCartItem(customer(), {
      id: product.id,
      type: CommerceItemType.PRODUCT,
      quantity: 1,
    });

    const options = await service.paymentOptions(customer());
    expect(options.acceptsVenuePayment).toBe(false);

    await expect(
      service.checkout(customer(), {
        expectedTotalCents: 1000,
        paymentMethod: 'PAGO_PRESENCIAL',
      }),
    ).rejects.toMatchObject({
      response: { error: { code: 'VENUE_PAYMENT_NOT_ACCEPTED' } },
    });
    await prisma.cart.deleteMany({ where: { userId: customerId } });
  });

  it('a gateway-only item stops blocking once removed from the cart', async () => {
    const neutral = await createProduct('Stays in cart', null);
    const blocked = await createProduct('Removed from cart', false);
    await service.addCartItem(customer(), {
      id: neutral.id,
      type: CommerceItemType.PRODUCT,
      quantity: 1,
    });
    const cartItem = await service.addCartItem(customer(), {
      id: blocked.id,
      type: CommerceItemType.PRODUCT,
      quantity: 1,
    });
    expect((await service.paymentOptions(customer())).acceptsVenuePayment).toBe(false);

    const blockedCartItem = cartItem.items.find((item) => item.id === blocked.id);
    await service.deleteCartItem(customer(), blockedCartItem!.cartItemId);

    expect((await service.paymentOptions(customer())).acceptsVenuePayment).toBe(true);
    await prisma.cart.deleteMany({ where: { userId: customerId } });
  });
});
