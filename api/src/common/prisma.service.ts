import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  constructor() {
    super({
      adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
      // Render + Neon round trips often exceed Prisma's 5s interactive default.
      transactionOptions: { timeout: 20_000, maxWait: 10_000 },
    });
  }
  async onModuleDestroy() {
    await this.$disconnect();
  }
}

/** A Prisma client or an interactive transaction client. */
export type Db = Omit<PrismaClient, '$connect' | '$disconnect' | '$on' | '$transaction' | '$extends'>;
