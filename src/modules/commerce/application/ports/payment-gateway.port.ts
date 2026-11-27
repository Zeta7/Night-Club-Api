import { JsonObject } from '../../../../shared/domain/json';
export const PAYMENT_GATEWAY = Symbol('PAYMENT_GATEWAY');
export const WALLET_TOP_UP_PAYMENT_GATEWAY = Symbol('WALLET_TOP_UP_PAYMENT_GATEWAY');
export const REFUND_GATEWAY = Symbol('REFUND_GATEWAY');

export type PaymentOutcome =
  | 'APPROVED'
  | 'REJECTED'
  | 'PENDING'
  | 'CANCELLED'
  | 'EXPIRED'
  | 'REFUND_PENDING'
  | 'REFUNDED'
  | 'PARTIALLY_REFUNDED'
  | 'CHARGEBACK';

export type CreatePaymentInput = {
  attemptId: string;
  orderId: string;
  amountCents: number;
  currency: string;
  payerEmail?: string;
  subject: string;
  expiresAt?: Date;
  clubId?: string;
  marketplaceFeeCents?: number;
  sellerExternalId?: string;
  operationType?: 'ORDER' | 'WALLET_TOP_UP' | 'FEATURED_CAMPAIGN';
};

export type CreatePaymentResult = {
  externalPaymentId: string;
  status: 'PENDING';
  checkoutUrl?: string;
  providerData?: JsonObject;
  sellerExternalId?: string;
};

export type VerifiedPaymentEvent = {
  provider: string;
  providerEventId: string;
  externalPaymentId: string;
  outcome: PaymentOutcome;
  failureCode?: string;
  failureMessage?: string;
  payload?: JsonObject;
  attemptId?: string;
  orderId?: string;
  clubId?: string;
  amountCents?: number;
  currency?: string;
  sellerExternalId?: string;
  marketplaceFeeCents?: number;
  /** The gateway's own processing commission (e.g. Mercado Pago's cut), separate from our marketplace fee. Undefined when the gateway doesn't report it. */
  gatewayFeeCents?: number;
  refundedAmountCents?: number;
};

export type CreateRefundInput = {
  paymentId: string;
  sellerExternalId: string;
  amountCents: number;
  idempotencyKey: string;
};

export type CreateRefundResult = {
  externalRefundId: string;
  status: 'PENDING';
};

export interface PaymentGateway {
  readonly provider: string;
  createPayment(input: CreatePaymentInput): Promise<CreatePaymentResult>;
  queryExternalPayment?(
    externalPaymentId: string,
    sellerExternalId?: string,
  ): Promise<VerifiedPaymentEvent>;
  queryPaymentByExternalReference?(
    externalReference: string,
    sellerExternalId?: string,
  ): Promise<VerifiedPaymentEvent | null>;
  verifyPaymentToken?(token: string): Promise<VerifiedPaymentEvent>;
  createSimulatedEvent?(
    externalPaymentId: string,
    outcome: PaymentOutcome,
    options?: { gatewayFeeCents?: number },
  ): VerifiedPaymentEvent;
}

export interface RefundGateway {
  readonly provider: string;
  createRefund(input: CreateRefundInput): Promise<CreateRefundResult>;
  queryRefund?(input: {
    paymentId: string;
    sellerExternalId: string;
    refundId: string;
  }): Promise<{ id: string; amountCents: number; status: string; payment: VerifiedPaymentEvent }>;
}
