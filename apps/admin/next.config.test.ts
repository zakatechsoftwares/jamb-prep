import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';

it('forwards every API prefix used by the admin client to the matching backend path', async () => {
  const client = readFileSync(join(import.meta.dirname, 'src/lib/api-client.ts'), 'utf8');
  const prefixes = new Set(
    Array.from(client.matchAll(/['"`]\/api\/([\w-]+)/g), (match) => match[1]),
  );
  expect(prefixes.size).toBeGreaterThan(0);

  const { default: config } = await vi.importActual<{
    default: { rewrites(): Promise<unknown[]> };
  }>('./next.config.mjs');
  const rewrites = await config.rewrites();
  const apiBaseUrl = process.env.API_BASE_URL ?? 'http://localhost:3000';
  for (const prefix of prefixes) {
    expect(rewrites).toContainEqual({
      source: `/api/${prefix}/:path*`,
      destination: `${apiBaseUrl}/${prefix}/:path*`,
    });
  }
});
