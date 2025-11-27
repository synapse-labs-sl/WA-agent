# LankaSales Backend

Node.js + Express + Prisma + Supabase backend for the WhatsApp AI Sales Agent SaaS.

## Setup

1. **Create Supabase Project**
   - Go to [supabase.com](https://supabase.com) and create a new project
   - Copy your database URL and API keys

2. **Configure Environment**
   ```bash
   cp .env.example .env
   # Edit .env with your Supabase credentials
   ```

3. **Install Dependencies**
   ```bash
   npm install
   ```

4. **Push Database Schema**
   ```bash
   npm run db:push
   ```

5. **Run Development Server**
   ```bash
   npm run dev
   ```

## API Endpoints

### Auth
- `POST /api/auth/register` - Register new business + owner
- `POST /api/auth/login` - Login
- `GET /api/auth/me` - Get current user

### Business
- `GET /api/business` - Get business details
- `PATCH /api/business` - Update business settings
- `GET /api/business/stats` - Dashboard stats

### Inventory
- `GET /api/inventory` - List all items
- `POST /api/inventory` - Create item
- `PATCH /api/inventory/:id` - Update item
- `DELETE /api/inventory/:id` - Delete item

### Chats
- `GET /api/chats` - List all chats
- `GET /api/chats/:id` - Get chat with messages
- `PATCH /api/chats/:id` - Update chat status
- `POST /api/chats/:id/messages` - Send manual message

### Leads
- `GET /api/leads` - List all leads
- `GET /api/leads/:id` - Get lead details
- `PATCH /api/leads/:id` - Update lead
- `POST /api/leads` - Create lead manually

### WhatsApp Webhook
- `GET /webhook/whatsapp` - Verification endpoint
- `POST /webhook/whatsapp` - Incoming messages
