import 'dotenv/config';
import { defineConfig } from 'prisma/config';

// `prisma generate` (Docker build, npm install) only needs a URL to load this file.
// Render sets the real DATABASE_URL at runtime, when migrate and the API start.
const databaseUrl = process.env.DATABASE_URL || 'postgresql://cyanbay:cyanbay@127.0.0.1:5432/cyanbay';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations', seed: 'ts-node prisma/seed.ts' },
  datasource: {
    url: databaseUrl,
    // Used by `prisma migrate diff --from-migrations` (Prisma 7 reads it here, not from a CLI flag).
    shadowDatabaseUrl: process.env.SHADOW_DATABASE_URL,
  },
});
