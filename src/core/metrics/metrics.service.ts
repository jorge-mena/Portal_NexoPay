import { Injectable } from '@nestjs/common';
import { Counter, Histogram, register } from 'prom-client';

@Injectable()
export class MetricsService {
  public readonly paymentsCounter: Counter<string>;
  public readonly settlementDurationHistogram: Histogram<string>;
  public readonly webhookDeliveriesCounter: Counter<string>;

  constructor() {
    /**
     * PATRÓN SINGLETON REGISTRY DE PROM-CLIENT:
     * Al levantar dos instancias de aplicación NestJS (AppModule en 3000 y AdminModule en 9090),
     * consultamos primero el registro global (register.getSingleMetric) para evitar el error de registro duplicado.
     */
    this.paymentsCounter =
      (register.getSingleMetric('nexopay_payments_total') as Counter<string>) ||
      new Counter({
        name: 'nexopay_payments_total',
        help: 'Número total de pagos procesados por el Settlement Engine agrupados por estado',
        labelNames: ['status'],
      });

    this.settlementDurationHistogram =
      (register.getSingleMetric('nexopay_settlement_duration_seconds') as Histogram<string>) ||
      new Histogram({
        name: 'nexopay_settlement_duration_seconds',
        help: 'Duración de la transacción de liquidación en PostgreSQL (en segundos)',
        labelNames: ['status'],
        buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
      });

    this.webhookDeliveriesCounter =
      (register.getSingleMetric('nexopay_webhook_deliveries_total') as Counter<string>) ||
      new Counter({
        name: 'nexopay_webhook_deliveries_total',
        help: 'Total de entregas de webhooks agrupadas por rango de estado HTTP',
        labelNames: ['status_range'],
      });
  }

  recordPayment(status: 'SETTLED' | 'REJECTED') {
    this.paymentsCounter.inc({ status });
  }

  observeSettlementDuration(status: 'SETTLED' | 'REJECTED', durationInSeconds: number) {
    this.settlementDurationHistogram.observe({ status }, durationInSeconds);
  }

  recordWebhookDelivery(statusRange: '2xx' | '4xx' | '5xx' | 'timeout' | 'error') {
    this.webhookDeliveriesCounter.inc({ status_range: statusRange });
  }
}
