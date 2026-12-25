import type { Hono } from 'hono';
import type { AppDeps } from '../app.ts';
import { coaching } from '../coaching.ts';

export function coachingRoutes(app: Hono, { db }: AppDeps): void {
  app.get('/api/coaching', (c) => c.json(coaching(db, { from: c.req.query('from'), to: c.req.query('to') })));
}
