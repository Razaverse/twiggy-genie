import assert from 'node:assert/strict';

const BASE_URL = process.env.TEST_BASE_URL || 'http://localhost:4000';

async function run() {
  console.log('Testing Smart Dish Search & Guardrails...');

  // 1. Veg + peanut allergy user in Bengaluru
  const t1 = await fetch(`${BASE_URL}/api/eval/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      diet: 'veg',
      allergens: ['peanut'],
      city: 'Bengaluru',
      budget: 500,
    }),
  });
  const { token: vegToken } = (await t1.json()) as { token: string };

  // < 2 chars returns empty
  const shortRes = await fetch(`${BASE_URL}/api/dishes/search?q=d`, {
    headers: { Authorization: `Bearer ${vegToken}` },
  });
  const shortData = (await shortRes.json()) as { suggestions: string[]; dishes: unknown[] };
  assert.equal(shortData.suggestions.length, 0);
  assert.equal(shortData.dishes.length, 0);

  // Partial search "dos" (dosa)
  const dosaRes = await fetch(`${BASE_URL}/api/dishes/search?q=dos`, {
    headers: { Authorization: `Bearer ${vegToken}` },
  });
  assert.equal(dosaRes.status, 200);
  const dosaData = (await dosaRes.json()) as {
    suggestions: string[];
    dishes: { name: string; veg_type: string; allergens: string[] }[];
  };
  assert.ok(dosaData.suggestions.length > 0, 'Expected autocomplete suggestions for "dos"');
  assert.ok(dosaData.dishes.length > 0, 'Expected dish cards for "dos"');
  for (const d of dosaData.dishes) {
    assert.equal(d.veg_type, 'veg', `Blocked dish leaked: ${d.name} (${d.veg_type})`);
    assert.ok(!d.allergens.includes('peanut'), `Peanut allergen leaked: ${d.name}`);
  }

  // 2. Jain user in Mumbai
  const t2 = await fetch(`${BASE_URL}/api/eval/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      diet: 'jain',
      allergens: [],
      city: 'Mumbai',
      budget: 500,
    }),
  });
  const { token: jainToken } = (await t2.json()) as { token: string };

  const jainRes = await fetch(`${BASE_URL}/api/dishes/search?q=paneer`, {
    headers: { Authorization: `Bearer ${jainToken}` },
  });
  assert.equal(jainRes.status, 200);
  const jainData = (await jainRes.json()) as {
    dishes: { name: string; jain_friendly: boolean; veg_type: string }[];
  };
  for (const d of jainData.dishes) {
    assert.equal(d.veg_type, 'veg');
    assert.equal(d.jain_friendly, true, `Non-Jain dish leaked to Jain user: ${d.name}`);
  }

  console.log(
    `Smart Dish Search passed! (${dosaData.dishes.length} veg/peanut-safe matches for "dos", ${jainData.dishes.length} jain-safe matches for "paneer")`
  );
}

run().catch((err) => {
  console.error('Smart Dish Search test failed:', err);
  process.exit(1);
});
