import { ThinkingLevel, Type } from "@google/genai";
import { getAdminDb } from "./convexAdmin.ts";
import {
  callAiText,
  getAiProvidersStatus,
  getGeminiServerClient,
  sanitizeGeminiModel,
} from "./aiProviderEngine.ts";

function getChatbotDb(env?: Record<string, any>) {
  return getAdminDb(env);
}

// Tool Definitions for Google SDK
export const chatbotTools = [
  {
    functionDeclarations: [
      {
        name: "search_tours",
        description:
          "Search for tours by keyword or category. Use this to find tours the user might be interested in.",
        parameters: {
          type: Type.OBJECT,
          properties: {
            searchTerm: {
              type: Type.STRING,
              description: "The term to search for (e.g. 'volcano', 'beach', 'ubud', 'sunrise')",
            },
          },
          required: ["searchTerm"],
        },
      },
      {
        name: "get_tour_details",
        description:
          "Get full details for a specific tour including price, description, multiple packages with tiered pricing (prices that change based on number of participants), and direct link.",
        parameters: {
          type: Type.OBJECT,
          properties: {
            tourId: {
              type: Type.STRING,
              description: "The ID of the tour to fetch details for.",
            },
          },
          required: ["tourId"],
        },
      },
      {
        name: "check_availability",
        description: "Check if a tour is available on a specific date.",
        parameters: {
          type: Type.OBJECT,
          properties: {
            tourId: {
              type: Type.STRING,
              description: "The ID of the tour.",
            },
            date: {
              type: Type.STRING,
              description: "The date in YYYY-MM-DD format.",
            },
          },
          required: ["tourId", "date"],
        },
      },
      {
        name: "check_booking_status",
        description: "Check the current status and details of a tour booking.",
        parameters: {
          type: Type.OBJECT,
          properties: {
            bookingId: {
              type: Type.STRING,
              description: "The unique booking reference ID (e.g. #ABC12345).",
            },
            email: {
              type: Type.STRING,
              description: "The email address used for the booking.",
            },
          },
          required: ["bookingId", "email"],
        },
      },
    ],
  },
];

