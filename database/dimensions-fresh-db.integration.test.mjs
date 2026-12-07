import test from 'node:test';
import assert from 'node:assert/strict';
import { createHousingTestPool } from './housing-test-pool.mjs';
import { runMigrations } from './migrate.mjs';
import { createPostgresStore } from './store.mjs';
import { DEFAULT_DIMENSIONS, normalizeDimensions } from '../game/dimensions.mjs';

const connectionString = process.env.TEST_DATABASE_URL;

// Regression: migration 012 creates dimension_catalog empty. loadDimensions used to fall through to a
// query on dimension_catalog_state/dimensions (tables no migration creates), so the room server could
// not start on a freshly migrated database.
test('a freshly migrated database loads default dimensions at revision 0 and can save them', { skip: !connectionString }, async t => {
  const database = await createHousingTestPool(connectionString);
  t.after(() => database.close());
  await runMigrations(database.pool);
  const store = createPostgresStore(database.pool);

  const initial = await store.loadDimensions();
  assert.equal(initial.revision, 0);
  assert.deepEqual(initial.dimensions, normalizeDimensions(DEFAULT_DIMENSIONS));

  const saved = await store.saveDimensions(initial.dimensions, initial.revision);
  assert.equal(saved.revision, 1);
  assert.equal((await store.loadDimensions()).revision, 1);
});
