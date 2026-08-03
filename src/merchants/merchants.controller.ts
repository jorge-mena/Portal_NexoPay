import {
  Controller,
  Post,
  Get,
  Body,
  Param,
  Req,
  HttpCode,
  HttpStatus,
  ParseUUIDPipe,
  UseGuards,
  NotFoundException,
  Query,
  DefaultValuePipe,
  ParseIntPipe,
} from '@nestjs/common';
import { MerchantsService } from './merchants.service';
import { CreateMerchantDto } from './dto/create-merchant.dto';
import { DashboardAuthGuard } from '../core/auth/dashboard-auth.guard';
import { Roles } from '../core/auth/roles.decorator';
import { DashboardRole } from '@prisma/client';

@Controller('merchants')
@UseGuards(DashboardAuthGuard)
@Roles(DashboardRole.PLATFORM_ADMIN)
export class MerchantsController {
  constructor(private readonly merchantsService: MerchantsService) {}

  /**
   * POST /merchants
   *
   * Crea un nuevo merchant y su usuario de dashboard inicial.
   * PROTEGIDO por DashboardAuthGuard (sesión de humano) y rol PLATFORM_ADMIN.
   *
   * Retorna la secretKey y password inicial EN TEXTO PLANO una única vez.
   */
  @Post()
  @HttpCode(HttpStatus.CREATED)
  async createMerchant(@Body() dto: CreateMerchantDto) {
    return this.merchantsService.createMerchant(dto.name, dto.email, dto.password);
  }

  /**
   * GET /merchants
   *
   * Lista los comercios registrados con paginación.
   * PROTEGIDO por DashboardAuthGuard y rol PLATFORM_ADMIN.
   * NUNCA retorna secretKeyHash ni credenciales sensibles de los comercios.
   */
  @Get()
  async listMerchants(
    @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit: number,
    @Query('offset', new DefaultValuePipe(0), ParseIntPipe) offset: number,
  ) {
    return this.merchantsService.listMerchants(limit, offset);
  }

  /**
   * GET /merchants/me
   *
   * Devuelve los datos del comercio autenticado actual en sesión de Dashboard (incluye publishableKey).
   * Accessible por MERCHANT_ADMIN o PLATFORM_ADMIN con merchantId en sesión.
   */
  @Get('me')
  @Roles(DashboardRole.MERCHANT_ADMIN, DashboardRole.PLATFORM_ADMIN)
  async getMyMerchant(@Req() req: any) {
    if (!req.user?.merchantId) {
      throw new NotFoundException('El usuario activo no cuenta con un comercio asociado en su sesión.');
    }
    return this.merchantsService.findById(req.user.merchantId);
  }

  /**
   * GET /merchants/:id
   *
   * Consulta un merchant por ID. PROTEGIDO por DashboardAuthGuard y rol PLATFORM_ADMIN.
   * NUNCA retorna la secretKey ni el secretKeyHash.
   */
  @Get(':id')
  async findById(@Param('id', ParseUUIDPipe) id: string) {
    return this.merchantsService.findById(id);
  }
}

