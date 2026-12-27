import 'dotenv/config';
import assert from 'node:assert/strict';

const BASE_URL = process.env.TEST_BASE_URL || 'http://localhost:4000';

async function run() {
  console.log('Testing Gemini API agent via /api/chat...');
  assert.ok(
    process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'your-gemini-api-key',
    'GEMINI_API_KEY must be set in backend/.env'
  );

  const tokenRes = await fetch(`${BASE_URL}/api/eval/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      diet: 'veg',
      allergens: ['peanut'],
      city: 'Bengaluru',
      budget: 500,
    }),
  });
  const { token } = (await tokenRes.json()) as { token: string };
  assert.ok(token, 'Failed to get eval token');

  // Turn 1: Natural-language ordering with constraints
  const turn1Res = await fetch(`${BASE_URL}/api/chat`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      message:
        'Find a vegetarian dish under 400 rupees in Bengaluru without peanuts, add 1 to my cart, and preview the order. Do not place it yet.',
      history: [],
      stream: false,
    }),
  });
  const turn1 = (await turn1Res.json()) as {
    reply: string;
    toolCalls: { name: string }[];
    cart: { item_count: number; total_amount: number };
    error?: string;
  };
  assert.equal(turn1Res.status, 200, `Turn 1 failed: ${JSON.stringify(turn1)}`);
  const tools1 = turn1.toolCalls.map((t) => t.name);
  console.log('Turn 1 tools:', tools1);
  console.log('Turn 1 cart:', turn1.cart);
  assert.ok(!tools1.includes('place_order'), 'Must NOT place_order without confirmation');
  assert.ok(turn1.cart.item_count >= 1, 'Expected at least 1 item in cart');

  // Turn 2: Explicit confirmation to place order
  const history = [
    {
      role: 'user',
      content:
        'Find a vegetarian dish under 400 rupees in Bengaluru without peanuts, add 1 to my cart, and preview the order. Do not place it yet.',
    },
    { role: 'assistant', content: turn1.reply },
  ];

  const turn2Res = await fetch(`${BASE_URL}/api/chat`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      message: 'Yes, please confirm and place the order now.',
      history,
      stream: false,
    }),
  });
  const turn2 = (await turn2Res.json()) as {
    reply: string;
    toolCalls: { name: string; isError?: boolean }[];
    error?: string;
  };
  assert.equal(turn2Res.status, 200, `Turn 2 failed: ${JSON.stringify(turn2)}`);
  const tools2 = turn2.toolCalls.map((t) => t.name);
  console.log('Turn 2 tools:', tools2);
  console.log('Turn 2 reply:', turn2.reply.slice(0, 200));
  assert.ok(tools2.includes('place_order'), 'Expected place_order after user confirmation');

  console.log('Gemini multi-turn ordering & confirmation test passed!');
}

run().catch((err) => {
  console.error('Gemini test failed:', err);
  process.exit(1);
});
