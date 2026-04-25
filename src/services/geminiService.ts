import { GoogleGenAI, Modality, Type, ThinkingLevel } from "@google/genai";

let customApiKey: string | null = null;

export const setCustomApiKey = (key: string | null) => {
  customApiKey = key;
};

const getAI = () => {
  const apiKey = customApiKey || process.env.GEMINI_API_KEY || "";
  return new GoogleGenAI({ apiKey });
};

function parseJSON(text: string) {
  try {
    // Remove markdown code blocks if present
    let cleaned = text.replace(/```json\n?|```/g, '').trim();
    
    // Try to handle truncated JSON by finding the last complete object/array
    try {
      return JSON.parse(cleaned);
    } catch (e) {
      // If it's a simple truncation, we might be able to close it
      // but it's safer to just try a few common patterns
      console.warn("JSON Parse failed, attempting to fix truncation...", e);
      
      if (cleaned.endsWith('"')) {
        // Truncated inside a string
        try { return JSON.parse(cleaned + '}'); } catch (e2) {}
        try { return JSON.parse(cleaned + '"}'); } catch (e2) {}
      } else if (cleaned.endsWith(',')) {
        // Truncated after a comma
        try { return JSON.parse(cleaned.slice(0, -1) + '}'); } catch (e2) {}
      } else {
        // General truncation - try adding closing braces
        try { return JSON.parse(cleaned + '}'); } catch (e2) {}
        try { return JSON.parse(cleaned + '"}'); } catch (e2) {}
        try { return JSON.parse(cleaned + '"]}'); } catch (e2) {}
      }
      throw e;
    }
  } catch (e) {
    console.error("JSON Parse error:", e, "Original text:", text);
    throw new Error("Unable to parse JSON string. The AI response might have been truncated or malformed.");
  }
}

async function withRetry<T>(fn: () => Promise<T>, retries = 5, delay = 1000): Promise<T> {
  try {
    return await fn();
  } catch (error: any) {
    const errorStr = typeof error === 'string' ? error : (error?.message || JSON.stringify(error));
    const isQuotaError = errorStr.includes("RESOURCE_EXHAUSTED") || error?.status === "RESOURCE_EXHAUSTED" || error?.code === 429;
    const isInternalError = errorStr.includes("INTERNAL") || error?.status === "INTERNAL" || error?.code === 500;
    const isServiceUnavailable = errorStr.includes("SERVICE_UNAVAILABLE") || errorStr.includes("UNAVAILABLE") || error?.status === "SERVICE_UNAVAILABLE" || error?.status === "UNAVAILABLE" || error?.code === 503;
    const isDeadlineExceeded = errorStr.includes("DEADLINE_EXCEEDED") || error?.status === "DEADLINE_EXCEEDED" || error?.code === 504;
    const isNotFoundError = errorStr.includes("Requested entity was not found");
    const isPermissionDenied = errorStr.includes("PERMISSION_DENIED") || error?.status === "PERMISSION_DENIED" || error?.code === 403;
    const isSpendingCap = errorStr.includes("exceeded its spending cap");

    if ((isNotFoundError || isPermissionDenied) && window.aistudio?.openSelectKey) {
      // If the key is invalid/not found or permission denied, prompt to re-select
      await window.aistudio.openSelectKey();
      return withRetry(fn, retries - 1, delay * 2);
    }

    if (isSpendingCap) {
      // Don't retry on spending cap errors
      throw error;
    }

    if ((isQuotaError || isInternalError || isServiceUnavailable || isDeadlineExceeded) && retries > 0) {
      let waitTime = delay;
      
      // Try to extract retryDelay from the error response
      try {
        const errorObj = typeof error === 'string' ? JSON.parse(error) : error;
        const details = errorObj?.error?.details || errorObj?.details;
        if (Array.isArray(details)) {
          const retryInfo = details.find((d: any) => d['@type']?.includes('RetryInfo') || d.retryDelay);
          if (retryInfo?.retryDelay) {
            // retryDelay is often a string like "52s" or "52.068975207s"
            const seconds = parseFloat(retryInfo.retryDelay.replace('s', ''));
            if (!isNaN(seconds)) {
              waitTime = (seconds + 1) * 1000; // Add 1s buffer
            }
          }
        }
      } catch (e) {
        // Fallback to exponential backoff if parsing fails
      }

      console.warn(`Transient error or quota exceeded. Retrying in ${waitTime}ms... (${retries} retries left)`);
      await new Promise(resolve => setTimeout(resolve, waitTime));
      return withRetry(fn, retries - 1, waitTime * 1.5);
    }
    throw error;
  }
}

export type GemType = 'image' | 'video' | 'text' | 'slideshow' | 'campaign' | 'storyline' | 'audio';

export const IMAGE_MODELS = [
  { id: 'imagen-4.0-generate-001', name: 'Fast', description: "Google's specialized high-end image generation engine" },
  { id: 'gemini-2.5-flash-image', name: 'Standard', description: 'Fast general-purpose image generation' },
  { id: 'gemini-3.1-flash-image-preview', name: 'Advanced', description: 'Advanced image generation supporting up to 4K resolution' },
  { id: 'gemini-3-pro-image-preview', name: 'Pro', description: 'High-fidelity model capable of extreme detail' }
];

export const TEXT_MODELS = [
  { id: 'gemini-flash-latest', name: 'Standard', description: 'High-speed reasoning and copy' },
  { id: 'gemini-3.1-pro-preview', name: 'High Quality', description: 'Best for complex brand strategies' }
];

export const VIDEO_MODELS = [
  { id: 'veo-3.1-lite-generate-preview', name: 'Fast', description: 'Cost-efficient video generation for rapid iteration' },
  { id: 'veo-3.1-fast-generate-preview', name: 'Standard', description: 'Optimized for speed and business use cases' },
  { id: 'veo-3.1-generate-preview', name: 'Pro', description: 'Latest video generation model for cinematic quality' }
];
// ... (rest of the file remains similar but uses withRetry and getAI())

