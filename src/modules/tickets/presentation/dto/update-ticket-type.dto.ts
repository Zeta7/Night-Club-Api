import { ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { IsBoolean } from 'class-validator';
import { OptionalField } from '../../../../shared/presentation/dto-fields';
import { CreateTicketTypeDto } from './create-ticket-type.dto';

export class UpdateTicketTypeDto extends PartialType(CreateTicketTypeDto, {
  skipNullProperties: false,
}) {
  @ApiPropertyOptional({
    description:
      'Quita el override de pago presencial (vuelve a heredar el flag del negocio). No combinar con venuePaymentOverride.',
    default: false,
  })
  @OptionalField()
  @IsBoolean()
  clearVenuePaymentOverride?: boolean;
}
