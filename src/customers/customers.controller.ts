import {
  Controller,
  Post,
  Get,
  Body,
  Param,
  HttpCode,
  HttpStatus,
  UseGuards,
  ParseUUIDPipe,
} from '@nestjs/common';
import { CustomersService } from './customers.service';
import { CreateCustomerDto } from './dto/create-customer.dto';
import { ApiKeyAuthGuard } from '../core/auth/api-key-auth.guard';
import { CurrentMerchant } from '../core/auth/merchant.decorator';
import type { MerchantContext } from '../core/auth/merchant.decorator';

@Controller('customers')
@UseGuards(ApiKeyAuthGuard)
export class CustomersController {
  constructor(private readonly customersService: CustomersService) {}

  /**
   * POST /customers
   *
   * Crea un cliente para el merchant autenticado.
   * El merchantId se resuelve automáticamente del header Authorization.
   */
  @Post()
  @HttpCode(HttpStatus.CREATED)
  async createCustomer(
    @CurrentMerchant() merchant: MerchantContext,
    @Body() dto: CreateCustomerDto,
  ) {
    return this.customersService.createCustomer(
      merchant.id,
      dto.email,
      dto.name,
    );
  }

  /**
   * GET /customers
   *
   * Lista todos los clientes del merchant autenticado.
   */
  @Get()
  async findAll(@CurrentMerchant() merchant: MerchantContext) {
    return this.customersService.findCustomersByMerchant(merchant.id);
  }

  /**
   * GET /customers/:id
   *
   * Detalle de un cliente específico, verificando que pertenezca al merchant autenticado.
   */
  @Get(':id')
  async findById(
    @CurrentMerchant() merchant: MerchantContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.customersService.findById(merchant.id, id);
  }
}
