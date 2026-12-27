import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { authRouter } from './routes/auth.js';
import { commerceRouter } from './routes/commerce.js';
import { chatRouter } from './routes/chat.js';
import { handleMcpRequest } from './mcp/server.js';
import { orderSimulator } from './services/orderSimulator.js';

const app = express();
const PORT = Number(process.env.PORT || 4000);

const allowedOrigins = (process.env.CORS_ORIGIN || 'http://localhost:3000,http://127.0.0.1:3000')
  .split(',')
  .map((s) => s.trim().replace(/\/+$/, ''))
  .filter((s) => s && s !== '*');

app.use(
  cors({
    origin: (origin, cb) => {
      if (!origin || allowedOrigins.includes(origin)) {
        cb(null, true);
      } else {
        cb(new Error(`Origin ${origin} not allowed by CORS`));
      }
    },
    credentials: true,
  })
);

app.use(express.json({ limit: '1mb' }));

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: 'twiggy-genie-backend', timestamp: new Date().toISOString() });
});

app.use('/api', authRouter);
app.use('/api', commerceRouter);
app.use('/api', chatRouter);

// Authenticated Streamable HTTP MCP endpoint
app.all('/mcp', handleMcpRequest);

export { app };

if (process.env.NODE_ENV !== 'test') {
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Twiggy Genie backend listening on http://0.0.0.0:${PORT}`);
    console.log(`MCP Streamable HTTP endpoint: http://0.0.0.0:${PORT}/mcp`);
    orderSimulator.start();
  });
}
