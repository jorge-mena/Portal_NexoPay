import { Controller, Post, HttpCode, HttpStatus } from '@nestjs/common';
import { HarnessService } from './harness.service';

@Controller('harness')
export class HarnessController {
  constructor(private readonly harnessService: HarnessService) {}

  @Post('run-all')
  @HttpCode(HttpStatus.OK)
  async runAllScenarios() {
    return this.harnessService.runAllScenarios();
  }

  @Post('scenario-1')
  @HttpCode(HttpStatus.OK)
  async runScenario1() {
    return this.harnessService.runScenario1_IdempotencyBomb();
  }

  @Post('scenario-2')
  @HttpCode(HttpStatus.OK)
  async runScenario2() {
    return this.harnessService.runScenario2_DeadlockCrossfire();
  }

  @Post('scenario-3')
  @HttpCode(HttpStatus.OK)
  async runScenario3() {
    return this.harnessService.runScenario3_MassiveOverdraft();
  }
}
