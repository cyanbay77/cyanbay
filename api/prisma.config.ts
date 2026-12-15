import 'dotenv/config';
import { defineConfig, env } from 'prisma/config';
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations', seed: 'ts-node prisma/seed.ts' },
  datasource: {
    url: env('DATABASE_URL'),
    // Used by `prisma migrate diff --from-migrations` (Prisma 7 reads it here, not from a CLI flag).
    shadowDatabaseUrl: process.env.SHADOW_DATABASE_URL,
  },
});
