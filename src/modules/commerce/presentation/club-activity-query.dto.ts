import { AuditSeverity } from '@prisma/client';
import { Type } from 'class-transformer';
import { IsDateString, IsEnum, IsInt, IsString, Max, Min } from 'class-validator';
import { OptionalField } from '../../../shared/presentation/dto-fields';

export class ClubActivityQueryDto {
  @OptionalField({ description: 'Filtra por un tipo de acción exacto (p. ej. VALIDATE_TICKET).' })
  @IsString()
  action?: string;

  @OptionalField({ description: 'Filtra por el tipo de recurso (p. ej. ORDER, CLUB_WORKER).' })
  @IsString()
  resourceType?: string;

  @OptionalField({ enum: AuditSeverity, enumName: 'AuditSeverity' })
  @IsEnum(AuditSeverity)
  severity?: AuditSeverity;

  @OptionalField({ format: 'date-time', description: 'Inicio del rango (inclusive).' })
  @IsDateString()
  from?: string;

  @OptionalField({ format: 'date-time', description: 'Fin del rango (inclusive).' })
  @IsDateString()
  to?: string;

  @OptionalField({ type: 'integer', description: 'Página a consultar. Por defecto, 1.' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  @OptionalField({ type: 'integer', description: 'Tamaño de página. Por defecto 25, máximo 100.' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize = 25;
}