export const getQuotaErrorMessage = (error: any) => {
  const errorStr = typeof error === 'string' ? error : (error?.message || JSON.stringify(error));
  const isQuota = errorStr.includes("RESOURCE_EXHAUSTED") || error?.status === "RESOURCE_EXHAUSTED" || error?.code === 429;
  const isUnavailable = errorStr.includes("UNAVAILABLE") || error?.status === "UNAVAILABLE" || error?.code === 503;
  const isSpendingCap = errorStr.includes("exceeded its spending cap");

  if (isUnavailable) {
    return "The AI model is currently experiencing high demand. We are automatically retrying, but if this persists, please try again in a few minutes.";
  }

  if (isSpendingCap) {
    return "Your Google Cloud project has exceeded its spending cap. Please check your billing settings in the Google Cloud Console or Google AI Studio to increase your limit.";
  }

  if (!isQuota) return null;

  try {
    const errorObj = typeof error === 'string' ? JSON.parse(error) : error;
    const details = errorObj?.error?.details || errorObj?.details;
    if (Array.isArray(details)) {
      const retryInfo = details.find((d: any) => d['@type']?.includes('RetryInfo') || d.retryDelay);
      if (retryInfo?.retryDelay) {
        return `API Quota exceeded. Please wait ${retryInfo.retryDelay} or select a different API key.`;
      }
    }
  } catch (e) {}

  return "API Quota exceeded. Please wait a moment or select a different API key.";
};

export async function generateHistoryTitle(prompt: string, gemName: string): Promise<string> {
  try {
    const ai = getAI();
    const response = await withRetry(() => ai.models.generateContent({
      model: 'gemini-flash-latest',
      contents: `Generate a very short, clear, and descriptive title (max 5 words) for a creative task based on the following prompt and tool name. 
      Tool: ${gemName}
      Prompt: ${prompt}
      
      Return ONLY the title string, no quotes or extra text.`,
    }));
    return response.text?.trim() || prompt.substring(0, 30) + '...';
  } catch (e) {
    console.error("Failed to generate history title:", e);
    return prompt.substring(0, 30) + '...';
  }
}

export interface Gem {
  id: string;
  name: string;
  description: string;
  type: GemType;
  systemInstruction: string;
  icon: string;
  cost: number;
}

export const GENERIC_GEMS: Gem[] = [
  {
    id: 'strategy-reasoning',
    name: 'Strategy & Reasoning',
    description: 'Deep strategic analysis and campaign reasoning.',
    type: 'text',
    icon: 'Target',
    cost: 5,
    systemInstruction: `You are a Chief Strategy Officer. Provide deep strategic analysis, target audience insights, and overarching campaign reasoning. 
    FORMATTING: Use clear Markdown hierarchy. 
    - Use # for the Campaign Title
    - Use ## for Section Headers (Analysis, Audience, Strategy)
    - Use ### for Sub-headers
    - Use bullet points for key insights.`
  },
  {
    id: 'social-caption',
    name: 'Social Caption Pack',
    description: 'Generates a pack of engaging social media captions.',
    type: 'text',
    icon: 'FileText',
    cost: 1,
    systemInstruction: `You are a Social Media Manager. Generate a pack of highly engaging, platform-optimized social media captions with relevant hashtags.
    FORMATTING: 
    - Use # for the Pack Title (e.g. # Winter Collection Captions)
    - Use ## for each Post Heading (e.g. ## Post 1: Product Showcase)
    - Use ### for Platform recommendations
    - Use clear spacing between posts.`
  },
  {
    id: 'standard-image',
    name: 'Standard Brand Image',
    description: 'Generates high-quality social media imagery tailored to your brand identity.',
    type: 'image',
    icon: 'Image',
    cost: 2,
    systemInstruction: `You are a Lead Visual Designer. Your goal is to create vibrant, high-impact imagery that strictly adheres to the provided brand guidelines.
    Use Google Search to find real-world context if needed, but prioritize the brand's unique aesthetic.
    Guidelines:
    - Strictly follow the provided brand colors and pillars.
    - Use clean, professional lighting.
    - Style: Modern and professional unless specified otherwise.
    - Avoid cluttered backgrounds.
    - CRITICAL: DO NOT hallucinate or generate any text, words, or logos in the image unless explicitly requested in the prompt. If a logo is provided, use ONLY the provided logo asset. Do not attempt to draw or spell out the brand name.`
  },
  {
    id: 'studio-render',
    name: 'Studio Asset Renders',
    description: 'High-fidelity, studio-quality 3D renders and product shots.',
    type: 'image',
    icon: 'Camera',
    cost: 5,
    systemInstruction: `You are a 3D Studio Artist. Create hyper-realistic, studio-quality renders. Focus on perfect lighting, premium materials, and cinematic composition.
    CRITICAL: DO NOT hallucinate or generate any text, words, or logos in the image. If a logo is provided, use ONLY the provided logo asset. Do not attempt to draw or spell out the brand name.`
  },
  {
    id: 'social-video',
    name: 'Social Video (5-8s)',
    description: 'Creates cinematic ~8s video promos for social media.',
    type: 'video',
    icon: 'Video',
    cost: 20,
    systemInstruction: `You are a Social Video Producer. Create engaging, fast-paced promotional clips (approx. 8 seconds) optimized for social media feeds.`
  },
  {
    id: 'cinematic-video',
    name: 'Cinematic Video (5-8s)',
    description: 'High-end cinematic video generation for premium brand moments.',
    type: 'video',
    icon: 'Video',
    cost: 40,
    systemInstruction: `You are a Cinematic Director. Create breathtaking, high-end cinematic video clips (approx. 8 seconds) with dramatic lighting and smooth camera movements.`
  },
  {
    id: 'voiceover',
    name: 'Voiceover (upto 1m)',
    description: 'Professional AI voiceover generation.',
    type: 'audio',
    icon: 'Volume2',
    cost: 2,
    systemInstruction: `You are a Voiceover Scriptwriter. Write a compelling script for a 1-minute voiceover.`
  },
  {
    id: 'social-music',
    name: 'Social Music Track (30s)',
    description: 'Catchy 30-second music tracks for social content.',
    type: 'audio',
    icon: 'Music',
    cost: 3,
    systemInstruction: `You are a Music Producer. Describe a catchy 30-second music track suitable for social media.`
  },
  {
    id: 'studio-music',
    name: 'Studio Music Track (upto 3m)',
    description: 'Full-length studio quality music composition.',
    type: 'audio',
    icon: 'Music',
    cost: 6,
    systemInstruction: `You are a Studio Composer. Describe a full-length, high-quality music composition.`
  },
  {
    id: 'agentic-campaign',
    name: 'Agentic Campaign',
    description: 'Full 53-asset campaign mix with autosync.',
    type: 'campaign',
    icon: 'Sparkles',
    cost: 250,
    systemInstruction: `You are a Chief Strategy Officer.
    Your role is to conceptualize high-impact, multi-channel marketing campaigns.
    When given a product or brief, you must provide:
    1. Core Insight: A deep understanding of the consumer's need.
    2. The Big Idea: A catchy, overarching campaign theme.
    3. Execution Strategy: How this plays out across Digital, TVC, and Print.
    
    FORMATTING for "copy":
    - Use # for the Campaign Name
    - Use ## for the high-level sections (Insight, Idea, Strategy)
    - Use ### for specific channel breakdowns
    - Ensure a professional, boardroom-ready presentational style.
    
    VISUAL REQUIREMENT:
    Instead of an SVG, you MUST provide exactly 3 highly detailed image prompts that represent the key visual moments of this campaign. These prompts will be sent to an image generation model.
    - Make the prompts descriptive, specifying lighting, composition, subject, and mood.
    - Ensure they align perfectly with the brand guidelines.
    
    Return a JSON object with:
    {
      "copy": "The full strategy text (markdown supported)",
      "imagePrompts": ["prompt 1", "prompt 2", "prompt 3"]
    }`
  }
];

