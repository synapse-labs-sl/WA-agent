import { prisma } from '../lib/prisma.js';
import { generateAIResponse } from './gemini.js';
import { extractLeadFromConversation } from './leadExtractor.js';
import { analyzeSentiment, transcribeAudio, analyzeImage, scoreLeadFromConversation } from './aiAnalysis.js';
import { detectBookingFromConversation } from './bookingDetector.js';

interface WhatsAppMessage {
  id: string;
  from: string;
  timestamp: string;
  type: string;
  text?: { body: string };
  image?: { id: string; mime_type: string; caption?: string };
  audio?: { id: string; mime_type: string };
  video?: { id: string; mime_type: string };
  document?: { id: string; filename: string; mime_type: string };
}

interface WhatsAppContact {
  profile?: { name: string };
  wa_id: string;
}

// Download media from WhatsApp
async function downloadWhatsAppMedia(mediaId: string, accessToken: string): Promise<string> {
  // First get the media URL
  const urlResponse = await fetch(`https://graph.facebook.com/v18.0/${mediaId}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const urlData = await urlResponse.json();
  
  // Return the URL (actual download happens in analysis functions)
  return urlData.url;
}

// Process incoming WhatsApp message
export async function processIncomingMessage(
  businessId: string,
  message: WhatsAppMessage,
  contact?: WhatsAppContact
) {
  const customerPhone = message.from;
  const customerName = contact?.profile?.name || 'Customer';

  // Get business with token for media downloads
  const business = await prisma.business.findUnique({
    where: { id: businessId },
    include: { 
      inventory: { where: { isActive: true } }, 
      knowledgeDocs: { where: { isActive: true } } 
    },
  }) as any; // Type assertion needed due to dynamic schema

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

  // Check if human takeover is active - don't auto-respond
  if (chat.isHumanTakeover) {
    // Just save the message, don't auto-respond
    await saveIncomingMessage(chat.id, message, business.whatsappToken);
    return;
  }

  let messageContent = '';
  let messageType: 'TEXT' | 'IMAGE' | 'AUDIO' | 'VIDEO' | 'DOCUMENT' = 'TEXT';
  let mediaUrl: string | undefined;
  let transcription: string | undefined;
  let imageAnalysis: string | undefined;

  // Handle different message types
  switch (message.type) {
    case 'text':
      messageContent = message.text?.body || '';
      break;

    case 'audio':
      messageType = 'AUDIO';
      if (message.audio && business.whatsappToken) {
        mediaUrl = await downloadWhatsAppMedia(message.audio.id, business.whatsappToken);
        transcription = await transcribeAudio(mediaUrl);
        messageContent = `[Voice Note] ${transcription}`;
      }
      break;

    case 'image':
      messageType = 'IMAGE';
      if (message.image && business.whatsappToken) {
        mediaUrl = await downloadWhatsAppMedia(message.image.id, business.whatsappToken);
        const analysis = await analyzeImage(mediaUrl, `Business: ${business.name}`);
        imageAnalysis = JSON.stringify(analysis);
        messageContent = message.image.caption || `[Image: ${analysis.description}]`;
      }
      break;

    case 'video':
      messageType = 'VIDEO';
      messageContent = '[Video message received]';
      break;

    case 'document':
      messageType = 'DOCUMENT';
      messageContent = `[Document: ${message.document?.filename || 'file'}]`;
      break;

    default:
      console.log('Unsupported message type:', message.type);
      return;
  }

  // Analyze sentiment
  const recentMessages = await prisma.message.findMany({
    where: { chatId: chat.id },
    orderBy: { createdAt: 'desc' },
    take: 5,
  });
  
  const context = recentMessages.map(m => `${m.sender}: ${m.content}`).reverse().join('\n');
  const sentiment = await analyzeSentiment(messageContent, context);

  // Save incoming message
  await prisma.message.create({
    data: {
      chatId: chat.id,
      content: messageContent,
      messageType,
      mediaUrl,
      transcription,
      imageAnalysis,
      sender: 'CUSTOMER',
      status: 'DELIVERED',
      sentiment: sentiment.sentiment,
      metadata: { whatsappMessageId: message.id },
    },
  });

  // Update chat sentiment and reset follow-up tracking (customer responded!)
  await prisma.chat.update({
    where: { id: chat.id },
    data: {
      status: 'ACTIVE',
      customerName,
      sentiment: sentiment.sentiment,
      sentimentScore: sentiment.score,
      needsAttention: sentiment.needsHumanAttention,
      lastCustomerMessageAt: new Date(),
      followUpCount: 0, // Reset follow-up count when customer messages
    },
  });

  // Create takeover alert if needed
  if (sentiment.needsHumanAttention) {
    await prisma.takeoverAlert.create({
      data: {
        chatId: chat.id,
        businessId,
        reason: sentiment.sentiment === 'frustrated' ? 'frustrated_customer' : 'low_sentiment',
        message: sentiment.reason || 'Customer may need human assistance',
      },
    });

    // Optionally auto-enable human takeover for very negative sentiment
    if (sentiment.score < -50) {
      await prisma.chat.update({
        where: { id: chat.id },
        data: { isHumanTakeover: true, status: 'HUMAN_TAKEOVER' },
      });
      
      // Send notification message
      await sendWhatsAppMessage(
        business,
        customerPhone,
        "I understand you'd like to speak with someone directly. Let me connect you with a team member who can help. They'll be with you shortly! 🙏"
      );
      return;
    }
  }

  // Get chat history for AI context
  const history = await prisma.message.findMany({
    where: { chatId: chat.id },
    orderBy: { createdAt: 'asc' },
    take: 20,
  });

  // Build knowledge base context
  const knowledgeContext = business.knowledgeDocs
    .map((doc: any) => `[${doc.docType.toUpperCase()}] ${doc.title}:\n${doc.content}`)
    .join('\n\n');

  // Generate AI response with image context if applicable
  let aiPrompt = messageContent;
  if (messageType === 'IMAGE' && imageAnalysis) {
    const analysis = JSON.parse(imageAnalysis);
    aiPrompt = `[Customer sent an image: ${analysis.description}] ${analysis.suggestedResponse ? `Suggested context: ${analysis.suggestedResponse}` : ''}`;
  }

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
    aiPrompt,
    knowledgeContext
  );

  // Save AI response
  const agentMessage = await prisma.message.create({
    data: {
      chatId: chat.id,
      content: aiResponse,
      sender: 'AGENT',
      status: 'SENT',
    },
  });

  // Send via WhatsApp
  await sendWhatsAppMessage(business, customerPhone, aiResponse);

  // Update message status
  await prisma.message.update({
    where: { id: agentMessage.id },
    data: { status: 'DELIVERED' },
  });

  // Score lead and extract info periodically
  if (history.length % 3 === 0) {
    const leadScore = await scoreLeadFromConversation(
      history.map(m => ({ sender: m.sender, content: m.content }))
    );
    
    extractLeadFromConversation(chat.id, business.id, history, leadScore).catch(console.error);
  }

  // Detect bookings/orders after AI responds
  // Get updated history including the new AI response
  const updatedHistory = await prisma.message.findMany({
    where: { chatId: chat.id },
    orderBy: { createdAt: 'asc' },
    take: 20,
  });
  
  detectBookingFromConversation(
    chat.id, 
    business.id, 
    business.businessType,
    updatedHistory
  ).catch(console.error);
}

// Helper to save message without auto-response (for human takeover mode)
async function saveIncomingMessage(chatId: string, message: WhatsAppMessage, accessToken: string | null) {
  let messageContent = '';
  let messageType: 'TEXT' | 'IMAGE' | 'AUDIO' | 'VIDEO' | 'DOCUMENT' = 'TEXT';

  switch (message.type) {
    case 'text':
      messageContent = message.text?.body || '';
      break;
    case 'audio':
      messageType = 'AUDIO';
      messageContent = '[Voice Note]';
      break;
    case 'image':
      messageType = 'IMAGE';
      messageContent = message.image?.caption || '[Image]';
      break;
    default:
      messageContent = `[${message.type}]`;
  }

  await prisma.message.create({
    data: {
      chatId,
      content: messageContent,
      messageType,
      sender: 'CUSTOMER',
      status: 'DELIVERED',
      metadata: { whatsappMessageId: message.id },
    },
  });
}

// Send message via WhatsApp Cloud API
export async function sendWhatsAppMessage(
  business: { whatsappPhoneId: string | null; whatsappToken: string | null },
  to: string,
  text: string
) {
  if (!business.whatsappPhoneId || !business.whatsappToken) {
    console.log('WhatsApp not configured for business');
    return;
  }

  try {
    const response = await fetch(
      `https://graph.facebook.com/v18.0/${business.whatsappPhoneId}/messages`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${business.whatsappToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to,
          type: 'text',
          text: { body: text },
        }),
      }
    );

    if (!response.ok) {
      const error = await response.text();
      console.error('WhatsApp API error:', error);
    }
  } catch (error) {
    console.error('Failed to send WhatsApp message:', error);
  }
}
