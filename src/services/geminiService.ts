import { auth } from "../lib/convexAuth";

export interface GeneratedTour {
  title: string;
  description: string;
  duration: string;
  highlights: string[];
  inclusions: string[];
  exclusions: string[];
  itinerary: {
    day: number;
    title: string;
    description: string;
  }[];
  importantInfo?: string;
}

export interface GeneratedBlogPost {
  title: string;
  excerpt: string;
  content: string;
  category: string;
  tags: string[];
  providerUsed?: string;
  providerName?: string;
  modelUsed?: string;
}

export interface GeneratedItinerary {
  planTitle: string;
  summary: string;
  dailyPlans: {
    day: number;
    title: string;
    activities: {
      time: string;
      title: string;
      description: string;
      type: 'activity' | 'hotel' | 'meal' | 'transport';
    }[];
    accommodationRecommendation: {
      name: string;
      reason: string;
      estimatedPrice: string;
    };
  }[];
  recommendedTours: {
    tourId: string;
    title: string;
    reason: string;
    slug: string;
  }[];
  estimatedTotalBudget: {
    amount: string;
    breakdown: string;
  };
  travelTips: string[];
}

export interface ExtractedBooking {
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  tourTitle: string;
  date: string; // YYYY-MM-DD
  time?: string;
  adults: number;
  children: number;
  totalAmount: number;
  currency: string;
  packageName?: string;
  specialRequirements?: string;
  bookingReference?: string;
  source: 'Klook' | 'Viator' | 'GetYourGuide' | 'Booking.com' | 'Direct' | string;
}

async function buildAdminAiHeaders(idToken?: string): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "X-Requested-With": "XMLHttpRequest",
  };
  let token = idToken;
  if (!token && auth.currentUser) {
    try {
      token = await auth.currentUser.getIdToken();
    } catch {
      // Fallback to session cookie when token lookup fails
    }
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

export async function extractBookingFromEmail(
  emailText: string,
  aiProvider: string = 'auto',
  idToken?: string
): Promise<ExtractedBooking> {
  const headers = await buildAdminAiHeaders(idToken);
  const response = await fetch("/api/gemini/extract-booking", {
    method: "POST",
    headers,
    credentials: "include",
    body: JSON.stringify({ emailText, aiProvider })
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.error || "Failed to extract booking from email");
  }

  return response.json();
}

export async function generateTourData(
  prompt: string,
  aiProvider: string = 'auto',
  idToken?: string
): Promise<GeneratedTour> {
  const headers = await buildAdminAiHeaders(idToken);
  const response = await fetch("/api/gemini/generate-tour", {
    method: "POST",
    headers,
    credentials: "include",
    body: JSON.stringify({ prompt, aiProvider })
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.error || "Failed to generate tour");
  }

  return response.json();
}

export async function generateBlogPostData(
  prompt: string,
  aiProvider: string = 'auto',
  idToken?: string
): Promise<GeneratedBlogPost> {
  const headers = await buildAdminAiHeaders(idToken);
  const response = await fetch("/api/gemini/generate-blog", {
    method: "POST",
    headers,
    credentials: "include",
    body: JSON.stringify({ prompt, aiProvider })
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.error || "Failed to generate blog post");
  }

  return response.json();
}

export interface BulkBlogDraftItem {
  title: string;
  slug: string;
  style: string;
  category: string;
  excerpt: string;
  content: string;
  tags: string[];
  author: string;
  publishedDate: string;
  seo: {
    title: string;
    description: string;
  };
}

export interface SuggestedBlogTopicItem {
  topic: string;
  style: string;
  angle: string;
}

export async function suggestFreshBlogTopics(
  payload: {
    count?: number;
    styles?: string[];
    excludeTopics?: string[];
    focusArea?: string;
    providerPreference?: string;
  },
  idToken?: string
): Promise<{
  topics: SuggestedBlogTopicItem[];
  existingPostsChecked: number;
  meta?: { providerUsed?: string; providerName?: string; modelUsed?: string };
}> {
  const headers = await buildAdminAiHeaders(idToken);

  const response = await fetch("/api/gemini/suggest-blog-topics", {
    method: "POST",
    headers,
    credentials: "include",
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.error || "Failed to suggest fresh blog topics");
  }

  return response.json();
}

export async function generateBulkBlogPosts(
  payload: {
    count: number;
    styles: string[];
    topicMode: 'random' | 'custom';
    customTopics?: string[];
    excludeTopics?: string[];
    excludeSlugs?: string[];
    dateStart?: string;
    dateEnd?: string;
    defaultAuthor?: string;
    customInstructions?: string;
    providerPreference?: string;
  },
  idToken?: string
): Promise<{
  posts: BulkBlogDraftItem[];
  existingPostsChecked?: number;
  meta?: { providerUsed?: string; providerName?: string; modelUsed?: string };
}> {
  const headers = await buildAdminAiHeaders(idToken);

  const response = await fetch("/api/gemini/generate-bulk-blogs", {
    method: "POST",
    headers,
    credentials: "include",
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.error || "Failed to generate bulk blog posts");
  }

  return response.json();
}

export async function generateItinerary(
  userData: any,
  aiProvider: string = 'auto',
  idToken?: string
): Promise<GeneratedItinerary> {
  const headers = await buildAdminAiHeaders(idToken);
  const response = await fetch("/api/gemini/generate-itinerary", {
    method: "POST",
    headers,
    credentials: "include",
    body: JSON.stringify({ userData, aiProvider })
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.error || "Failed to generate itinerary");
  }

  return response.json();
}

export async function getChatResponse(
  messages: { role: 'user' | 'model'; parts: string }[],
  _context: { tours: any[] }
): Promise<string> {
  const response = await fetch("/api/chatbot", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messages, origin: window.location.origin })
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.error || "Failed to get chat response");
  }

  const data = await response.json();
  return data.text || "I'm sorry, I couldn't process your request.";
}
