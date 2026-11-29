import { ClubStatus, Prisma, SellerConnectionStatus } from '@prisma/client';

/**
 * Catalogue visibility and event publication require the club to be able to
 * receive at least one payment method: a live Mercado Pago seller connection,
 * or venue (in-person) payment acceptance. Neither requires the other.
 */
export const paymentReadyClubWhere = (now = new Date()): Prisma.ClubWhereInput => ({
  status: ClubStatus.ACTIVE,
  OR: [
    { sellerConnections: { some: {
      provider: 'mercado_pago', status: SellerConnectionStatus.CONNECTED,
      OR: [{ tokenExpiresAt: null }, { tokenExpiresAt: { gt: now } }],
    } } },
    { acceptsVenuePayment: true },
  ],
});

