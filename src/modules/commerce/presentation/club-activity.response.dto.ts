import { ApiProperty } from '@nestjs/swagger';
import { AuditSeverity, UserRole } from '@prisma/client';

export class ClubActivityEntryDto {
  @ApiProperty({ type: 'string' })
  id!: string;

  @ApiProperty({ type: 'string' })
  actorUserId!: string;

  @ApiProperty({ type: 'string' })
  actorName!: string;

  @ApiProperty({ enum: UserRole, enumName: 'UserRole', nullable: true })
  actorRole!: UserRole | null;

  @ApiProperty({ type: 'string', description: 'Acción en mayúsculas (p. ej. VALIDATE_TICKET).' })
  action!: string;

  @ApiProperty({ type: 'string', description: 'Tipo de recurso (p. ej. ORDER, CLUB_WORKER).' })
  resourceType!: string;

  @ApiProperty({ type: 'string' })
  resourceId!: string;

  @ApiProperty({ enum: AuditSeverity, enumName: 'AuditSeverity' })
  severity!: AuditSeverity;

  @ApiProperty({ type: 'string', format: 'date-time' })
  createdAt!: Date;
}

export class ClubActivityPaginationDto {
  @ApiProperty({ type: 'integer' })
  page!: number;

  @ApiProperty({ type: 'integer' })
  pageSize!: number;

  @ApiProperty({ type: 'integer' })
  total!: number;

  @ApiProperty({ type: 'integer' })
  totalPages!: number;
}

export class ClubActivityPageDto {
  @ApiProperty({ type: () => [ClubActivityEntryDto] })
  items!: ClubActivityEntryDto[];

  @ApiProperty({ type: () => ClubActivityPaginationDto })
  pagination!: ClubActivityPaginationDto;
}
