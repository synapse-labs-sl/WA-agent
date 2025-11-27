import { Router } from 'express';
import { authenticate, AuthRequest } from '../middleware/auth.js';
import { 
  initBaileysSession, 
  getSessionStatus, 
  disconnectBaileys,
  sendBaileysMessage,
  checkExistingSession
} from '../services/baileys.js';
import { prisma } from '../lib/prisma.js';

export const baileysRouter = Router();

// All routes require authentication
baileysRouter.use(authenticate);

// Get Baileys connection status
baileysRouter.get('/status', async (req: AuthRequest, res) => {
  try {
    const businessId = req.user!.businessId;
    const session = getSessionStatus(businessId);
    
    const business = await prisma.business.findUnique({
      where: { id: businessId },
    });

    res.json({
      status: session.status,
      phoneNumber: session.phoneNumber || (business as any)?.baileysPhone,
      connected: (business as any)?.baileysConnected || false,
      hasExistingSession: await checkExistingSession(businessId)
    });
  } catch (error) {
    console.error('Get Baileys status error:', error);
    res.status(500).json({ error: 'Failed to get status' });
  }
});

// Start Baileys connection (get QR code)
baileysRouter.post('/connect', async (req: AuthRequest, res) => {
  try {
    const businessId = req.user!.businessId;
    const result = await initBaileysSession(businessId);
    res.json(result);
  } catch (error) {
    console.error('Baileys connect error:', error);
    res.status(500).json({ error: 'Failed to initialize connection' });
  }
});

// Get current QR code
baileysRouter.get('/qr', async (req: AuthRequest, res) => {
  try {
    const businessId = req.user!.businessId;
    const session = getSessionStatus(businessId);
    
    if (session.status === 'connected') {
      res.json({ status: 'connected', qr: null });
    } else if (session.qr) {
      res.json({ status: 'qr', qr: session.qr });
    } else {
      res.json({ status: session.status, qr: null });
    }
  } catch (error) {
    console.error('Get QR error:', error);
    res.status(500).json({ error: 'Failed to get QR code' });
  }
});

// Disconnect Baileys
baileysRouter.post('/disconnect', async (req: AuthRequest, res) => {
  try {
    const businessId = req.user!.businessId;
    await disconnectBaileys(businessId);
    res.json({ success: true, message: 'Disconnected successfully' });
  } catch (error) {
    console.error('Baileys disconnect error:', error);
    res.status(500).json({ error: 'Failed to disconnect' });
  }
});

// Send test message
baileysRouter.post('/test', async (req: AuthRequest, res) => {
  try {
    const businessId = req.user!.businessId;
    const { phone, message } = req.body;

    if (!phone || !message) {
      return res.status(400).json({ error: 'Phone and message are required' });
    }

    const success = await sendBaileysMessage(businessId, phone, message);
    
    if (success) {
      res.json({ success: true, message: 'Test message sent' });
    } else {
      res.status(400).json({ error: 'Failed to send message. Make sure Baileys is connected.' });
    }
  } catch (error) {
    console.error('Send test message error:', error);
    res.status(500).json({ error: 'Failed to send test message' });
  }
});
