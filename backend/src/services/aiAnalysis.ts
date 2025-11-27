import { GoogleGenerativeAI } from '@google/generative-ai';

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY || '');

// Sentiment Analysis
interface SentimentResult {
  sentiment: 'positive' | 'neutral' | 'negative' | 'frustrated';
  score: number; // -100 to 100
  needsHumanAttention: boolean;
  reason?: string;
}

export async function analyzeSentiment(message: string, conversationContext?: string): Promise<SentimentResult> {
  try {
    const model = genAI.getGenerativeModel({ model: 'gemini-1.5-flash' });

    const prompt = `Analyze the sentiment of this customer message in a sales conversation.

MESSAGE: "${message}"

${conversationContext ? `RECENT CONTEXT:\n${conversationContext}` : ''}

Respond ONLY with valid JSON:
{
  "sentiment": "positive" | "neutral" | "negative" | "frustrated",
  "score": number from -100 (very negative) to 100 (very positive),
  "needsHumanAttention": true if customer seems frustrated, angry, or explicitly asks for human,
  "reason": "brief explanation if needsHumanAttention is true"
}

Signs of frustration:
- Repeated questions about same topic
- ALL CAPS or excessive punctuation (!!!, ???)
- Words like "frustrated", "angry", "useless", "waste of time", "speak to human", "real person"
- Sinhala frustration: "බැරි", "කරදර", "පිස්සු", "මිනිහෙක් එක්ක කතා කරන්න"`;

    const result = await model.generateContent(prompt);
    const text = result.response.text();
    
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      return { sentiment: 'neutral', score: 0, needsHumanAttention: false };
    }

    return JSON.parse(jsonMatch[0]);
  } catch (error) {
    console.error('Sentiment analysis failed:', error);
    return { sentiment: 'neutral', score: 0, needsHumanAttention: false };
  }
}

// Voice Note Transcription
export async function transcribeAudio(audioUrl: string): Promise<string> {
  try {
    // Fetch audio file
    const response = await fetch(audioUrl);
    const audioBuffer = await response.arrayBuffer();
    const base64Audio = Buffer.from(audioBuffer).toString('base64');

    const model = genAI.getGenerativeModel({ model: 'gemini-1.5-flash' });

    const result = await model.generateContent([
      {
        inlineData: {
          mimeType: 'audio/ogg', // WhatsApp uses ogg format
          data: base64Audio,
        },
      },
      { text: 'Transcribe this audio message. If it\'s in Sinhala, transcribe in Sinhala. If English, transcribe in English. If mixed, transcribe as spoken. Return ONLY the transcription, nothing else.' },
    ]);

    return result.response.text().trim();
  } catch (error) {
    console.error('Audio transcription failed:', error);
    return '[Voice message - transcription failed]';
  }
}

// Image Analysis
interface ImageAnalysisResult {
  description: string;
  relevantToSales: boolean;
  productMatch?: string;
  suggestedResponse?: string;
}

export async function analyzeImage(imageUrl: string, businessContext?: string): Promise<ImageAnalysisResult> {
  try {
    // Fetch image
    const response = await fetch(imageUrl);
    const imageBuffer = await response.arrayBuffer();
    const base64Image = Buffer.from(imageBuffer).toString('base64');
    const mimeType = response.headers.get('content-type') || 'image/jpeg';

    const model = genAI.getGenerativeModel({ model: 'gemini-1.5-flash' });

    const prompt = `Analyze this image sent by a customer in a sales conversation.

${businessContext ? `BUSINESS CONTEXT: ${businessContext}` : ''}

Respond ONLY with valid JSON:
{
  "description": "brief description of what's in the image",
  "relevantToSales": true if image is related to products/property/business inquiry,
  "productMatch": "if they're showing a property/product they like, describe what type",
  "suggestedResponse": "suggested response to acknowledge the image appropriately"
}

Examples:
- Property photo → relevant, suggest similar from inventory
- Screenshot of competitor → relevant, highlight your advantages  
- Random meme → not relevant, politely redirect to business
- Location screenshot → relevant, note their preferred area`;

    const result = await model.generateContent([
      {
        inlineData: {
          mimeType,
          data: base64Image,
        },
      },
      { text: prompt },
    ]);

    const text = result.response.text();
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    
    if (!jsonMatch) {
      return {
        description: 'Image received',
        relevantToSales: false,
        suggestedResponse: 'Thank you for sharing that image! How can I help you today?',
      };
    }

    return JSON.parse(jsonMatch[0]);
  } catch (error) {
    console.error('Image analysis failed:', error);
    return {
      description: 'Image received',
      relevantToSales: false,
      suggestedResponse: 'Thank you for sharing that! Is there something specific you\'d like to know?',
    };
  }
}

// Enhanced Lead Scoring
interface LeadScore {
  score: number; // 0-100
  status: 'HOT' | 'WARM' | 'COLD' | 'NEW';
  signals: string[];
  nextBestAction: string;
}

export async function scoreLeadFromConversation(messages: { sender: string; content: string }[]): Promise<LeadScore> {
  try {
    const model = genAI.getGenerativeModel({ model: 'gemini-1.5-flash' });

    const conversation = messages.map(m => `${m.sender}: ${m.content}`).join('\n');

    const prompt = `Score this sales lead based on the conversation.

CONVERSATION:
${conversation}

Respond ONLY with valid JSON:
{
  "score": 0-100,
  "status": "HOT" | "WARM" | "COLD" | "NEW",
  "signals": ["list of buying signals detected"],
  "nextBestAction": "recommended next step for sales agent"
}

Scoring Guide:
90-100 (HOT): Ready to buy, asked about payment/booking, mentioned specific budget
70-89 (WARM): Engaged, asked detailed questions, showed clear interest
40-69 (NEW): Initial inquiry, gathering information
0-39 (COLD): Not interested, just browsing, price objections without engagement

Buying Signals:
- Mentioned budget/price range
- Asked about availability/booking
- Requested site visit/video call
- Asked specific questions about features
- Compared with competitors
- Mentioned timeline ("looking to buy this month")
- Asked about payment plans/financing`;

    const result = await model.generateContent(prompt);
    const text = result.response.text();
    
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      return { score: 50, status: 'NEW', signals: [], nextBestAction: 'Continue qualification' };
    }

    return JSON.parse(jsonMatch[0]);
  } catch (error) {
    console.error('Lead scoring failed:', error);
    return { score: 50, status: 'NEW', signals: [], nextBestAction: 'Continue qualification' };
  }
}