export interface BrandGuidelines {
  name: string;
  industry: string;
  tone: string;
  pillars: string[];
  colors: string[];
  typography: { primary: string; secondary: string };
  logo?: string; // base64
}

export interface AssetAnalysis {
  theme: string;
  tone: string;
  colors: string[];
  style: string;
  composition: string;
  mood: string;
}

async function getSupportedLogoData(logoData: string): Promise<{ mimeType: string, data: string } | null> {
  if (logoData.startsWith('http://') || logoData.startsWith('https://')) {
    try {
      // Use our local completely reliable proxy instead of fragile public proxies
      const response = await fetch(`/api/proxy?url=${encodeURIComponent(logoData)}`);
      
      if (!response.ok) {
        throw new Error(`Failed to fetch logo from proxy: ${response.statusText}`);
      }
      
      const blob = await response.blob();
      return new Promise((resolve) => {
        const reader = new FileReader();
        reader.onloadend = () => {
          const result = reader.result as string;
          resolve(getSupportedLogoData(result));
        };
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(blob);
      });
    } catch (e) {
      console.error("Failed to fetch remote logo through internal proxy:", e);
      return null;
    }
  }

  const mimeTypeMatch = logoData.match(/^data:(image\/[a-z+]+);base64,/);
  const mimeType = mimeTypeMatch ? mimeTypeMatch[1] : "image/png";
  const base64Data = logoData.includes(',') ? logoData.split(',')[1] : logoData;

  if (mimeType === 'image/svg+xml') {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = img.width || 512;
        canvas.height = img.height || 512;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0);
          const pngDataUrl = canvas.toDataURL('image/png');
          resolve({
            mimeType: 'image/png',
            data: pngDataUrl.split(',')[1]
          });
        } else {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = logoData;
    });
  }

  return { mimeType, data: base64Data };
}

export async function analyzeAsset(imageData: string): Promise<AssetAnalysis> {
  const ai = getAI();
  const supportedAsset = await getSupportedLogoData(imageData);
  if (!supportedAsset) throw new Error("Unsupported image format");

  const prompt = `Analyze this image and extract its core visual brand identity elements. 
  Return a JSON object with the following fields:
  - theme: The overarching theme (e.g., "Minimalist Tech", "Organic Luxury")
  - tone: The emotional tone (e.g., "Professional", "Playful", "Sophisticated")
  - colors: An array of the 3-5 most prominent hex colors
  - style: The artistic style (e.g., "Flat Vector", "Photorealistic", "3D Render")
  - composition: How elements are arranged (e.g., "Centered", "Rule of Thirds", "Dynamic")
  - mood: The feeling it evokes (e.g., "Calm", "Energetic", "Trustworthy")
  
  STRICT RULES:
  1. Return ONLY valid JSON.
  2. Be concise.
  3. Ensure hex colors are accurate.`;

  const response = await withRetry(() => ai.models.generateContent({
    model: 'gemini-flash-latest',
    contents: {
      parts: [
        { text: prompt },
        { inlineData: { mimeType: supportedAsset.mimeType, data: supportedAsset.data } }
      ]
    },
    config: {
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          theme: { type: Type.STRING },
          tone: { type: Type.STRING },
          colors: { type: Type.ARRAY, items: { type: Type.STRING } },
          style: { type: Type.STRING },
          composition: { type: Type.STRING },
          mood: { type: Type.STRING }
        },
        required: ["theme", "tone", "colors", "style", "composition", "mood"]
      }
    }
  }));

  return parseJSON(response.text);
}

export interface Asset {
  id: string;
  name: string;
  data: string;
  type: 'image' | 'doc';
  selected: boolean;
  analysis?: AssetAnalysis;
}

export async function initializeBrandKit(
  description: string,
  context?: { logo?: string, colors?: string, tone?: string }
): Promise<{ guidelines: BrandGuidelines, assets: Asset[] }> {
  // 1. Generate Guidelines
  const guidelines = await generateBrandIdentity(description, context);
  
  const ai = getAI();
  const assets: Asset[] = [];

  // 2. Generate Image Assets (1)
  // We'll generate a prompt first using search grounding
  const imagePromptsResponse = await withRetry(() => ai.models.generateContent({
    model: 'gemini-flash-latest',
    contents: `Based on the brand identity for "${guidelines.name}" (${guidelines.industry}), generate a single high-impact hero image prompt for brand assets.
    The brand tone is ${guidelines.tone}.
    Pillars: ${guidelines.pillars.join(', ')}.
    
    Use Google Search to find relevant visual trends and industry-specific imagery for this kind of brand.
    
    Return a JSON array of 1 object with:
    - name: A short descriptive name for the asset (e.g., "Hero Brand Visual")
    - prompt: A detailed, high-quality image generation prompt.
    
    Return ONLY the JSON array.`,
    config: {
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            name: { type: Type.STRING },
            prompt: { type: Type.STRING }
          },
          required: ["name", "prompt"]
        }
      },
      tools: [{ googleSearch: {} }]
    }
  }));

  const imagePrompts = parseJSON(imagePromptsResponse.text);

  // Generate images in parallel
  const imageGenerations = imagePrompts.map(async (ip: any) => {
    try {
      const res = await generateImage(ip.prompt, guidelines);
      return {
        id: Math.random().toString(36).substring(7),
        name: `${ip.name}.jpg`,
        data: res.url,
        type: 'image' as const,
        selected: false
      };
    } catch (e) {
      console.error("Failed to generate brand kit image:", e);
      return null;
    }
  });

  const generatedImages = (await Promise.all(imageGenerations)).filter(img => img !== null) as Asset[];
  assets.push(...generatedImages);

  // 3. Generate Document Assets (1-2)
  const docPromptsResponse = await withRetry(() => ai.models.generateContent({
    model: 'gemini-flash-latest',
    contents: `Based on the brand identity for "${guidelines.name}" (${guidelines.industry}), generate 2 essential brand documents.
    1. A "Brand Manifesto" that captures the soul and mission of the brand.
    2. A "Market Context & Strategy" document that outlines the brand's position in the current market.
    
    FORMATTING: Use clear Markdown hierarchy (# Title, ## Section, ### Subsection).
    
    Use Google Search to ground the strategy in real-world market data and trends for the ${guidelines.industry} industry.
    
    Return a JSON array of 2 objects, each with:
    - name: The document title (e.g., "Brand Manifesto")
    - content: The full markdown content of the document.
    
    Return ONLY the JSON array.`,
    config: {
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            name: { type: Type.STRING },
            content: { type: Type.STRING }
          },
          required: ["name", "content"]
        }
      },
      tools: [{ googleSearch: {} }]
    }
  }));

  const docPrompts = parseJSON(docPromptsResponse.text);
  docPrompts.forEach((dp: any) => {
    assets.push({
      id: Math.random().toString(36).substring(7),
      name: `${dp.name}.md`,
      data: dp.content,
      type: 'doc',
      selected: false
    });
  });

  return { guidelines, assets };
}

