import "dotenv/config";
import { ChatGoogleGenerativeAI } from "@langchain/google-genai";

/** Google AI Studio API key (aistudio.google.com) */
export const GEMINI_API_KEY =
  process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || "";

/** Chat model — Gemini 3.5 Flash Lite (2026-11-28: 3.1 hay 503/treo, TTFT 10.5 s; 3.5 la 1.16 s, chat luong RAG nhu cu) */
export const GEMINI_CHAT_MODEL =
  process.env.GEMINI_CHAT_MODEL ||
  process.env.GEMINI_MODEL ||
  "gemini-3.5-flash-lite";

/** Vision: detect product from uploaded image (multimodal generateContent).
 *  3.5 do lai 2026-11-28: `eval:image` 20/20 nhu 3.1. */
export const IMAGE_SEARCH_MODEL =
  process.env.IMAGE_SEARCH_MODEL || GEMINI_CHAT_MODEL;

/**
 * Model goi lai khi model chinh treo hoac qua tai. Hai ban flash-lite thay nhau qua tai theo gio
 * (2026-12-22 luc 18:03 ban 3.5 loi 6/6, ban 3.1 van tot), goi lai chinh ban dang hong it khi duoc.
 */
export const GEMINI_FALLBACK_MODEL =
  process.env.GEMINI_FALLBACK_MODEL ||
  (GEMINI_CHAT_MODEL === "gemini-3.1-flash-lite"
    ? "gemini-3.5-flash-lite"
    : "gemini-3.1-flash-lite");

export const IMAGE_SEARCH_FALLBACK_MODEL =
  process.env.IMAGE_SEARCH_FALLBACK_MODEL || GEMINI_FALLBACK_MODEL;

export const GEMINI_BASE_URL =
  process.env.GEMINI_BASE_URL ||
  "https://generativelanguage.googleapis.com/v1beta";

export const hasGeminiApiKey = () => Boolean(GEMINI_API_KEY);

/**
 * Chu cua mot cau tra loi LangChain. Gemini 3.5 co luc tach cau tra loi thanh nhieu phan:
 * `content` khi do la mang [{ type: "text", text }], khong phai chuoi. Ghep mang bang
 * join() ra "[object Object]", nen doc JSON hong (so sanh AI bao 502, kiem duyet an nham
 * danh gia sach). Moi noi doc `content` deu di qua ham nay.
 */
export const contentToText = (content) => {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content.map((c) => (typeof c === "string" ? c : c?.text || "")).join("");
  }
  return String(content ?? "");
};

export const assertGeminiApiKey = () => {
  if (!GEMINI_API_KEY) {
    throw new Error("Missing GEMINI_API_KEY (Google AI Studio)");
  }
};

export const normalizeGeminiModelName = (model) => {
  const raw = String(model || "").trim();
  if (!raw) return GEMINI_CHAT_MODEL;
  const noProvider = raw.includes("/") ? raw.split("/").pop() : raw;
  return noProvider.replace(/:free$/i, "");
};

// Dem luu luong Gemini trong ngay (UTC), chi trong bo nho process: reset khi
// restart va khong cong don giua nhieu instance. Dem o ba cho: tao chat model
// (duoi day), embedQuery trong ai/agent.js, va moi lan fetch Gemini Vision
// trong ai/imageSearch.js (ke ca lan retry).
//
// Van la UOC LUONG: mot chat model duoc tao ra co the phat nhieu luot goi LLM
// (agent loop goi lai model sau moi tool call) nen so nay thap hon so request
// HTTP thuc su gui len Google.
const aiCalls = { day: new Date().toISOString().slice(0, 10), count: 0 };

const rollAiCallDay = () => {
  const today = new Date().toISOString().slice(0, 10);
  if (aiCalls.day !== today) {
    aiCalls.day = today;
    aiCalls.count = 0;
  }
};

export const incrementAiCallCounter = () => {
  rollAiCallDay();
  aiCalls.count += 1;
};

// Phai roll ngay ca khi doc: qua nua dem ma khong co request nao thi se tra ve
// so cua hom qua.
export const aiCallsToday = () => {
  rollAiCallDay();
  return aiCalls.count;
};

/**
 * LangChain chat model wired to Google AI Studio (Generative Language API).
 */
export const createGeminiChatModel = ({
  model = GEMINI_CHAT_MODEL,
  temperature = 0.2,
  maxOutputTokens,
  maxRetries = 2,
  json = false, // true: bat Gemini tra JSON dung cu phap (responseMimeType application/json)
} = {}) => {
  incrementAiCallCounter();
  const chat = new ChatGoogleGenerativeAI({
    model: normalizeGeminiModelName(model),
    temperature,
    apiKey: GEMINI_API_KEY,
    maxRetries,
    ...(maxOutputTokens ? { maxOutputTokens } : {}),
    ...(json ? { json: true } : {}),
  });

  // Thu vien Google doc luong thanh hai nhanh, LangChain chi dung `stream`. Luong dut giua chung
  // (Gemini qua tai, rot mang) thi nhanh `response` nem loi khong ai bat va Node dung ca server.
  // Noi goi van nhan duoc loi do qua nhanh `stream`.
  const { client } = chat;
  const openStream = client.generateContentStream.bind(client);
  client.generateContentStream = async (...args) => {
    const result = await openStream(...args);
    result.response.catch(() => {});
    return result;
  };
  return chat;
};
