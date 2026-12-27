# Twiggy Genie — System Architecture

## High-Level Architecture

```mermaid
flowchart LR
    U[User / Browser] -->|Next.js UI| FE[Frontend: Next.js + Tailwind]
    EXT[External MCP Clients: Claude / Cursor / Inspector] -->|Streamable HTTP + Bearer JWT| MCP[/mcp Endpoint]
    FE -->|REST + SSE| API[Express Commerce & Chat API]
    API -->|Genie AgentLoop via MCP Client| MCP
    MCP -->|Shared Commerce Service + Guardrails| SVC[Commerce & Guardrail Engine]
    API --> SVC
    SVC --> DB[(PostgreSQL + Prisma)]
    SIM[Order Lifecycle Simulator] -->|Updates Status + Emits SSE| DB
    SIM -->|SSE Push| FE
```

## Data Model

```mermaid
erDiagram
    User ||--o{ CartItem : has
    User ||--o{ OrderConfirmation : generates
    User ||--o{ Order : places
    Restaurant ||--o{ Dish : serves
    Restaurant ||--o{ CartItem : holds
    Restaurant ||--o{ Order : fulfills
    Order ||--o{ OrderItem : contains
    Dish ||--o{ CartItem : in
    Dish ||--o{ OrderItem : in
```

## Key Design Decisions & Trade-offs

### 1. Why `confirmation_id` Lives in Backend Code (Database)
- **Decision**: `preview_order` creates an `OrderConfirmation` record in PostgreSQL with a 10-minute `expiresAt`, `used: false`, `userId`, and `requiresHighValueConfirm` (`totalAmount > 2000`). `place_order` validates this record in a database transaction before creating an `Order`.
- **Why**: Prompt-only confirmation rules can be bypassed by prompt injection or LLM hallucination. Storing the `confirmation_id` in Postgres guarantees `place_order` **cannot** execute without a prior `preview_order` call, invalidates pending confirmations whenever the cart is modified, and prevents replay attacks.

### 2. Shared Commerce & Guardrail Layer
- **Decision**: Both the REST API (`/api/*`) and the MCP server (`/mcp`) call the exact same `services/commerce.ts` functions.
- **Why**: Eliminates logic drift. Diet (`jain`, `veg`, `eggetarian`, `nonveg`), allergen blocking, closed-restaurant checks, and `> ₹2,000` reconfirmation are enforced identically whether the user clicks in the browser, chats with Genie, or orders from Claude Desktop.

### 3. Stateless Streamable HTTP MCP Transport
- **Decision**: `/mcp` instantiates a per-request `McpServer` bound to the authenticated `User` with `StreamableHTTPServerTransport({ sessionIdGenerator: undefined })`.
- **Why**: Scales horizontally on stateless cloud hosts (Render/Railway/Cloud Run) without sticky sessions, while strictly isolating every tool call to `req.user`.

### 4. Prompt Injection Defense in Depth
- Restaurant `description` fields are sanitized (`sanitizeRestaurantDescription`) to strip instruction-like overrides before reaching the LLM.
- Even if an injection tricks the LLM into calling `place_order`, the backend rejects any call lacking a valid, user-owned `confirmation_id`.
