/// <reference types="jest" />
import 'dotenv/config';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { CommerceItemType, SellerConnectionStatus, UserRole } from '@prisma/client';
import { PrismaService } from '@shared/infrastructure/prisma/prisma.service';
import { UploadsService } from '@modules/uploads/application/uploads.service';
import { SimulatedPaymentGateway } from '@modules/commerce/infrastructure/simulated-payment.gateway';
import { PaymentGateway } from '@modules/commerce/application/ports/payment-gateway.port';
import { CommerceService } from '@modules/commerce/application/commerce.service';
import { LedgerService } from '@modules/wallets/application/ledger.service';
import { MarketplaceFeeService } from '@modules/platform/application/marketplace-fee.service';
import { AuditService } from '@modules/audit/application/audit.service';

jest.setTimeout(60_000);

/**
 * `resolveCartSource()` gated every cart item's availability purely on
 * whether Mercado Pago was connected, regardless of `acceptsVenuePayment` --
 * a club with only venue (in-person) payment enabled could never add an item
 * to cart or check out. Existing cart tests use SimulatedPaymentGateway,
 * whose `provider !== 'mercado_pago'` short-circuit made this bug invisible;
 * this one reports `provider: 'mercado_pago'` (like the real gateway) while
 * delegating actual payment calls to the simulator, so it exercises the
 * exact check that was broken.
 */
class MercadoPagoLikeGateway implements PaymentGateway {
  readonly provider = 'mercado_pago';
  private readonly delegate = new SimulatedPaymentGateway();
  createPayment: PaymentGateway['createPayment'] = (input) => this.delegate.createPayment(input);
  createSimulatedEvent: NonNullable<PaymentGateway['createSimulatedEvent']> = (
    externalPaymentId,
    outcome,
    options,
  ) => this.delegate.createSimulatedEvent(externalPaymentId, outcome, options);
}

describe('Cart item availability honors venue payment without a Mercado Pago connection', () => {
  const config = new ConfigService();
  const prisma = new PrismaService(config);
  const gateway = new MercadoPagoLikeGateway();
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
  let venueOnlyClubId: string;
  let gatewayOnlyClubId: string;
  let connectedClubId: string;
  const productIds: string[] = [];

  const customer = () => ({ id: customerId, role: UserRole.CUSTOMER });

  beforeAll(async () => {
    await prisma.$connect();
    const customerUser = await prisma.user.create({
      data: {
        phoneCountryCode: '+51',
        phoneNumber: `93${Date.now().toString().slice(-7)}`,
        passwordHash: 'test',
        fullName: `Venue Cart Customer ${suffix}`,
        status: 'ACTIVE',
      },
    });
    customerId = customerUser.id;
    const [venueOnlyClub, gatewayOnlyClub, connectedClub] = await Promise.all([
      prisma.club.create({
        data: { name: `Venue-only Club ${suffix}`, status: 'ACTIVE', acceptsVenuePayment: true },
      }),
      prisma.club.create({
        data: { name: `Gateway-only Club ${suffix}`, status: 'ACTIVE', acceptsVenuePayment: false },
      }),
      prisma.club.create({
        data: { name: `Connected Club ${suffix}`, status: 'ACTIVE', acceptsVenuePayment: false },
      }),
    ]);
    venueOnlyClubId = venueOnlyClub.id;
    gatewayOnlyClubId = gatewayOnlyClub.id;
    connectedClubId = connectedClub.id;
    await prisma.marketplaceSellerConnection.create({
      data: {
        clubId: connectedClubId,
        provider: 'mercado_pago',
        externalSellerId: `cart-${randomUUID()}`,
        accessTokenEncrypted: 'test',
        scopes: [],
        status: SellerConnectionStatus.CONNECTED,
        tokenExpiresAt: null,
      },
    });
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
    await prisma.marketplaceSellerConnection.deleteMany({ where: { clubId: connectedClubId } });
    await prisma.club.deleteMany({
      where: { id: { in: [venueOnlyClubId, gatewayOnlyClubId, connectedClubId] } },
    });
    await prisma.user.deleteMany({ where: { id: customerId } });
    await prisma.$disconnect();
  });

  async function createProduct(clubId: string, label: string) {
    const product = await prisma.product.create({
      data: {
        clubId,
        name: `${label} ${suffix}`,
        priceCents: 1000,
        stockQuantity: 10,
        status: 'ACTIVE',
      },
    });
    productIds.push(product.id);
    return product;
  }

  it('adds to cart and checks out via venue payment when no seller connection exists', async () => {
    const product = await createProduct(venueOnlyClubId, 'Venue only');

    await service.addCartItem(customer(), {
      id: product.id,
      type: CommerceItemType.PRODUCT,
      quantity: 1,
    });

    const options = await service.paymentOptions(customer());
    expect(options.acceptsVenuePayment).toBe(true);
    expect(options.acceptsMercadoPago).toBe(false);

    const checkout = await service.checkout(customer(), {
      expectedTotalCents: 1000,
      paymentMethod: 'PAGO_PRESENCIAL',
    });
    expect(checkout.orderStatus).toBe('PENDING');
    await prisma.cart.deleteMany({ where: { userId: customerId } });
  });

  it('still blocks cart items when neither venue payment nor Mercado Pago is available', async () => {
    const product = await createProduct(gatewayOnlyClubId, 'Gateway only, disconnected');

    await expect(
      service.addCartItem(customer(), {
        id: product.id,
        type: CommerceItemType.PRODUCT,
        quantity: 1,
      }),
    ).rejects.toMatchObject({
      response: {
        error: {
          code: 'CART_ITEM_UNAVAILABLE',
          message: 'Este negocio todavía no ha habilitado sus pagos con Mercado Pago.',
        },
      },
    });
  });

  it('reports Mercado Pago as available once the club has a live connection', async () => {
    const product = await createProduct(connectedClubId, 'Connected');

    await service.addCartItem(customer(), {
      id: product.id,
      type: CommerceItemType.PRODUCT,
      quantity: 1,
    });

    const options = await service.paymentOptions(customer());
    expect(options.acceptsMercadoPago).toBe(true);
    expect(options.acceptsVenuePayment).toBe(false);
    await prisma.cart.deleteMany({ where: { userId: customerId } });
  });
});
