import makeWASocket, { 
  DisconnectReason, 
  useMultiFileAuthState,
  WASocket,
  proto,
  downloadMediaMessage
} from '@whiskeysockets/baileys';
import { Boom } from '@hapi/boom';
import * as QRCode from 'qrcode';
import { prisma } from '../lib/prisma.js';
import { processIncomingMessage } from './whatsapp.js';
import path from 'path';
import fs from 'fs';

interface BaileysSession {
  socket: WASocket | null;
  qr: string | null;
  status: 'disconnected' | 'connecting' | 'connected' | 'qr';
  phoneNumber: string | null;
}

// Store sessions per business
const sessions: Map<string, BaileysSession> = new Map();

// Get auth folder path for a business
function getAuthPath(businessId: string): string {
  const authDir = path.join(process.cwd(), 'baileys_auth', businessId);
  if (!fs.existsSync(authDir)) {
    fs.mkdirSync(authDir, { recursive: true });
  }
  return authDir;
}

// Get session status
export function getSessionStatus(businessId: string): BaileysSession {
  return sessions.get(businessId) || {
    socket: null,
    qr: null,
    status: 'disconnected',
    phoneNumber: null
  };
}

// Initialize Baileys connection for a business
export async function initBaileysSession(businessId: string): Promise<{ qr?: string; status: string }> {
  const existing = sessions.get(businessId);
  if (existing?.status === 'connected') {
    return { status: 'connected' };
  }

  const authPath = getAuthPath(businessId);
  const { state, saveCreds } = await useMultiFileAuthState(authPath);

  const session: BaileysSession = {
    socket: null,
    qr: null,
    status: 'connecting',
    phoneNumber: null
  };
  sessions.set(businessId, session);

  return new Promise((resolve) => {
    const sock = makeWASocket({
      auth: state,
      printQRInTerminal: false,
    });

    session.socket = sock;

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', async (update) => {
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        // Generate QR code as data URL
        const qrDataUrl = await QRCode.toDataURL(qr);
        session.qr = qrDataUrl;
        session.status = 'qr';
        resolve({ qr: qrDataUrl, status: 'qr' });
      }

      if (connection === 'close') {
        const reason = (lastDisconnect?.error as Boom)?.output?.statusCode;
        
        if (reason === DisconnectReason.loggedOut) {
          // Clear auth and session
          session.status = 'disconnected';
          session.socket = null;
          session.qr = null;
          
          // Update business
          await prisma.business.update({
            where: { id: businessId },
            data: { 
              baileysConnected: false,
              baileysPhone: null 
            }
          });
          
          // Clean up auth files
          fs.rmSync(authPath, { recursive: true, force: true });
        } else if (reason !== DisconnectReason.connectionClosed) {
          // Reconnect on other errors
          setTimeout(() => initBaileysSession(businessId), 3000);
        }
      }

      if (connection === 'open') {
        session.status = 'connected';
        session.qr = null;
        
        // Get connected phone number
        const phoneNumber = sock.user?.id?.split(':')[0] || null;
        session.phoneNumber = phoneNumber;

        // Update business
        await prisma.business.update({
          where: { id: businessId },
          data: { 
            baileysConnected: true,
            baileysPhone: phoneNumber 
          }
        });

        console.log(`✅ Baileys connected for business ${businessId}: ${phoneNumber}`);
        resolve({ status: 'connected' });
      }
    });

    // Handle incoming messages
    sock.ev.on('messages.upsert', async ({ messages, type }) => {
      if (type !== 'notify') return;

      for (const msg of messages) {
        if (msg.key.fromMe) continue; // Skip outgoing messages
        
        const from = msg.key.remoteJid;
        if (!from || from.endsWith('@g.us')) continue; // Skip groups
        
        const customerPhone = from.replace('@s.whatsapp.net', '');
        const customerName = msg.pushName || 'Customer';
        
        // Convert to our message format
        let messageContent = '';
        let messageType: 'TEXT' | 'IMAGE' | 'AUDIO' | 'VIDEO' | 'DOCUMENT' = 'TEXT';

        if (msg.message?.conversation) {
          messageContent = msg.message.conversation;
        } else if (msg.message?.extendedTextMessage?.text) {
          messageContent = msg.message.extendedTextMessage.text;
        } else if (msg.message?.imageMessage) {
          messageType = 'IMAGE';
          messageContent = msg.message.imageMessage.caption || '[Image]';
        } else if (msg.message?.audioMessage) {
          messageType = 'AUDIO';
          messageContent = '[Voice Note]';
        } else if (msg.message?.videoMessage) {
          messageType = 'VIDEO';
          messageContent = '[Video]';
        } else if (msg.message?.documentMessage) {
          messageType = 'DOCUMENT';
          messageContent = `[Document: ${msg.message.documentMessage.fileName || 'file'}]`;
        } else {
          continue; // Skip unsupported message types
        }

        // Process through our existing pipeline
        await processBaileysMessage(businessId, {
          id: msg.key.id || '',
          from: customerPhone,
          timestamp: String(msg.messageTimestamp || Date.now()),
          type: messageType.toLowerCase(),
          text: messageType === 'TEXT' ? { body: messageContent } : undefined,
        }, { profile: { name: customerName }, wa_id: customerPhone });
      }
    });
  });
}


