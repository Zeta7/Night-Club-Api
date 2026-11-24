import { IsBoolean } from 'class-validator';

export class VenuePaymentAcceptanceDto {
  @IsBoolean()
  enabled!: boolean;
}
