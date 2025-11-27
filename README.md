# LankaSales AI - WhatsApp Sales Agent SaaS

A complete multi-tenant SaaS platform that provides AI-powered WhatsApp sales agents for businesses. Supports English and Sinhala (bilingual).

## Features

- 🤖 AI Sales Agent powered by Google Gemini
- 💬 WhatsApp Business API integration
- 🌐 Bilingual support (English & Sinhala)
- 📊 Lead management (CRM)
- 📦 Product inventory management
- 📈 Analytics dashboard
- 👥 Multi-tenant architecture
- 🔐 JWT authentication

## Tech Stack

**Frontend:**
- React 19 + TypeScript
- Vite
- Tailwind CSS
- Lucide Icons

**Backend:**
- Node.js + Express + TypeScript
- Prisma ORM
- PostgreSQL (Supabase)
- Google Gemini AI
- WhatsApp Cloud API

## Quick Start

### Prerequisites

- Node.js 18+
- Supabase account (free tier works)
- Google AI Studio API key
- Meta Business Account (for WhatsApp)

### 1. Clone and Install

```bash
# Install frontend dependencies
npm install

# Install backend dependencies
cd backend
npm install
```

### 2. Set Up Supabase

1. Create a project at [supabase.com](https://supabase.com)
2. Go to Settings → Database → Connection string
3. Copy the URI (use "Transaction" mode)

### 3. Configure Environment

```bash
# Backend
cd backend
cp .env.example .env
# Edit .env with your credentials

# Frontend
cd ..
# Edit .env.local with VITE_API_URL
```

### 4. Initialize Database

```bash
cd backend
npm run db:push
```

### 5. Run Development Servers

```bash
# Terminal 1 - Backend
cd backend
npm run dev

# Terminal 2 - Frontend
npm run dev
```

Visit `http://localhost:5173`

## WhatsApp Setup

1. Create a Meta Developer App at [developers.facebook.com](https://developers.facebook.com)
2. Add WhatsApp product to your app
3. Configure webhook:
   - URL: `https://your-api-domain.com/webhook/whatsapp`
   - Verify Token: `lanka_sales_verify_2024`
   - Subscribe to: `messages`
4. Add your Phone Number ID and Access Token in the dashboard

## Deployment

### Option 1: Railway (Recommended)

```bash
# Backend
cd backend
railway up

# Frontend - Deploy to Vercel
vercel
```

### Option 2: Docker

```bash
docker-compose up -d
```

### Option 3: Manual

1. Build frontend: `npm run build`
2. Build backend: `cd backend && npm run build`
3. Deploy `dist/` to any static host (Vercel, Netlify)
4. Deploy `backend/dist/` to any Node.js host

## Environment Variables

### Backend (.env)

| Variable | Description |
|----------|-------------|
| DATABASE_URL | Supabase PostgreSQL connection string |
| SUPABASE_URL | Supabase project URL |
| SUPABASE_SERVICE_KEY | Supabase service role key |
| JWT_SECRET | Secret for JWT tokens |
| GEMINI_API_KEY | Google AI Studio API key |
| WHATSAPP_VERIFY_TOKEN | Custom token for webhook verification |

### Frontend (.env.local)

| Variable | Description |
|----------|-------------|
| GEMINI_API_KEY | For simulator (client-side) |
| VITE_API_URL | Backend API URL |

## API Endpoints

### Authentication
- `POST /api/auth/register` - Register business
- `POST /api/auth/login` - Login
- `GET /api/auth/me` - Get current user

### Business
- `GET /api/business` - Get business details
- `PATCH /api/business` - Update settings
- `GET /api/business/stats` - Dashboard stats

### Inventory
- `GET /api/inventory` - List products
- `POST /api/inventory` - Add product
- `PATCH /api/inventory/:id` - Update product
- `DELETE /api/inventory/:id` - Delete product

### Chats
- `GET /api/chats` - List conversations
- `GET /api/chats/:id` - Get chat with messages
- `POST /api/chats/:id/messages` - Send message (human takeover)

### Leads
- `GET /api/leads` - List leads
- `POST /api/leads` - Create lead
- `PATCH /api/leads/:id` - Update lead

### Webhooks
- `GET /webhook/whatsapp` - Verification
- `POST /webhook/whatsapp` - Incoming messages

## License

MIT
# WA-agent