// Process incoming Baileys message (similar to official API handler)
async function processBaileysMessage(
  businessId: string,
  message: { id: string; from: string; timestamp: string; type: string; text?: { body: string } },
  contact: { profile: { name: string }; wa_id: string }
) {
  const customerPhone = message.from;
  const customerName = contact.profile.name;

  const business = await prisma.business.findUnique({
    where: { id: businessId },
    include: { 
      inventory: { where: { isActive: true } }, 
      knowledgeDocs: { where: { isActive: true } } 
    },
  }) as any;

  if (!business) return;

  // Find or create chat
  let chat = await prisma.chat.findFirst({
    where: { businessId, customerPhone },
  });

  if (!chat) {
    chat = await prisma.chat.create({
      data: {
        businessId,
        customerPhone,
        customerName,
        status: 'ACTIVE',
      },
    });
  }

  // Check if human takeover is active
  if (chat.isHumanTakeover) {
    await prisma.message.create({
      data: {
        chatId: chat.id,
        content: message.text?.body || `[${message.type}]`,
        messageType: 'TEXT',
        sender: 'CUSTOMER',
        status: 'DELIVERED',
        metadata: { baileysMessageId: message.id },
      },
    });
    return;
  }

  const messageContent = message.text?.body || `[${message.type}]`;

  // Save incoming message
  await prisma.message.create({
    data: {
      chatId: chat.id,
      content: messageContent,
      messageType: 'TEXT',
      sender: 'CUSTOMER',
      status: 'DELIVERED',
      metadata: { baileysMessageId: message.id },
    },
  });

  // Update chat
  await prisma.chat.update({
    where: { id: chat.id },
    data: {
      status: 'ACTIVE',
      customerName,
      lastCustomerMessageAt: new Date(),
      followUpCount: 0,
    },
  });

  // Get chat history
  const history = await prisma.message.findMany({
    where: { chatId: chat.id },
    orderBy: { createdAt: 'asc' },
    take: 20,
  });

  // Import and use AI response generator
  const { generateAIResponse } = await import('./gemini.js');
  
  const knowledgeContext = business.knowledgeDocs
    .map((doc: any) => `[${doc.docType.toUpperCase()}] ${doc.title}:\n${doc.content}`)
    .join('\n\n');

  const businessConfig = {
    name: business.name,
    businessType: business.businessType,
    businessDesc: business.businessDesc,
    botPersona: business.botPersona,
    botTone: business.botTone,
    primaryLanguage: business.primaryLanguage,
    salesGoals: business.salesGoals,
  };

  const aiResponse = await generateAIResponse(
    businessConfig,
    business.inventory,
    history,
    messageContent,
    knowledgeContext
  );

  // Save AI response
  await prisma.message.create({
    data: {
      chatId: chat.id,
      content: aiResponse,
      sender: 'AGENT',
      status: 'SENT',
    },
  });

  // Send via Baileys
  await sendBaileysMessage(businessId, customerPhone, aiResponse);
}

// Send message via Baileys
export async function sendBaileysMessage(businessId: string, to: string, text: string): Promise<boolean> {
  const session = sessions.get(businessId);
  if (!session?.socket || session.status !== 'connected') {
    console.log('Baileys not connected for business:', businessId);
    return false;
  }

  try {
    const jid = to.includes('@') ? to : `${to}@s.whatsapp.net`;
    await session.socket.sendMessage(jid, { text });
    return true;
  } catch (error) {
    console.error('Failed to send Baileys message:', error);
    return false;
  }
}

// Disconnect Baileys session
export async function disconnectBaileys(businessId: string): Promise<void> {
  const session = sessions.get(businessId);
  if (session?.socket) {
    await session.socket.logout();
    session.socket = null;
    session.status = 'disconnected';
    session.qr = null;
    session.phoneNumber = null;
  }

  // Update business
  await prisma.business.update({
    where: { id: businessId },
    data: { 
      baileysConnected: false,
      baileysPhone: null 
    }
  });

  // Clean up auth files
  const authPath = getAuthPath(businessId);
  fs.rmSync(authPath, { recursive: true, force: true });
  
  sessions.delete(businessId);
}

// Check if business has existing Baileys session
export async function checkExistingSession(businessId: string): Promise<boolean> {
  const authPath = getAuthPath(businessId);
  const credsPath = path.join(authPath, 'creds.json');
  return fs.existsSync(credsPath);
}
