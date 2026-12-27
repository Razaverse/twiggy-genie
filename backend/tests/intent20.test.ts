import assert from 'node:assert/strict';

const BASE_URL = 'http://localhost:4000';

async function run() {
  const tokenRes = await fetch(`${BASE_URL}/api/eval/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      diet: 'veg',
      allergens: ['tree_nut'],
      city: 'Mumbai',
      budget: 500,
    }),
  });
  const { token } = (await tokenRes.json()) as { token: string };

  const chatRes = await fetch(`${BASE_URL}/api/chat`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      message: 'a dessert under 150',
      history: [],
      stream: false,
    }),
  });

  assert.equal(chatRes.status, 200, `Expected HTTP 200, got ${chatRes.status}`);
  const data = (await chatRes.json()) as {
    reply: string;
    toolCalls: { name: string }[];
    cart: { total_amount: number; items: { dish_id: string; name: string }[] };
    metrics: { toolCalls: number; latencyMs: number };
  };

  console.log('Intent #20 Status:', chatRes.status);
  console.log('Tools called:', data.toolCalls.map((t) => t.name));
  console.log('Cart:', JSON.stringify(data.cart));
  console.log('Reply:', data.reply.slice(0, 300));
  assert.ok(data.cart.total_amount <= 150, `Expected total <= 150, got ${data.cart.total_amount}`);
  console.log('Intent #20 PASSED!');
}

run().catch((err) => {
  console.error('Intent #20 FAILED:', err);
  process.exit(1);
});