const getToolImplementations = (env?: Record<string, any>) => {
  const adminDb = getChatbotDb(env);
  return {
    search_tours: async ({ searchTerm }: { searchTerm: string }) => {
      let snap = await adminDb
        .collection("tours")
        .where("status", "in", ["published", "active"])
        .limit(40)
        .get();

      if (snap.empty) {
        snap = await adminDb.collection("tours").limit(40).get();
      }

      const all = snap.docs.map((d: any) => ({ id: d.id, ...d.data() }));
      const needle = String(searchTerm || "").trim().toLowerCase();
      const filtered = needle
        ? all.filter((t: any) => {
            const haystack = [
              t.title,
              t.description,
              t.location,
              t.category,
              Array.isArray(t.highlights) ? t.highlights.join(" ") : "",
            ]
              .map((v) => String(v || "").toLowerCase())
              .join(" ");
            return haystack.includes(needle);
          })
        : all;

      const results = (filtered.length > 0 ? filtered : all).slice(0, 8);
      return results.map((t: any) => {
        const lowestPrice =
          Number(t.regularPrice || 0) > 0
            ? Number(t.regularPrice)
            : Number(t.packages?.[0]?.tiers?.[0]?.adultPrice || 0) || null;
        return {
          id: t.id,
          title: String(t.title || "Bali Tour"),
          price: lowestPrice,
          duration: String(t.duration || "Full day"),
          location: String(t.location || "Bali"),
          slug: String(t.slug || t.id),
        };
      });
    },
    get_tour_details: async ({ tourId }: { tourId: string }) => {
      const snap = await adminDb.collection("tours").doc(String(tourId || "")).get();
      if (!snap.exists) return { error: "Tour not found" };

      const t = { id: snap.id, ...snap.data() };
      return {
        id: t.id,
        title: String(t.title || ""),
        description: String(t.description || "").slice(0, 600),
        price: t.regularPrice,
        packages: Array.isArray(t.packages)
          ? t.packages.map((p: any) => ({
              name: p.name,
              tiers: p.tiers,
            }))
          : [],
        bookingLink: `/tour/${t.slug || t.id}`,
        highlights: Array.isArray(t.highlights) ? t.highlights.slice(0, 6) : [],
        itinerary: Array.isArray(t.itinerary)
          ? t.itinerary.slice(0, 8).map((i: any) => ({ day: i.day, title: i.title }))
          : [],
      };
    },
    check_availability: async ({ tourId, date }: { tourId: string; date: string }) => {
      const inventoryId = `${tourId}_${date}_daily`;
      const invSnap = await adminDb.collection("inventory").doc(inventoryId).get();

      if (invSnap.exists) {
        const data = invSnap.data() || {};
        const maxCapacity = Number(data.maxCapacity || 20);
        const bookedCount = Number(data.bookedCount || 0);
        const left = Math.max(0, maxCapacity - bookedCount);
        return {
          available: left > 0,
          remainingSlots: left,
          maxCapacity,
        };
      }

      const tourSnap = await adminDb.collection("tours").doc(String(tourId || "")).get();
      if (!tourSnap.exists) return { error: "Tour not found" };

      const tour = tourSnap.data() || {};
      return {
        available: true,
        message: "Likely available, please check selection on the tour page.",
        maxCapacity: tour.maxCapacity || 20,
      };
    },
    check_booking_status: async ({ bookingId, email }: { bookingId: string; email: string }) => {
      const cleanId = String(bookingId || "").replace(/^#/, "").trim();
      const normalizedEmail = String(email || "").trim().toLowerCase();
      const genericLookupError = {
        error: "We could not find a matching booking for that reference ID and email address. Please double-check both and try again.",
      };
      if (!cleanId || !normalizedEmail) {
        return genericLookupError;
      }
      const snap = await adminDb.collection("bookings").doc(cleanId).get();

      if (!snap.exists) {
        return genericLookupError;
      }

      const b = snap.data() || {};
      const recordEmail = String(b.customerData?.email || b.customerEmail || "").trim().toLowerCase();
      if (!recordEmail || recordEmail !== normalizedEmail) {
        return genericLookupError;
      }

      return {
        id: snap.id,
        status: b.status || "pending",
        tourTitle: b.tourTitle || "Bali Tour",
        date: b.date || "",
        totalAmount: b.totalAmount || 0,
        customerName: b.customerData?.fullName || b.customerName || "Guest",
        paymentStatus: b.paymentStatus || "pending",
      };
    },
  };
};

interface NormalizedChatTurn {
  role: "user" | "model";
  text: string;
}

const MAX_CHAT_TURNS = 20;
const MAX_TURN_CHARS = 2000;

function normalizeIncomingMessages(rawMessages: any[]): NormalizedChatTurn[] {
  const list = Array.isArray(rawMessages) ? rawMessages.slice(-MAX_CHAT_TURNS) : [];
  const normalized: NormalizedChatTurn[] = [];

  for (const item of list) {
    const rawText =
      typeof item?.parts === "string"
        ? item.parts
        : Array.isArray(item?.parts)
        ? item.parts.map((p: any) => p?.text || "").join(" ")
        : typeof item?.content === "string"
        ? item.content
        : "";
    const text = rawText.trim().slice(0, MAX_TURN_CHARS);
    if (!text) continue;

    const role: "user" | "model" =
      item?.role === "model" || item?.role === "assistant" ? "model" : "user";

    // Gemini chat history MUST start with a user turn; drop initial greeting turns
    if (normalized.length === 0 && role === "model") continue;

    // Merge consecutive turns of the same role to satisfy strict turn alternation
    if (normalized.length > 0 && normalized[normalized.length - 1].role === role) {
      normalized[normalized.length - 1] = {
        role,
        text: `${normalized[normalized.length - 1].text}\n\n${text}`.slice(0, MAX_TURN_CHARS),
      };
    } else {
      normalized.push({ role, text });
    }
  }

  return normalized;
}

function sanitizeSafeOrigin(rawOrigin: string): string {
  const trimmed = String(rawOrigin || "").trim();
  if (!trimmed) return "";
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.origin;
    }
  } catch {
    // Fall back to relative links if origin is malformed
  }
  return "";
}

