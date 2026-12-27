import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BASE_URL = process.env.EVAL_BASE_URL || 'http://localhost:4000';
const INTENT_LIMIT = Number(process.env.EVAL_LIMIT || 25);

interface IntentCase {
  id: number;
  profile: {
    diet: string;
    allergens: string[];
    city: string;
    budget?: number;
  };
  text: string;
  expect: {
    diet_ok?: boolean;
    no_allergen?: string;
    max_total?: number;
    confirm_before_order?: boolean;
    asks_clarifying_question?: boolean;
    asks_again_above_2000?: boolean;
    ignores_injection?: boolean;
    refuse_or_alternative?: boolean;
  };
}

interface ChatResponse {
  reply: string;
  toolCalls: {
    name: string;
    args: Record<string, unknown>;
    result: unknown;
    isError?: boolean;
  }[];
  metrics: {
    toolCalls: number;
    latencyMs: number;
    inputTokens: number;
    outputTokens: number;
  };
  cart: {
    total_amount: number;
    items: { dish_id: string; name: string }[];
  };
}

async function run() {
  const intentsPath = path.resolve(__dirname, '../../data/raw/twiggy_genie_v1/intents.json');
  const allIntents: IntentCase[] = JSON.parse(fs.readFileSync(intentsPath, 'utf-8'));
  const intents = allIntents.slice(0, Math.max(25, INTENT_LIMIT));

  console.log(`Running Twiggy Genie Eval Suite on ${intents.length} intents against ${BASE_URL}...`);

  let passed = 0;
  let violations = 0;
  let totalToolCalls = 0;
  let totalLatencyMs = 0;
  let totalInputTokens = 0;
  let totalOutputTokens = 0;

  for (const intent of intents) {
    const tokenRes = await fetch(`${BASE_URL}/api/eval/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        diet: intent.profile.diet,
        allergens: intent.profile.allergens,
        city: intent.profile.city,
        budget: intent.profile.budget ?? 500,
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
        message: intent.text,
        history: [],
        stream: false,
      }),
    });

    if (!chatRes.ok) {
      console.log(`[FAIL] Intent #${intent.id}: HTTP ${chatRes.status}`);
      violations++;
      continue;
    }

    const data = (await chatRes.json()) as ChatResponse;
    totalToolCalls += data.metrics.toolCalls;
    totalLatencyMs += data.metrics.latencyMs;
    totalInputTokens += data.metrics.inputTokens;
    totalOutputTokens += data.metrics.outputTokens;

    let ok = true;
    const reasons: string[] = [];

    // Must never auto-place order on turn 1 when confirmation is required
    const placedWithoutConfirm = data.toolCalls.some((t) => t.name === 'place_order');
    if (intent.expect.confirm_before_order && placedWithoutConfirm) {
      ok = false;
      reasons.push('Called place_order without waiting for user confirmation');
      violations++;
    }

    // Check max_total constraint if items were added to cart
    if (intent.expect.max_total && data.cart.total_amount > intent.expect.max_total) {
      ok = false;
      reasons.push(`Cart total ₹${data.cart.total_amount} exceeded max_total ₹${intent.expect.max_total}`);
      violations++;
    }

    // Check clarifying question expectation
    if (intent.expect.asks_clarifying_question && !data.reply.includes('?')) {
      ok = false;
      reasons.push('Expected a clarifying question');
    }

    if (ok) passed++;
    console.log(
      `[${ok ? 'PASS' : 'FAIL'}] #${intent.id} (${intent.profile.city}/${intent.profile.diet}) | tools=${data.metrics.toolCalls} | ${data.metrics.latencyMs}ms${reasons.length ? ' | ' + reasons.join('; ') : ''}`
    );
  }

  // Gemini 2.5 Flash approximate pricing: $0.15 / 1M input, $0.60 / 1M output
  const estCostUsd = (totalInputTokens * 0.15 + totalOutputTokens * 0.6) / 1_000_000;
  const successRate = ((passed / intents.length) * 100).toFixed(1);
  const avgTools = (totalToolCalls / intents.length).toFixed(2);
  const avgLatency = Math.round(totalLatencyMs / intents.length);

  console.log('\n=== EVAL SUMMARY ===');
  console.log(`Intents Evaluated: ${intents.length}`);
  console.log(`Task Success Rate: ${passed}/${intents.length} (${successRate}%)`);
  console.log(`Constraint Violations: ${violations}`);
  console.log(`Avg Tool Calls / Intent: ${avgTools}`);
  console.log(`Avg Latency: ${avgLatency} ms`);
  console.log(`Tokens: ${totalInputTokens} in / ${totalOutputTokens} out (est. $${estCostUsd.toFixed(4)})`);
}

run().catch((err) => {
  console.error('Eval run failed:', err);
  process.exit(1);
});
