import { ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { IsBoolean } from 'class-validator';
import { OptionalField } from '../../../../shared/presentation/dto-fields';
import { CreateProductDto } from './create-product.dto';

export class UpdateProductDto extends PartialType(CreateProductDto, {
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
