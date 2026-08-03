import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Patch,
  HttpCode,
  HttpStatus,
  ParseUUIDPipe,
} from '@nestjs/common';
import { AccountsService } from './accounts.service';
import { CreateAccountDto } from './dto/create-account.dto';
import { UpdateBalanceDto } from './dto/update-balance.dto';

@Controller('accounts')
export class AccountsController {
  constructor(private readonly accountsService: AccountsService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  async createAccount(@Body() dto: CreateAccountDto) {
    return this.accountsService.createAccount(dto);
  }

  @Get()
  async getAllAccounts() {
    return this.accountsService.findAll();
  }

  @Get(':id')
  async getAccountById(@Param('id', ParseUUIDPipe) id: string) {
    return this.accountsService.getAccountById(id);
  }

  @Get('iban/:iban')
  async getAccountByIban(@Param('iban') iban: string) {
    return this.accountsService.getAccountByIban(iban);
  }

  @Patch(':id/balance')
  async updateBalance(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateBalanceDto,
  ) {
    return this.accountsService.updateBalanceWithPessimisticLock(id, dto);
  }
}
