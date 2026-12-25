import type { Hono } from 'hono';
import type { AppDeps } from '../app.ts';
import { bad, readJson } from '../app.ts';
import { createSkill, deleteSkill, getSkill, getSkillBySlug, listSkills, slugify, updateSkill } from '../skills.ts';

export function skillRoutes(app: Hono, { db }: AppDeps): void {
  app.get('/api/skills', (c) => c.json(listSkills(db)));

  app.post('/api/skills', async (c) => {
    const body = await readJson(c);
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
    if (!name || !slugify(name)) return bad(c, 'A skill needs a name.');
    if (!prompt) return bad(c, 'A skill needs instructions.');
    if (getSkillBySlug(db, slugify(name))) return bad(c, 'A skill with that name already exists.');
    return c.json(createSkill(db, { name, prompt, description: typeof body.description === 'string' ? body.description.trim() : '', scope: body.scope === 'all' ? 'all' : 'meeting' }));
  });

  app.patch('/api/skills/:id', async (c) => {
    const skill = getSkill(db, c.req.param('id'));
    if (!skill) return c.json({ error: 'Skill not found' }, 404);
    if (skill.builtin) return bad(c, 'Built-in skills cannot be changed.');
    const body = await readJson(c);
    if (typeof body.prompt === 'string' && !body.prompt.trim()) return bad(c, 'A skill needs instructions.');
    if (typeof body.name === 'string' && !body.name.trim()) return bad(c, 'A skill needs a name.');
    updateSkill(db, skill.id, { name: body.name, description: body.description, prompt: body.prompt, scope: body.scope === 'all' || body.scope === 'meeting' ? body.scope : undefined });
    return c.json(getSkill(db, skill.id));
  });

  app.delete('/api/skills/:id', (c) => {
    const skill = getSkill(db, c.req.param('id'));
    if (!skill) return c.json({ error: 'Skill not found' }, 404);
    if (skill.builtin) return bad(c, 'Built-in skills cannot be deleted.');
    deleteSkill(db, skill.id);
    return c.json({ ok: true });
  });
}
