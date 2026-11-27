import { IsDateString } from 'class-validator';
import { OptionalField } from '../../../shared/presentation/dto-fields';

export class ClubSalesReportQueryDto {
  @OptionalField({
    format: 'date-time',
    description: 'Inicio del rango (inclusive). Por defecto, hace 30 días.',
  })
  @IsDateString()
  from?: string;

  @OptionalField({
    format: 'date-time',
    description: 'Fin del rango (inclusive). Por defecto, ahora.',
  })
  @IsDateString()
  to?: string;
}
