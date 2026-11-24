import { Body, Controller, Delete, Get, Patch, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { MessageResponseDto } from '../../../shared/presentation/response.dto';
import { AuthenticatedUser, CurrentUser } from '../../identity/presentation/current-user';
import { AccessTokenGuard } from '../../identity/presentation/guards/access-token.guard';
import { UserProfileResponseDto } from '../../identity/presentation/identity.response.dto';
import { UsersService } from '../application/users.service';
import { SearchUsersDto } from './dto/search-users.dto';
import { UpdateMyProfileDto } from './dto/update-my-profile.dto';
import { UserSearchResponseDto } from './users.response.dto';

@ApiTags('Users')
@ApiBearerAuth()
@UseGuards(AccessTokenGuard)
@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get('search')
  @ApiOperation({
    summary: 'Buscar usuarios por nombre o teléfono (ADMIN, SUPER_ADMIN)',
    description:
      'Roles permitidos: ADMIN, SUPER_ADMIN. Requiere accessToken. Se usa para buscar usuarios por nombre, telefono o email y seleccionar uno sin ingresar su ID manualmente. ADMIN recibe usuarios activos; SUPER_ADMIN puede buscar usuarios de la plataforma.',
  })
  @ApiResponse({
    type: UserSearchResponseDto,
    status: 200,
    description: 'Usuarios encontrados correctamente.',
  })
  searchUsers(
    @CurrentUser() currentUser: AuthenticatedUser,
    @Query() query: SearchUsersDto,
  ): Promise<UserSearchResponseDto> {
    return this.usersService.searchUsers(currentUser, query);
  }

  @Patch('me')
  @ApiOperation({
    summary: 'Actualizar perfil propio (CUSTOMER, WORKER, ADMIN, SUPER_ADMIN)',
    description:
      'Permite actualizar nombre, email y foto de perfil del usuario autenticado usando accessToken.',
  })
  @ApiResponse({
    type: UserProfileResponseDto,
    status: 200,
    description: 'Perfil actualizado correctamente.',
  })
  updateMyProfile(
    @CurrentUser() currentUser: AuthenticatedUser,
    @Body() body: UpdateMyProfileDto,
  ): Promise<UserProfileResponseDto> {
    return this.usersService.updateMyProfile(currentUser, body);
  }

  @Delete('me')
  @ApiOperation({
    summary: 'Eliminar mi cuenta (CUSTOMER, WORKER, ADMIN, SUPER_ADMIN)',
    description:
      'Elimina la cuenta del usuario autenticado: se anonimiza su informacion personal, se revocan todas sus sesiones y se conservan unicamente los registros que deben preservarse por obligacion legal, fraude, seguridad o defensa de reclamos. Falla con WALLET_BALANCE_NOT_ZERO si la billetera tiene saldo, o con ACTIVE_BUSINESS_ADMIN si el usuario administra un negocio.',
  })
  @ApiResponse({
    type: MessageResponseDto,
    status: 200,
    description: 'Cuenta eliminada correctamente.',
  })
  deleteMyAccount(
    @CurrentUser() currentUser: AuthenticatedUser,
  ): Promise<MessageResponseDto> {
    return this.usersService.deleteMyAccount(currentUser);
  }
}
