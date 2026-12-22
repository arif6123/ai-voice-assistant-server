import { defineConfig } from 'prisma/config';

// Load .env locally in dev; in Docker production, env_file already injects process.env
try {
  await import('dotenv/config');
} catch {
  // Ignore when dotenv (devDependency) is omitted in production containers
}

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    url: process.env.DATABASE_URL ?? '',
  },
});