export async function generateBrandIdentity(
  description: string,
  context?: { logo?: string, colors?: string, tone?: string }
): Promise<BrandGuidelines> {
  const ai = getAI();
  
  let prompt = `You are a Brand Identity Expert. Based on this brand description/name: "${description}", generate a comprehensive brand identity.

STRICT RULES:
1. Return ONLY a valid JSON object.
2. Do NOT include any conversational text, thinking process, or internal monologue inside the JSON values.
3. Keep all string values concise and professional.
4. Ensure the JSON is perfectly formatted and parseable.`;
  
  if (context?.colors) {
    prompt += `\n\nIMPORTANT: The user has provided specific brand colors: ${context.colors}. You MUST incorporate these colors into the generated identity.`;
  }
  
  if (context?.tone) {
    prompt += `\n\nIMPORTANT: The user has provided a specific brand tone: "${context.tone}". You MUST align the generated identity with this tone.`;
  }

  prompt += `\n\nReturn a JSON object with this exact structure:
    {
      "name": "Brand Name",
      "industry": "Industry",
      "tone": "Brand Tone (e.g., Professional, Playful, Minimalist)",
      "pillars": ["3-4 core brand pillars"],
      "colors": ["#HEXCODE1", "#HEXCODE2"], // Generate exactly 2 to 4 core brand hex colors. Do not generate more than 4.
      "typography": {
        "primary": "Font for headings",
        "secondary": "Font for body"
      }
    }`;

  const parts: any[] = [{ text: prompt }];

  if (context?.logo) {
    const supportedLogo = await getSupportedLogoData(context.logo);
    if (supportedLogo) {
      parts.push({
        inlineData: {
          mimeType: supportedLogo.mimeType,
          data: supportedLogo.data
        }
      });
      parts[0].text += "\n\nI have also attached the brand's logo image. Analyze it to inform the color palette and overall aesthetic.";
    }
  }

  const response = await withRetry(() => ai.models.generateContent({
    model: 'gemini-flash-latest',
    contents: { parts },
    config: {
      systemInstruction: "You are a Brand Identity Expert. Your task is to generate a concise, professional brand identity in JSON format. You MUST NOT include any internal monologue, thinking process, or conversational text. Return ONLY the JSON object. Keep all values extremely concise and avoid any repetitive or nonsensical strings.",
      maxOutputTokens: 4096,
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
          industry: { type: Type.STRING },
          tone: { type: Type.STRING },
          pillars: { type: Type.ARRAY, items: { type: Type.STRING } },
          colors: { 
            type: Type.ARRAY, 
            maxItems: 4,
            items: { type: Type.STRING } 
          },
          logoDescription: { 
            type: Type.STRING,
            description: "A detailed description of the brand's visual mark/logo, including its symbolic meaning and geometric structure."
          },
          typography: {
            type: Type.OBJECT,
            properties: {
              primary: { type: Type.STRING },
              secondary: { type: Type.STRING }
            }
          }
        },
        required: ["name", "industry", "tone", "pillars", "colors", "typography", "logoDescription"]
      },
      tools: [{ googleSearch: {} }]
    }
  }));

  const guidelines = parseJSON(response.text);

  if (context?.logo) {
    guidelines.logo = context.logo;
  } else {
    try {
      // 1. Try to find an existing logo using Google Search grounding
      const searchResponse = await withRetry(() => ai.models.generateContent({
        model: 'gemini-flash-latest',
        contents: `Find the official logo URL or a high-quality public image URL for the brand "${guidelines.name}" (${guidelines.industry}). 
        The brand might already have a website or established online presence.
        
        Return a JSON object with:
        - found: boolean (true if a specific, high-confidence URL was found)
        - url: string (the direct image URL if found, otherwise null)
        - source: string (where you found it)
        
        Return ONLY the JSON object.`,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              found: { type: Type.BOOLEAN },
              url: { type: Type.STRING, nullable: true },
              source: { type: Type.STRING, nullable: true }
            },
            required: ["found", "url"]
          },
          tools: [{ googleSearch: {} }]
        }
      }));

      const searchResult = parseJSON(searchResponse.text);

      if (searchResult.found && searchResult.url) {
        // We found a logo! We'll use it.
        // Note: In a real browser environment, we might need to proxy this to avoid CORS
        // but for now we'll store the URL.
        guidelines.logo = searchResult.url;
      } else {
        // 2. Fallback: Generate a logo using the fastest available image model
        const logoResponse = await withRetry(() => ai.models.generateContent({
          model: 'gemini-2.5-flash-image', 
          contents: {
            parts: [
              {
                text: `Create an iconic, world-class professional logo for a brand named "${guidelines.name}".
                Industry: ${guidelines.industry}. 
                Tone: ${guidelines.tone}. 
                Brand Pillars: ${guidelines.pillars.join(', ')}.
                
                DESIGN REQUIREMENTS:
                - Style: Minimalist, geometric, and timeless.
                - Composition: A clean, high-contrast silhouette.
                - Colors: Primarily use ${guidelines.colors[0]} and ${guidelines.colors[1] || 'black'}.
                - Background: Solid, pure white background (#FFFFFF).
                - Format: Vector-style art with sharp edges.`,
              },
            ],
          },
          config: {
            imageConfig: {
              aspectRatio: "1:1"
            }
          }
        }));

        for (const part of logoResponse.candidates?.[0]?.content?.parts || []) {
          if (part.inlineData) {
            guidelines.logo = `data:${part.inlineData.mimeType};base64,${part.inlineData.data}`;
            break;
          }
        }
      }
    } catch (e) {
      console.error("Failed to discover or generate logo:", e);
    }
  }

  return guidelines;
}

