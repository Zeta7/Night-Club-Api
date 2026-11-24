/// <reference types="jest" />
import { CommerceService } from '@modules/commerce/application/commerce.service';
import { SimulatedPaymentGateway } from '@modules/commerce/infrastructure/simulated-payment.gateway';
import { UploadsService } from '@modules/uploads/application/uploads.service';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '@shared/infrastructure/prisma/prisma.service';
import { UserRole } from '@prisma/client';

describe('CommerceService.createWalletTopUp', () => {
  it('always rejects WALLET_TOP_UP_DISABLED (top-ups are off; only Mercado Pago and in-app referral credit remain)', async () => {
    const service = new CommerceService(
      {} as PrismaService,
      new ConfigService(),
      {} as UploadsService,
      new SimulatedPaymentGateway(),
    );

    await expect(
      service.createWalletTopUp({ id: 'user-1', role: UserRole.CUSTOMER }, 1000, 'idempotency-key'),
    ).rejects.toMatchObject({ response: { error: { code: 'WALLET_TOP_UP_DISABLED' } } });
  });
});
