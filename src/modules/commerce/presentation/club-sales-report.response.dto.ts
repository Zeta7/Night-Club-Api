import { ApiProperty } from '@nestjs/swagger';
import { CommerceItemType, OrderPaymentMethod } from '@prisma/client';

export class ClubSalesReportSummaryDto {
  @ApiProperty({ type: 'integer', description: 'Venta bruta: lo que pagaron los clientes.' })
  totalRevenueCents!: number;

  @ApiProperty({ type: 'integer' })
  totalOrders!: number;

  @ApiProperty({ type: 'integer' })
  averageOrderValueCents!: number;

  @ApiProperty({
    type: 'integer',
    description: 'Comisión de Beerry sobre el total del rango (todos los métodos de pago).',
  })
  beerryCommissionCents!: number;

  @ApiProperty({
    type: 'integer',
    description:
      'Comisión propia de la pasarela de pago (ej. Mercado Pago), aparte de la de Beerry. ' +
      'Solo se captura desde que este campo existe: ventas previas o procesadas por una vía ' +
      'que no la reporta (ej. la API de Órdenes de Mercado Pago) quedan en 0 aunque hayan tenido una comisión real.',
  })
  gatewayCommissionCents!: number;

  @ApiProperty({
    type: 'integer',
    description: 'Neto para el negocio: venta bruta menos comisión de Beerry y de la pasarela.',
  })
  netRevenueCents!: number;

  @ApiProperty({ type: 'string' })
  currency!: string;

  @ApiProperty({ type: 'string', format: 'date-time' })
  from!: Date;

  @ApiProperty({ type: 'string', format: 'date-time' })
  to!: Date;
}

export class ClubSalesByCategoryDto {
  @ApiProperty({ enum: CommerceItemType, enumName: 'CommerceItemType' })
  itemType!: CommerceItemType;

  @ApiProperty({ type: 'integer' })
  revenueCents!: number;

  @ApiProperty({ type: 'integer' })
  unitsSold!: number;

  @ApiProperty({ type: 'integer' })
  orderCount!: number;
}

export class ClubSalesByPaymentMethodDto {
  @ApiProperty({ enum: OrderPaymentMethod, enumName: 'OrderPaymentMethod' })
  paymentMethod!: OrderPaymentMethod;

  @ApiProperty({ type: 'integer' })
  revenueCents!: number;

  @ApiProperty({ type: 'integer' })
  orderCount!: number;

  @ApiProperty({ type: 'integer', description: 'Comisión de Beerry para este método de pago.' })
  marketplaceFeeCents!: number;

  @ApiProperty({
    type: 'integer',
    description: 'Comisión propia de la pasarela para este método de pago (0 si no aplica o no se reportó).',
  })
  gatewayFeeCents!: number;

  @ApiProperty({ type: 'integer', description: 'revenueCents menos ambas comisiones.' })
  netRevenueCents!: number;
}

export class ClubSalesTopItemDto {
  @ApiProperty({ type: 'string' })
  itemId!: string;

  @ApiProperty({ type: 'string' })
  name!: string;

  @ApiProperty({ type: 'integer' })
  revenueCents!: number;

  @ApiProperty({ type: 'integer' })
  unitsSold!: number;
}

export class ClubSalesTopEventDto {
  @ApiProperty({ type: 'string' })
  eventId!: string;

  @ApiProperty({ type: 'string' })
  name!: string;

  @ApiProperty({ type: 'integer' })
  revenueCents!: number;

  @ApiProperty({ type: 'integer' })
  unitsSold!: number;
}

export class ClubSalesDailyPointDto {
  @ApiProperty({ type: 'string', format: 'date' })
  date!: string;

  @ApiProperty({ type: 'integer' })
  revenueCents!: number;

  @ApiProperty({ type: 'integer' })
  orderCount!: number;
}

export class ClubSalesReportResponseDto {
  @ApiProperty({ type: () => ClubSalesReportSummaryDto })
  summary!: ClubSalesReportSummaryDto;

  @ApiProperty({ type: () => [ClubSalesByCategoryDto] })
  byCategory!: ClubSalesByCategoryDto[];

  @ApiProperty({ type: () => [ClubSalesByPaymentMethodDto] })
  byPaymentMethod!: ClubSalesByPaymentMethodDto[];

  @ApiProperty({ type: () => [ClubSalesTopItemDto] })
  topProducts!: ClubSalesTopItemDto[];

  @ApiProperty({ type: () => [ClubSalesTopItemDto] })
  topPromotions!: ClubSalesTopItemDto[];

  @ApiProperty({ type: () => [ClubSalesTopItemDto] })
  topTicketTypes!: ClubSalesTopItemDto[];

  @ApiProperty({ type: () => [ClubSalesTopEventDto] })
  topEvents!: ClubSalesTopEventDto[];

  @ApiProperty({ type: () => [ClubSalesDailyPointDto] })
  dailySeries!: ClubSalesDailyPointDto[];
}
