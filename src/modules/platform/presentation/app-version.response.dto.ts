import { ApiProperty } from '@nestjs/swagger';

export class AppVersionResponseDto {
  @ApiProperty({ type: 'string', description: 'Versión mínima soportada, formato x.y.z.' })
  minSupportedVersion!: string;

  @ApiProperty({ type: 'string', description: 'Última versión publicada, formato x.y.z.' })
  latestVersion!: string;

  @ApiProperty({
    type: 'string',
    nullable: true,
    description: 'URL de la tienda (Play Store/App Store). Null mientras la app no esté publicada.',
  })
  storeUrl!: string | null;
}
