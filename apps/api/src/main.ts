import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './api/app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.setGlobalPrefix('api');
  app.enableCors({ origin: true, credentials: true });
  const port = Number(process.env.PORT ?? 4320);
  await app.listen(port, '0.0.0.0');
  console.log(`[Lemon Space API] listening on http://localhost:${port}/api/space/health`);
}

bootstrap();
