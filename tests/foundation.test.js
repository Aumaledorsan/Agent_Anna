import assert from 'node:assert/strict';
import test from 'node:test';
import { anna, instructions } from '../src/anna.js';
import health from '../api/health.js';

test('Anna respecte le périmètre retenu', () => {
  assert.equal(anna.name, 'Anna');
  assert.equal(anna.outboundCalls, false);
  assert.equal(anna.dashboard, false);
  assert.equal(anna.calendar.count, 1);
  assert.deepEqual(anna.calendar.actions, ['list', 'availability', 'create', 'move', 'delete']);
  assert.equal(anna.calendar.conflictPolicy, 'warn-and-ask');
  assert.equal(anna.calendar.durationPolicy, 'ask-if-missing');
  assert.equal(anna.calendar.deletionPolicy, 'confirm-before-delete');
  assert.equal(anna.summaries.blocking, false);
  assert.match(instructions, /attends sa décision/);
});

test('Le point de contrôle répond correctement sans révéler de secrets', async () => {
  const response = await health.fetch(new Request('https://example.test/api/health'));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { service: 'anna', status: 'ok', phase: 1 });
  assert.equal(response.headers.get('cache-control'), 'no-store');
});

test('Le point de contrôle refuse les autres méthodes', () => {
  const response = health.fetch(new Request('https://example.test/api/health', { method: 'POST' }));
  assert.equal(response.status, 405);
});