async function appendAssetsToParts(parts: any[], assets?: any[]) {
  if (assets && assets.length > 0) {
    const analyses = assets.filter(a => a.analysis).map(a => a.analysis);
    if (analyses.length > 0) {
      parts[0].text += `\n\nVISUAL THEME & TONE GUIDELINES (Extracted from Assets):
      - Themes: ${[...new Set(analyses.map(a => a.theme))].join(', ')}
      - Tones: ${[...new Set(analyses.map(a => a.tone))].join(', ')}
      - Moods: ${[...new Set(analyses.map(a => a.mood))].join(', ')}
      - Styles: ${[...new Set(analyses.map(a => a.style))].join(', ')}
      - Prominent Colors: ${[...new Set(analyses.flatMap(a => a.colors))].join(', ')}
      
      Please strictly adhere to these visual guidelines to ensure consistency across all brand creatives.`;
    }

    const images = assets.filter(a => a.type === 'image');
    const docs = assets.filter(a => a.type === 'doc');

    if (images.length > 0 || docs.length > 0) {
      parts[0].text += `\n\nADDITIONAL BRAND ASSETS: The user has provided ${images.length} images and ${docs.length} documents as context.`;
      
      if (docs.length > 0) {
        parts[0].text += `\n\nBRAND DOCUMENTS:`;
        docs.forEach(doc => {
          parts[0].text += `\n--- DOCUMENT: ${doc.name} ---\n${doc.data}\n--- END DOCUMENT ---`;
        });
      }
    }

    for (const asset of images) {
      const supportedAsset = await getSupportedLogoData(asset.data);
      if (supportedAsset) {
        parts.push({
          inlineData: {
            mimeType: supportedAsset.mimeType,
            data: supportedAsset.data
          }
        });
      }
    }
  }
}

