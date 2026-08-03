import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { AdminModule } from './admin.module';
import { ValidationPipe } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';

async function bootstrap() {
  // ---------------------------------------------------------------------------------------------
  // 1. API PÚBLICA DE NEGOCIO (Puerto 3000)
  // ---------------------------------------------------------------------------------------------
  const publicApp = await NestFactory.create<NestExpressApplication>(AppModule);

  publicApp.use(cookieParser());
  publicApp.enableCors({
    origin: ['http://localhost:5173', 'http://127.0.0.1:5173'],
    credentials: true,
  });
  publicApp.set('trust proxy', 1);
  publicApp.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  publicApp.enableShutdownHooks();

  const publicPort = process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;
  await publicApp.listen(publicPort);
  console.log(`🚀 API Pública de NexoPay activa en el puerto ${publicPort}`);

  // ---------------------------------------------------------------------------------------------
  // 2. SERVIDOR ADMINISTRATIVO INTERNO (Puerto 9090 - Exclusivo para K8s Probes y Prometheus)
  // ---------------------------------------------------------------------------------------------
  // Aislamiento total de red: Las rutas /metrics y /health se ejecutan en una instancia aislada.
  // Cualquier intento de acceder a /metrics o /health en el puerto 3000 retornará HTTP 404.
  const adminApp = await NestFactory.create<NestExpressApplication>(AdminModule);
  adminApp.use(cookieParser());
  adminApp.enableShutdownHooks();

  const adminPort = process.env.ADMIN_PORT ? parseInt(process.env.ADMIN_PORT, 10) : 9090;
  await adminApp.listen(adminPort);

  console.log(`🔒 Servidor Interno de Administración activo en el puerto ${adminPort}`);
  console.log(`   📊 Prometheus Metrics: http://localhost:${adminPort}/metrics`);
  console.log(`   🩺 Kubernetes Readiness Probe: http://localhost:${adminPort}/health/readiness`);
  console.log(`   🩺 Kubernetes Liveness Probe: http://localhost:${adminPort}/health/liveness`);
}
bootstrap();