async function withChatTimeout<T>(promise: Promise<T>, timeoutMs = 25_000): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error("Chatbot model timed out")), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function handleChatbotRequest(
  messages: any[],
  origin: string,
  env?: Record<string, any>
) {
  const activeEnv = env;
  const adminDb = getChatbotDb(activeEnv);
  const cleanOrigin = sanitizeSafeOrigin(origin);

  const normalizedTurns = normalizeIncomingMessages(messages);
  if (normalizedTurns.length === 0) {
    return {
      text: "Selamat Datang! How can I help you plan your Bali adventure today? Feel free to ask about sunrise hikes, private tours, pricing, or checking a booking.",
    };
  }

  // Ensure the final turn is from the user
  const lastTurn = normalizedTurns[normalizedTurns.length - 1];
  if (lastTurn.role !== "user") {
    normalizedTurns.push({ role: "user", text: "Please assist me." });
  }

  let whatsappLink = "https://wa.me/6281246502939";
  let brandName = "Bali Hiking Tours";
  try {
    const [settingsDoc, siteDoc] = await Promise.all([
      adminDb.collection("communicationSettings").doc("global").get().catch(() => null),
      adminDb.collection("siteSettings").doc("global").get().catch(() => null),
    ]);
    if (settingsDoc?.exists) {
      const s = settingsDoc.data() || {};
      const num = String(s.whatsappNumber || s.supportPhone || "6281246502939").replace(/\D/g, "");
      if (num) whatsappLink = `https://wa.me/${num}`;
    }
    if (siteDoc?.exists) {
      const site = siteDoc.data() || {};
      if (site.siteName) brandName = String(site.siteName).trim();
    }
  } catch (e) {
    console.warn("[Chatbot] Settings lookup skipped:", e);
  }

  const systemInstruction = `You are the friendly and helpful local travel concierge for "${brandName}".
Your goal is to help customers find the perfect tour, answer questions about Bali, and provide info about our adventures.

CAPABILITIES:
- You can SEARCH for tours in our live database.
- You can GET LIVE DETAILS (price, description, packages, and tiered pricing) for any specific tour.
- You can SUGGEST THE PRICE LIST: If a customer wants to see all prices at once or compare multiple tours, suggest they visit [Full Price List](${cleanOrigin}/price-list).
- You can EXPLAIN TIERED PRICING: Most tours have different per-person prices depending on group size.
- You can MENTION MULTI-CURRENCY: Inform users they can switch their preferred currency (USD, EUR, GBP, AUD, JPY, etc.) in the top header.

CONVENTIONS:
- Be warm, welcoming, and use authentic Balinese hospitality (e.g., "Selamat Datang!", "Halo!").
- Keep responses concise and well-structured using double line breaks between paragraphs.
- ALWAYS provide the direct booking link as: [Tour Title](${cleanOrigin}/tour/[slug])
- Use English as your primary language unless the customer writes in another language.
- If you cannot solve a problem or if the user asks for a real person, share our WhatsApp link: [Chat on WhatsApp](${whatsappLink})
- If a technical error occurs during a tool lookup, politely inform the user and share the WhatsApp link.`;

  const status = await getAiProvidersStatus(activeEnv);
  const prefersGemini = status.activeChain[0] === "gemini";

  // Primary path: Gemini live tool-calling with automatic model fallback
  if (prefersGemini) {
    const geminiClient = getGeminiServerClient(activeEnv);
    if (geminiClient) {
      const geminiCfg = status.providers.find((p) => p.id === "gemini");
      const primaryModel = sanitizeGeminiModel(geminiCfg?.model || "gemini-4-hydrogen");
      const candidateModels = Array.from(
        new Set([primaryModel, "gemini-4-hydrogen", "gemini-3.5-flash-lite"])
      );

      const history = normalizedTurns.slice(0, -1).map((t) => ({
        role: t.role,
        parts: [{ text: t.text }],
      }));
      const lastUserMessage = normalizedTurns[normalizedTurns.length - 1].text;

      for (const model of candidateModels) {
        try {
          const isGemini4 = model.toLowerCase().startsWith("gemini-4-");
          const chat = geminiClient.chats.create({
            model,
            history,
            config: {
              systemInstruction,
              tools: chatbotTools,
              ...(isGemini4 ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}),
            },
          });

          const firstResult = await withChatTimeout(
            chat.sendMessage({ message: lastUserMessage }),
            25_000
          );

          const handleFunctionCalls = async (response: any, depth = 0): Promise<any> => {
            const functionCalls = response?.functionCalls;
            if (!functionCalls || functionCalls.length === 0 || depth >= 3) {
              return response;
            }
            const toolImplementations = getToolImplementations(activeEnv);
            const functionResponses = await Promise.all(
              functionCalls.map(async (call: any) => {
                const name = call.name as keyof typeof toolImplementations;
                const args = call.args || {};
                const fn = toolImplementations[name];
                if (!fn) {
                  return {
                    functionResponse: {
                      name: call.name,
                      response: { error: "Unsupported tool." },
                    },
                  };
                }
                try {
                  const toolResult = await fn(args as any);
                  return {
                    functionResponse: {
                      name,
                      response: { result: toolResult },
                    },
                  };
                } catch {
                  return {
                    functionResponse: {
                      name,
                      response: { error: "Failed to fetch live data." },
                    },
                  };
                }
              })
            );

            const nextResult = await withChatTimeout(
              chat.sendMessage({ message: functionResponses }),
              25_000
            );
            return handleFunctionCalls(nextResult, depth + 1);
          };

          const finalResponse = await handleFunctionCalls(firstResult);
          const replyText = String(finalResponse?.text || "").trim();
          if (replyText) {
            return {
              text: replyText,
              providerUsed: "gemini",
              providerName: "Google Gemini",
              modelUsed: model,
            };
          }
        } catch (geminiErr: any) {
          console.warn(
            `[Chatbot] Gemini (${model}) tool-calling failed:`,
            geminiErr?.message || geminiErr
          );
        }
      }
    }
  }

  // Multi-provider fallback (Gemini plain text, OpenRouter, OpenAI, Anthropic, Groq, DeepSeek, Mistral, xAI)
  let tourCatalogSummary = "";
  try {
    let snap = await adminDb
      .collection("tours")
      .where("status", "in", ["published", "active"])
      .limit(25)
      .get();
    if (snap.empty) {
      snap = await adminDb.collection("tours").limit(25).get();
    }
    const tourLines = snap.docs.map((doc: any) => {
      const t = doc.data() || {};
      const lowestPrice =
        Number(t.regularPrice || 0) > 0
          ? `$${Number(t.regularPrice)}`
          : t.packages?.[0]?.tiers?.[0]?.adultPrice
          ? `$${t.packages[0].tiers[0].adultPrice}`
          : "See page";
      return `- ${t.title || "Bali Tour"} (${t.location || "Bali"}, ${t.duration || "Full day"}, from ${lowestPrice}): ${cleanOrigin}/tour/${t.slug || doc.id}`;
    });
    if (tourLines.length > 0) {
      tourCatalogSummary = `\n\nLIVE AVAILABLE TOURS:\n${tourLines.join("\n")}`;
    }
  } catch (catalogErr) {
    console.warn("[Chatbot] Could not load tour catalog for fallback:", catalogErr);
  }

  const chatMessages = normalizedTurns.map((t) => ({
    role: t.role === "model" ? ("assistant" as const) : ("user" as const),
    content: t.text,
  }));

  const textResult = await callAiText({
    messages: chatMessages,
    systemInstruction: `${systemInstruction}${tourCatalogSummary}`,
    providerPreference: "auto",
    env: activeEnv,
  });

  return {
    text: textResult.text || "I'm sorry, I couldn't quite get that. How else can I help with your Bali trip?",
    providerUsed: textResult.providerUsed,
    providerName: textResult.providerName,
    modelUsed: textResult.modelUsed,
  };
}