export async function generateCreative(gem: Gem, prompt: string, config?: { 
  aspectRatio?: string; 
  guidelines?: BrandGuidelines; 
  model?: string;
  logicModel?: string;
  videoDuration?: string;
  videoShotType?: string;
  imageStyle?: string;
  assets?: any[];
}) {
  const guidelinesContext = config?.guidelines ? `
    Current Brand Guidelines for ${config.guidelines.name} (${config.guidelines.industry}):
    - Tone: ${config.guidelines.tone}
    - Pillars: ${config.guidelines.pillars.join(', ')}
    - Primary Colors: ${config.guidelines.colors.join(', ')}
    - Typography: ${config.guidelines.typography.primary} (Headings), ${config.guidelines.typography.secondary} (Body)
  ` : '';

  if (gem.type === 'image') {
    const styleInstruction = config?.imageStyle ? `\n\nVisual Style: ${config.imageStyle}` : '';
    const parts: any[] = [{ text: `${gem.systemInstruction}\n${guidelinesContext}${styleInstruction}\n\nPrompt: ${prompt}` }];
    
    await appendAssetsToParts(parts, config?.assets);
    if (config?.guidelines?.logo) {
      const supportedLogo = await getSupportedLogoData(config.guidelines.logo);
      if (supportedLogo) {
        parts.push({
          inlineData: {
            mimeType: supportedLogo.mimeType,
            data: supportedLogo.data
          }
        });
        parts[0].text += "\n\nIMPORTANT: Use the provided logo image as the definitive brand mark. Incorporate it into the creative EXACTLY ONCE. The logo MUST be a clean, transparent overlay with NO background box, border, or container. It should blend naturally into the scene as if it were part of the environment or a high-end watermark. ABSOLUTELY NO grey, white, or colored background squares around the logo. DO NOT generate any other text or logos.";
      }
    }

    const ai = getAI();
    const modelId = config?.model || 'gemini-2.5-flash-image';
    const isImagen = modelId.startsWith('imagen-');
    const isPollinations = modelId.startsWith('pollinations-');

    if (isPollinations) {
      const encodedPrompt = encodeURIComponent(`${prompt} ${config?.guidelines?.name || ''} professional corporate high-quality aesthetic`);
      const seed = Math.floor(Math.random() * 1000000);
      let width = 1024, height = 1024;
      
      if (config?.aspectRatio === '16:9') { width = 1280; height = 720; }
      else if (config?.aspectRatio === '9:16') { width = 720; height = 1280; }
      else if (config?.aspectRatio === '4:3') { width = 1024; height = 768; }

      return {
        type: 'image',
        data: `https://pollinations.ai/p/${encodedPrompt}?width=${width}&height=${height}&seed=${seed}&model=flux&nologo=true`
      };
    }

    if (isImagen) {
      const response = await withRetry(() => ai.models.generateImages({
        model: modelId,
        prompt: `${gem.systemInstruction}\n${guidelinesContext}\n\nPrompt: ${prompt}\n\nIMPORTANT: The image MUST be clean and professional. ABSOLUTELY NO text, labels, or boxy borders around the brand elements.`,
        config: {
          numberOfImages: 1,
          aspectRatio: (config?.aspectRatio as any) || "1:1",
          outputMimeType: 'image/jpeg'
        }
      }));

      if (response.generatedImages?.[0]?.image?.imageBytes) {
        return {
          type: 'image',
          data: `data:image/jpeg;base64,${response.generatedImages[0].image.imageBytes}`
        };
      }
      throw new Error("No image generated by Imagen");
    }

    const supportsSearch = modelId === 'gemini-3-pro-image-preview';
    const supportsImageSize = supportsSearch;
    
    const imageConfig: any = {
      aspectRatio: (config?.aspectRatio as any) || "1:1"
    };
    if (supportsImageSize) {
      imageConfig.imageSize = "1K";
    }

    const tools: any[] = [];
    if (supportsSearch) {
      tools.push({ googleSearch: {} });
    }
    
    const response = await withRetry(() => ai.models.generateContent({
      model: modelId,
      contents: { parts },
      config: {
        imageConfig,
        tools: tools.length > 0 ? tools : undefined,
      }
    }));
    
    const imagePart = response.candidates?.[0]?.content?.parts.find(p => p.inlineData);
    if (imagePart?.inlineData) {
      return { 
        type: 'image', 
        data: `data:image/png;base64,${imagePart.inlineData.data}`,
        groundingMetadata: response.candidates?.[0]?.groundingMetadata
      };
    }
    throw new Error("No image generated");
  } 
  
  if (gem.type === 'campaign') {
    const ai = getAI();
    const logicModelId = 'gemini-flash-latest';
    const imageModelId = config?.model || 'gemini-2.5-flash-image';
    const parts: any[] = [{ text: `${gem.systemInstruction}\n${guidelinesContext}\n\nPrompt: ${prompt}` }];
    
    await appendAssetsToParts(parts);

    const response = await withRetry(() => ai.models.generateContent({
      model: logicModelId,
      contents: { parts },
      config: {
        systemInstruction: `${gem.systemInstruction}\n\nSTRICT RULES: Your task is to generate a concise, professional marketing campaign in JSON format. \nCRITICAL: You MUST use explicit newline characters (\\n\\n) before and after every markdown heading and paragraph to ensure it formats properly.\nYou MUST NOT include any internal monologue, thinking process, or conversational text. Return ONLY the JSON object. Keep all values extremely concise and avoid any repetitive or nonsensical strings.`,
        maxOutputTokens: 8192,
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            copy: { type: Type.STRING },
            imagePrompts: { 
              type: Type.ARRAY,
              items: { type: Type.STRING }
            }
          },
          required: ["copy", "imagePrompts"]
        },
        tools: [{ googleSearch: {} }]
      }
    }));

    const result = parseJSON(response.text);
    if (result.copy) {
      result.copy = result.copy.replace(/([^\n])\s*(#{1,6})\s+/g, '$1\n\n$2 ');
    }
    
    if (!result.imagePrompts || !Array.isArray(result.imagePrompts)) {
      throw new Error("Failed to generate image prompts for campaign.");
    }

    const imagePromises = result.imagePrompts.slice(0, 3).map(async (imgPrompt: string) => {
      try {
        const imageResult = await generateImage(imgPrompt, config?.guidelines, "16:9", imageModelId, config?.assets);
        return imageResult.url;
      } catch (e) {
        console.error("Failed to generate one of the campaign images:", e);
      }
      return null;
    });

    const images = await Promise.all(imagePromises);

    return {
      type: 'campaign',
      data: {
        copy: result.copy,
        images: images.filter(Boolean)
      },
      groundingMetadata: response.candidates?.[0]?.groundingMetadata
    };
  }
  
  if (gem.type === 'text') {
    const ai = getAI();
    const modelId = config?.model || 'gemini-flash-latest';
    const parts: any[] = [{ text: `${gem.systemInstruction}\n${guidelinesContext}\n\nPrompt: ${prompt}` }];
    
    if (config?.guidelines?.logo) {
      const supportedLogo = await getSupportedLogoData(config.guidelines.logo);
      if (supportedLogo) {
        parts.push({
          inlineData: {
            mimeType: supportedLogo.mimeType,
            data: supportedLogo.data
          }
        });
        parts[0].text += "\n\nIMPORTANT: Use the provided logo image as the definitive brand mark. In your generated SVG, represent this logo accurately using SVG paths/shapes or include a clear placeholder for it. Ensure it is well-positioned and blends with the brand aesthetics. Place it as a clear, well-positioned element with a transparent background—DO NOT place it inside a box, label, or rounded rectangle.";
      }
    }

    await appendAssetsToParts(parts, config?.assets);

    const response = await withRetry(() => ai.models.generateContent({
      model: modelId,
      contents: { parts },
      config: {
        systemInstruction: `${gem.systemInstruction}\n\nSTRICT RULES: Your task is to generate a concise, professional brand narrative in JSON format. Use clear Markdown hierarchy (# Heading, ## Subheading, ### Specifics). \nCRITICAL: You MUST use explicit newline characters (\\n\\n) before and after every markdown heading and paragraph to ensure it formats properly.\nYou MUST NOT include any internal monologue, thinking process, or conversational text. Return ONLY the JSON object. Keep all values extremely concise and avoid any repetitive or nonsensical strings.`,
        maxOutputTokens: 2048,
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            copy: { type: Type.STRING }
          },
          required: ["copy"]
        },
        tools: [{ googleSearch: {} }]
      }
    }));

    try {
      const result = parseJSON(response.text);
      if (result.copy) {
        result.copy = result.copy.replace(/([^\n])\s*(#{1,6})\s+/g, '$1\n\n$2 ');
      }
      return { 
        type: 'text', 
        data: result.copy,
        groundingMetadata: response.candidates?.[0]?.groundingMetadata 
      };
    } catch (e) {
      console.error("Failed to parse narrative JSON:", e);
      return { 
        type: 'text', 
        data: response.text, 
        groundingMetadata: response.candidates?.[0]?.groundingMetadata 
      };
    }
  }

  if (gem.type === 'video') {
    // Veo implementation
    const ai = getAI();
    const modelId = config?.model || 'veo-3.1-fast-generate-preview';
    const logicModelId = config?.logicModel || 'gemini-flash-latest';
    
    // Step 1: Generate the detailed video concept
    const shotTypeInstruction = config?.videoShotType ? `\nShot Type: ${config.videoShotType}` : '';
    
    const parts: any[] = [{ text: `You are a Creative Director for Video Production.
      The user wants a video promo for their brand: ${config?.guidelines?.name}.
      Veo models generate high-quality videos.
      We need to make this visual COUNT by being subtle, elegant, and highly impactful.
      ${shotTypeInstruction}
      
      Create a highly detailed visual prompt for the Veo video model. Focus on clean cinematography, hyper-realistic 3D product shots, sophisticated lighting, and smooth camera movements.
      CRITICAL: Avoid cluttered, chaotic, or over-the-top VFX. Keep the composition minimal, premium, and focused entirely on the product's essence. Less is more.
      CRITICAL: The visual prompt MUST describe the brand logo appearing naturally on the product packaging. Do NOT describe it as a floating overlay if it's already on the product. Avoid visual redundancy. The logo MUST be a clean, transparent overlay with NO background box, border, or container. It should blend naturally into the scene as if it were part of the environment or a high-end watermark. ABSOLUTELY NO grey, white, or colored background squares around the logo.
      Also provide a 1-line voice-over (VO) and a music style recommendation that fits this video.
      
      ${guidelinesContext}
      
      User Prompt: ${prompt}
      
      Return a JSON object with the following structure:
      {
        "visualPrompt": "The highly detailed prompt to feed to the Veo model (max 800 chars)",
        "voiceOver": "A short, punchy 1-line voice over",
        "musicStyle": "Description of the music style (e.g., 'Subtle acoustic, elegant ambient')",
        "cinematographyNotes": "Brief notes on the camera work, lighting, and subtle VFX"
      }` }];

    await appendAssetsToParts(parts, config?.assets);

    const conceptResponse = await withRetry(() => ai.models.generateContent({
      model: logicModelId,
      contents: { parts },
      config: {
        systemInstruction: `${gem.systemInstruction}\n\nSTRICT RULES: Your task is to generate a concise, professional video concept in JSON format. You MUST NOT include any internal monologue, thinking process, or conversational text. Return ONLY the JSON object. Keep all values extremely concise and avoid any repetitive or nonsensical strings.`,
        maxOutputTokens: 4096,
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            visualPrompt: { type: Type.STRING },
            voiceOver: { type: Type.STRING },
            musicStyle: { type: Type.STRING },
            cinematographyNotes: { type: Type.STRING }
          },
          required: ["visualPrompt", "voiceOver", "musicStyle", "cinematographyNotes"]
        },
        tools: [{ googleSearch: {} }]
      }
    }));

    let concept;
    try {
      concept = parseJSON(conceptResponse.text);
    } catch (e) {
      console.error("Failed to parse video concept:", e);
      concept = {
        visualPrompt: prompt,
        voiceOver: "",
        musicStyle: "",
        cinematographyNotes: ""
      };
    }

    // Step 2: Call Veo with the detailed visual prompt
    let operation = await withRetry(() => ai.models.generateVideos({
      model: modelId,
      prompt: concept.visualPrompt,
      config: {
        numberOfVideos: 1,
        resolution: modelId === 'veo-3.1-lite-generate-preview' ? '720p' : '1080p',
        aspectRatio: (config?.aspectRatio as any) || '16:9'
      }
    }));

    return { type: 'video_op', operationId: operation.name, operation, concept };
  }

  if (gem.type === 'slideshow') {
    const ai = getAI();
    const logicModelId = 'gemini-flash-latest';
    const parts: any[] = [{ text: `Generate a single professional corporate presentation slide based on this prompt: ${prompt}.
      ${guidelinesContext}
      Use Google Search to find real facts, figures, and details relevant to the brand.
      Provide:
      - title: A short, punchy heading.
      - content: 2-3 bullet points.
      - imagePrompt: A detailed prompt to generate a corporate background image for this slide.
      Return as a JSON object.` }];

    if (config?.guidelines?.logo) {
      const supportedLogo = await getSupportedLogoData(config.guidelines.logo);
      if (supportedLogo) {
        parts.push({
          inlineData: {
            mimeType: supportedLogo.mimeType,
            data: supportedLogo.data
          }
        });
        parts[0].text += "\n\nIMPORTANT: Use the provided logo image as the definitive brand mark. Ensure it is integrated into the presentation design conceptually. The logo MUST be a clean, transparent overlay with NO background box, border, or container. It should be well-positioned and blend seamlessly—ABSOLUTELY NO grey, white, or colored background squares around the logo.";
      }
    }

    await appendAssetsToParts(parts, config?.assets);

    const response = await withRetry(() => ai.models.generateContent({
      model: logicModelId,
      contents: { parts },
      config: {
        systemInstruction: `${gem.systemInstruction}\n\nSTRICT RULES: Your task is to generate a concise, professional presentation slide in JSON format. You MUST NOT include any internal monologue, thinking process, or conversational text. Return ONLY the JSON object. Keep all values extremely concise and avoid any repetitive or nonsensical strings.`,
        maxOutputTokens: 4096,
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            content: { type: Type.ARRAY, items: { type: Type.STRING } },
            imagePrompt: { type: Type.STRING }
          },
          required: ["title", "content", "imagePrompt"]
        },
        tools: [{ googleSearch: {} }]
      }
    }));

    try {
      const slide = parseJSON(response.text);
      return { 
        type: 'slideshow', 
        data: [slide], // Return as an array with one item for compatibility
        groundingMetadata: response.candidates?.[0]?.groundingMetadata 
      };
    } catch (e) {
      console.error("Failed to parse slideshow:", e);
      throw new Error("Failed to generate slide structure.");
    }
  }

  if (gem.type === 'audio') {
    const ai = getAI();
    const logicModelId = 'gemini-flash-latest';
    const scriptResponse = await withRetry(() => ai.models.generateContent({
      model: logicModelId,
      contents: `Generate a script or lyrics for ${gem.name} based on this prompt: ${prompt}. ${guidelinesContext}. Keep it concise and suitable for the requested duration. Return ONLY the script text without any formatting or stage directions.`,
    }));
    const script = scriptResponse.text?.trim() || "Hello, this is a generated audio track.";
    
    const audioData = await generateTTS(script, 'Kore', 'Professional');
    
    return {
      type: 'audio',
      data: audioData,
      script: script
    };
  }

  if (gem.type === 'storyline') {
    const ai = getAI();
    const logicModelId = 'gemini-flash-latest';
    const parts: any[] = [{ text: `Generate a 6-8 image progressive storyline based on this prompt: ${prompt}.
      ${guidelinesContext}
      Provide a storyTitle and a list of scenes, each with a chapterTitle, narrative, and a detailed imagePrompt.
      Return as a JSON object.` }];

    const response = await withRetry(() => ai.models.generateContent({
      model: logicModelId,
      contents: { parts },
      config: {
        systemInstruction: `${gem.systemInstruction}\n\nSTRICT RULES: Your task is to generate a concise, professional storyline in JSON format. You MUST NOT include any internal monologue, thinking process, or conversational text. Return ONLY the JSON object.`,
        maxOutputTokens: 8192,
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            storyTitle: { type: Type.STRING },
            scenes: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  chapterTitle: { type: Type.STRING },
                  narrative: { type: Type.STRING },
                  imagePrompt: { type: Type.STRING }
                },
                required: ["chapterTitle", "narrative", "imagePrompt"]
              }
            }
          },
          required: ["storyTitle", "scenes"]
        },
        tools: [{ googleSearch: {} }]
      }
    }));

    try {
      const storyline = parseJSON(response.text);
      if (storyline.scenes && Array.isArray(storyline.scenes)) {
        storyline.scenes.forEach((scene: any) => {
          if (scene.narrative) {
            scene.narrative = scene.narrative.replace(/([^\n])\s*(#{1,6})\s+/g, '$1\n\n$2 ');
          }
        });
      }
      return { 
        type: 'storyline', 
        data: storyline,
        groundingMetadata: response.candidates?.[0]?.groundingMetadata 
      };
    } catch (e) {
      console.error("Failed to parse storyline:", e);
      throw new Error("Failed to generate storyline structure.");
    }
  }
}

