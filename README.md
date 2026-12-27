# Twiggy Genie — Order Food from Any AI Assistant over MCP

Twiggy Genie is a full-stack AI food ordering platform built for **India AI Open Round 2**. It exposes a Commerce REST API, an authenticated **Streamable HTTP MCP server** (`/mcp`), and **Genie**, a Next.js web assistant powered by Gemini that uses the exact same MCP tools.

## Features Status

| Feature | Status | Details |
| :--- | :--- | :--- |
| Auth & Profile (`M1`) | Implemented | Email/password signup & login, JWT auth, city/address/lat/lng, `veg`/`jain`/`eggetarian`/`nonveg` diet, allergens, default budget |
| Commerce API (`M2`) | Implemented | 120 restaurants, 3,000 dishes seeded; filters, Haversine + prep ETA, closed-restaurant guard, `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED` simulator |
| Streamable HTTP MCP (`M3`) | Implemented | `/mcp` with per-user Bearer auth and 8 typed tools (`search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`) |
| Genie Web Agent (`M4`) | Implemented | Streaming chat, visible tool-call trace, live cart panel, multi-turn edits, clarifying questions, explicit confirmation |
| Code Guardrails (`M5`) | Implemented | Backend-enforced diet & allergen blocking, `> ₹2,000` high-value reconfirmation, prompt-injection sanitization |
| Evals (`M6`) | Implemented | Reproducible script (`backend/evals/run_evals.ts`) running 25+ sample intents via `/api/eval/token` + `/api/chat` |
| Live Order SSE (`G1`, `G3`) | Implemented | Streaming tool-call trace in chat + real-time SSE order updates pushed to UI & chat |

---

## Tech Stack

- **Frontend**: Next.js 15 (App Router), TypeScript, Tailwind CSS, Lucide Icons
- **Backend**: Node.js, Express 5, TypeScript, Prisma ORM, PostgreSQL
- **MCP**: Official `@modelcontextprotocol/sdk` (`McpServer` + `StreamableHTTPServerTransport`)
- **AI Agent**: Google Gemini (`@google/genai`) connected to `/mcp` via `StreamableHTTPClientTransport`

---

## Local Setup

### 1. Prerequisites
- Node.js 20+
- PostgreSQL database (local or hosted on Neon / Supabase)
- Gemini API Key (`GEMINI_API_KEY`)

### 2. Backend Setup
```bash
cd backend
cp .env.example .env
# Edit .env with your DATABASE_URL, JWT_SECRET, and GEMINI_API_KEY

npm install
npx prisma generate
npx prisma db push
npm run seed
npm run dev
```
The backend starts at `http://localhost:4000` and the MCP server at `http://localhost:4000/mcp`.

### 3. Frontend Setup
```bash
cd frontend
cp .env.example .env.local
# Edit .env.local if backend is not on http://localhost:4000

npm install
npm run dev
```
Open `http://localhost:3000`.

### Test Logins
- **Demo Account**: `demo@twiggy.app` / `Demo@1234` (Bengaluru, `veg`, blocked allergen: `peanut`, budget: `₹500`)
- **Automated Eval Token**:
  ```bash
  curl -X POST http://localhost:4000/api/eval/token \
    -H "Content-Type: application/json" \
    -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
  ```
  Returns `{"token": "..."}` usable as `Authorization: Bearer <token>` for both REST API and `/mcp`.

---

## Connecting Any MCP Client (Claude Desktop, Cursor, MCP Inspector)

1. Obtain a Bearer token via `POST /api/eval/token` or `POST /api/auth/login` (or click **MCP Connect** in the web app header).
2. Configure your MCP client with Streamable HTTP:
```json
{
  "mcpServers": {
    "twiggy-genie": {
      "url": "http://localhost:4000/mcp",
      "headers": {
        "Authorization": "Bearer <YOUR_TOKEN>"
      }
    }
  }
}
```

### Exposed MCP Tools
1. `search_restaurants` — Search open restaurants by city, cuisine, query, max price, min rating, max ETA.
2. `get_menu` — Fetch restaurant menu with diet/allergen safety flags and spice/price filters.
3. `add_to_cart` — Add dish to cart; enforces open restaurant, diet, and allergen guardrails in code.
4. `view_cart` — View current cart, subtotal, ETA, and budget warnings.
5. `preview_order` — Generates a 10-minute `confirmation_id` and flags orders `> ₹2,000`.
6. `place_order` — Places order only with a valid, unexpired `confirmation_id` (and `high_value_confirmed: true` if `> ₹2,000`).
7. `track_order` — Tracks latest or specified order status and ETA.
8. `cancel_order` — Cancels order if not yet `OUT_FOR_DELIVERY` or `DELIVERED`.

---

## REST API Reference

- `POST /api/auth/signup` / `POST /api/auth/login`
- `GET /api/profile` / `PUT /api/profile`
- `POST /api/eval/token`
- `GET /api/restaurants`
- `GET /api/restaurants/:id/menu`
- `GET /api/cart` / `POST /api/cart/items` / `PATCH /api/cart/items/:dishId` / `DELETE /api/cart`
- `POST /api/orders/preview`
- `POST /api/orders`
- `GET /api/orders` / `GET /api/orders/:id` / `POST /api/orders/:id/cancel`
- `GET /api/orders/stream` (SSE live order status)
- `POST /api/chat` (SSE streaming Genie AI agent)

---

## Running Tests & Evals

```bash
cd backend

# Unit tests for guardrails (no DB required)
npx tsx --test tests/guardrails.test.ts

# API integration tests (requires running backend + seeded DB)
npm run test:api

# Real MCP Client end-to-end tests (requires running backend + seeded DB)
npm run test:mcp

# Evaluation suite on 25+ intents (requires running backend + seeded DB + GEMINI_API_KEY)
npm run eval
```

### Eval Results (25 Intents, `gemini-3.5-flash-lite`)
- **Task Success Rate**: `24/25 (96.0%)`
- **Constraint Violations**: `1` (Intent #20 transient HTTP 500)
- **Avg Tool Calls / Intent**: `3.68`
- **Avg Latency**: `16,378 ms`
- **Token Usage & Est. Cost**: `304,823` input / `3,758` output (`~$0.0480`)

---

## Deployment

- **Database**: Neon or Supabase PostgreSQL (`DATABASE_URL`).
- **Backend**: Deploy `backend/` to Render, Railway, or Fly.io (`npm run build && npm start`).
- **Frontend**: Deploy `frontend/` to Vercel with `NEXT_PUBLIC_API_URL` pointing to your deployed backend URL.

---

## AI Usage Log
- Built with Antigravity AI coding assistant for scaffolding, Prisma schema design, Express + MCP SDK integration, Next.js UI, and test/eval harnesses.
