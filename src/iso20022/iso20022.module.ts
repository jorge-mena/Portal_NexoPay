import { Module } from '@nestjs/common';
import { Iso20022Service } from './iso20022.service';

@Module({
  providers: [Iso20022Service],
  exports: [Iso20022Service],
})
export class Iso20022Module {}