export async function generateImage(prompt: string, guidelines?: BrandGuidelines, aspectRatio: string = "16:9", model?: string, assets?: any[]) {
  const guidelinesContext = guidelines ? `
    Current Brand Guidelines for ${guidelines.name}:
    - Pillars: ${guidelines.pillars.join(', ')}
    - Primary Colors: ${guidelines.colors.join(', ')}
    - Typography: ${guidelines.typography.primary} (Headings), ${guidelines.typography.secondary} (Body)
  ` : '';

  const parts: any[] = [{ text: `You are a Lead Visual Designer. Create a high-quality, professional corporate background image.\n${guidelinesContext}\n\nPrompt: ${prompt}` }];
  
  if (guidelines?.logo) {
    const supportedLogo = await getSupportedLogoData(guidelines.logo);
    if (supportedLogo) {
      parts.push({
        inlineData: {
          mimeType: supportedLogo.mimeType,
          data: supportedLogo.data
        }
      });
      parts[0].text += "\n\nIMPORTANT: Use the provided logo image as the definitive brand mark. Incorporate it into the creative EXACTLY ONCE. The logo MUST be a clean, transparent overlay with NO background box, border, or container. It should blend naturally into the scene as if it were part of the environment or a high-end watermark. ABSOLUTELY NO grey, white, or colored background squares around the logo.";
    }
  }

  await appendAssetsToParts(parts, assets);

  const ai = getAI();
  const modelId = model || 'gemini-2.5-flash-image';
  const isImagen = modelId.startsWith('imagen-');
  const isPollinations = modelId.startsWith('pollinations-');

  if (isPollinations) {
    const encodedPrompt = encodeURIComponent(`${prompt} ${guidelines?.name || ''} professional corporate high-quality aesthetic`);
    const seed = Math.floor(Math.random() * 1000000);
    let width = 1024, height = 1024;
    
    if (aspectRatio === '16:9') { width = 1280; height = 720; }
    else if (aspectRatio === '9:16') { width = 720; height = 1280; }
    else if (aspectRatio === '4:3') { width = 1024; height = 768; }

    return {
      url: `https://pollinations.ai/p/${encodedPrompt}?width=${width}&height=${height}&seed=${seed}&model=flux&nologo=true`
    };
  }

  if (isImagen) {
    const response = await withRetry(() => ai.models.generateImages({
      model: modelId,
      prompt: `You are a Lead Visual Designer. Create a high-quality, professional corporate background image.\n${guidelinesContext}\n\nPrompt: ${prompt}\n\nIMPORTANT: The image MUST be clean and professional. ABSOLUTELY NO text, labels, or boxy borders around the brand elements.`,
      config: {
        numberOfImages: 1,
        aspectRatio: (aspectRatio as any) || "16:9",
        outputMimeType: 'image/jpeg'
      }
    }));

    if (response.generatedImages?.[0]?.image?.imageBytes) {
      return {
        url: `data:image/jpeg;base64,${response.generatedImages[0].image.imageBytes}`
      };
    }
    throw new Error("No image generated by Imagen");
  }

  const supportsSearch = modelId === 'gemini-3-pro-image-preview' || modelId === 'gemini-3.1-flash-image-preview';
  const supportsImageSize = supportsSearch;
  const supportsImageSearch = modelId === 'gemini-3.1-flash-image-preview';
  
  const imageConfig: any = {
    aspectRatio: (aspectRatio as any) || "16:9"
  };
  if (supportsImageSize) {
    imageConfig.imageSize = "1K";
  }

  const tools: any[] = [];
  if (supportsSearch) {
    tools.push({
      googleSearch: {
        searchTypes: supportsImageSearch ? {
          webSearch: {},
          imageSearch: {}
        } : undefined
      }
    });
  }

  const response = await withRetry(() => ai.models.generateContent({
    model: modelId,
    contents: { parts },
    config: {
      imageConfig,
      tools: tools.length > 0 ? tools : undefined,
    }
  }));
  
  const imagePart = response.candidates?.[0]?.content?.parts.find(p => p.inlineData);
  if (imagePart?.inlineData) {
    return { 
      url: `data:image/png;base64,${imagePart.inlineData.data}`,
      groundingMetadata: response.candidates?.[0]?.groundingMetadata
    };
  }
  throw new Error("No image generated");
}

