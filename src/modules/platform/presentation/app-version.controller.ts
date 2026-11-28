import { Controller, Get, Query } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { PlatformService } from '../application/platform.service';
import { AppVersionQueryDto } from './app-version-query.dto';
import { AppVersionResponseDto } from './app-version.response.dto';

@ApiTags('App Version')
@Controller('app-version')
export class AppVersionController {
  constructor(private readonly platformService: PlatformService) {}

  @Get()
  @ApiOperation({
    summary: 'Consultar la versión mínima soportada y la última versión (PUBLIC)',
    description:
      'Acceso: PUBLIC. No requiere token. Se usa en el arranque de la app, antes de cualquier ' +
      'inicio de sesión, para decidir si la instalación quedó por debajo de la versión mínima ' +
      'soportada y debe bloquearse hasta actualizar.',
  })
  @ApiResponse({ status: 200, type: AppVersionResponseDto })
  getAppVersion(@Query() query: AppVersionQueryDto): Promise<AppVersionResponseDto> {
    return this.platformService.getAppVersionInfo(query.platform);
  }
}
