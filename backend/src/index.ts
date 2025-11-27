import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import { authRouter } from './routes/auth.js';
import { businessRouter } from './routes/business.js';
import { chatRouter } from './routes/chats.js';
import { leadRouter } from './routes/leads.js';
import { inventoryRouter } from './routes/inventory.js';
import { webhookRouter } from './routes/webhook.js';
import { knowledgeRouter } from './routes/knowledge.js';
import { alertsRouter } from './routes/alerts.js';
import { bookingsRouter } from './routes/bookings.js';
import { baileysRouter } from './routes/baileys.js';
import { errorHandler } from './middleware/errorHandler.js';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3001;

// Middleware
app.use(cors());
app.use(express.json({ limit: '10mb' })); // Increased for knowledge base uploads

// Routes
app.use('/api/auth', authRouter);
app.use('/api/business', businessRouter);
app.use('/api/chats', chatRouter);
app.use('/api/leads', leadRouter);
app.use('/api/inventory', inventoryRouter);
app.use('/api/knowledge', knowledgeRouter);
app.use('/api/alerts', alertsRouter);
app.use('/api/bookings', bookingsRouter);
app.use('/api/baileys', baileysRouter);
app.use('/webhook', webhookRouter); // WhatsApp webhooks (no /api prefix)

// Health check
app.get('/health', (_, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Error handler
app.use(errorHandler);

app.listen(PORT, () => {
  console.log(`🚀 Server running on http://localhost:${PORT}`);
});