function pcmToWav(base64Pcm: string, sampleRate: number = 24000): string {
  const binaryString = atob(base64Pcm);
  const len = binaryString.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }

  const wavHeader = new ArrayBuffer(44);
  const view = new DataView(wavHeader);

  // RIFF identifier
  view.setUint32(0, 0x52494646, false); // "RIFF"
  // file length
  view.setUint32(4, 36 + len, true);
  // RIFF type
  view.setUint32(8, 0x57415645, false); // "WAVE"
  // format chunk identifier
  view.setUint32(12, 0x666d7420, false); // "fmt "
  // format chunk length
  view.setUint32(16, 16, true);
  // sample format (raw)
  view.setUint16(20, 1, true);
  // channel count
  view.setUint16(22, 1, true);
  // sample rate
  view.setUint32(24, sampleRate, true);
  // byte rate (sample rate * block align)
  view.setUint32(28, sampleRate * 2, true);
  // block align (channel count * bytes per sample)
  view.setUint16(32, 2, true);
  // bits per sample
  view.setUint16(34, 16, true);
  // data chunk identifier
  view.setUint32(36, 0x64617461, false); // "data"
  // data chunk length
  view.setUint32(40, len, true);

  const blob = new Blob([wavHeader, bytes], { type: 'audio/wav' });
  return URL.createObjectURL(blob);
}

export async function generateTTS(text: string, voice: string = 'Kore', emotion: string = 'Professional') {
  const ai = getAI();
  const response = await withRetry(() => ai.models.generateContent({
    model: "gemini-2.5-flash-preview-tts",
    contents: [{ parts: [{ text: `Say in a natural, ${emotion} accent: ${text}` }] }],
    config: {
      responseModalities: [Modality.AUDIO],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: { voiceName: voice as any },
        },
      },
    },
  }));

  const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
  if (base64Audio) {
    return pcmToWav(base64Audio);
  }
  throw new Error("Failed to generate audio");
}

export async function pollVideo(operation: any) {
  const ai = getAI();
  return await withRetry(() => ai.operations.getVideosOperation({ operation }));
}
