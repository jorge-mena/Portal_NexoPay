import {
  Controller,
  Post,
  Get,
  Body,
  Headers,
  Param,
  HttpCode,
  HttpStatus,
  BadRequestException,
  ParseUUIDPipe,
} from '@nestjs/common';
import { TransactionsService } from './transactions.service';
import { CreateTransferDto } from './dto/create-transfer.dto';

@Controller('transfers')
export class TransactionsController {
  constructor(private readonly transactionsService: TransactionsService) {}

  @Post()
  @HttpCode(HttpStatus.ACCEPTED)
  async initiateTransfer(
    @Body() dto: CreateTransferDto,
    @Headers('x-idempotency-key') idempotencyKey: string,
  ) {
    if (!idempotencyKey) {
      throw new BadRequestException('Header x-idempotency-key is required');
    }

    return this.transactionsService.initiateTransfer(dto, idempotencyKey);
  }

  @Get(':id')
  async getTransaction(@Param('id', ParseUUIDPipe) id: string) {
    return this.transactionsService.getTransactionById(id);
  }
}
