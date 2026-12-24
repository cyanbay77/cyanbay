import 'dotenv/config';
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { UPLOADS, uploadDir } from './photos/photos.service';

export function configure(app: INestApplication) {
  app.enableCors();
  // Store and banner photos: public, and never changed under the same name, so apps may keep them.
  (app as NestExpressApplication).useStaticAssets(uploadDir(), { prefix: UPLOADS, index: false, maxAge: '365d', immutable: true, setHeaders: (res: any) => res.setHeader('X-Content-Type-Options', 'nosniff') });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  return app;
}

async function bootstrap() {
  if (process.env.NODE_ENV === 'production' && (!process.env.JWT_SECRET || process.env.JWT_SECRET === 'change-me')) throw new Error('Set JWT_SECRET');
  const app = configure(await NestFactory.create(AppModule));
  const doc = SwaggerModule.createDocument(app, new DocumentBuilder().setTitle('Cyan Bay API').setVersion('0.1.0').addBearerAuth().build());
  SwaggerModule.setup('docs', app, doc);
  await app.listen(Number(process.env.PORT || 3000));
}

if (require.main === module) bootstrap();
