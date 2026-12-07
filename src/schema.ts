export const HF_MODEL_REPO = "micic-mihajlo/gemma-4-12b-it-social-post-lora-GGUF:Q4_K_M" as const;
export const DEFAULT_HOST = "127.0.0.1" as const;
export const DEFAULT_PORT = 11435 as const;
export const DEFAULT_CTX_SIZE = 4096 as const;
export const DEFAULT_SLEEP_IDLE_SECONDS = 120 as const;

export const DEFAULT_SYSTEM_PROMPT =
  "Turn a rough note into a short, sharp X post that sounds like a real person typing naturally. " +
  "Keep it direct, concrete, and under 280 characters unless the note clearly needs more. " +
  "Never invent facts, numbers, URLs, or @handles. No hashtags, no em-dashes, no 'not X, it's Y' cliches. " +
  "Output only the post.";

export interface TweetRequest {
  readonly context: string;
  readonly systemPrompt: string;
  readonly maxTokens: number;
  readonly temperature: number;
}

export interface TweetResponse {
  readonly text: string;
  readonly charCount: number;
}

export interface ServerConfig {
  readonly host: string;
  readonly port: number;
  readonly modelRepo: string;
  readonly ctxSize: number;
  readonly sleepIdleSeconds: number;
  readonly readyTimeoutMs: number;
}

export const DEFAULT_SERVER_CONFIG: ServerConfig = {
  host: DEFAULT_HOST,
  port: DEFAULT_PORT,
  modelRepo: HF_MODEL_REPO,
  ctxSize: DEFAULT_CTX_SIZE,
  sleepIdleSeconds: DEFAULT_SLEEP_IDLE_SECONDS,
  readyTimeoutMs: 600_000,
};

export class LlamaRuntimeError extends Error {
  override readonly name = "LlamaRuntimeError";
}

const GEMMA_THOUGHT_CLOSED_RE = /<\|channel>thought\b[\s\S]*?<channel\|>/gu;
const GEMMA_THOUGHT_OPEN_RE = /<\|channel>thought\b[\s\S]*$/gu;
const THINK_TAG_CLOSED_RE = /<think>[\s\S]*?<\/think>/gu;
const THINK_TAG_OPEN_RE = /<think>[\s\S]*$/gu;
const STOP_TOKEN_RE = /(?:<turn\|>|<end_of_turn>|<eos>|<pad>)/u;

export function normalizeContext(raw: string): string {
  const cleaned = raw.trim();
  if (cleaned.length === 0) {
    throw new Error("Context cannot be empty.");
  }
  return cleaned;
}

export function buildTweetRequest(rawContext: string): TweetRequest {
  return {
    context: normalizeContext(rawContext),
    systemPrompt: DEFAULT_SYSTEM_PROMPT,
    maxTokens: 280,
    temperature: 0.75,
  };
}

export function sanitizePost(raw: string): string {
  const withoutGemmaClosed = raw.replaceAll(GEMMA_THOUGHT_CLOSED_RE, "");
  const withoutGemmaOpen = withoutGemmaClosed.replaceAll(GEMMA_THOUGHT_OPEN_RE, "");
  const withoutThinkClosed = withoutGemmaOpen.replaceAll(THINK_TAG_CLOSED_RE, "");
  const withoutThinkOpen = withoutThinkClosed.replaceAll(THINK_TAG_OPEN_RE, "");
  const beforeStop = withoutThinkOpen.split(STOP_TOKEN_RE)[0] ?? "";
  return beforeStop.trim();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseChatCompletionResponse(body: unknown): TweetResponse {
  if (!isRecord(body)) {
    throw new Error("Expected JSON object from llama-server.");
  }
  const choices = body["choices"];
  if (!Array.isArray(choices) || choices.length === 0) {
    throw new Error("llama-server returned no completion choices.");
  }
  const first: unknown = choices[0];
  if (!isRecord(first)) {
    throw new Error("Invalid completion choice shape from llama-server.");
  }
  const message = first["message"];
  if (!isRecord(message) || typeof message["content"] !== "string") {
    throw new Error("Missing message content from llama-server.");
  }
  const text = sanitizePost(message["content"]);
  if (text.length === 0) {
    throw new Error("Model returned an empty post.");
  }
  return { text, charCount: text.length };
}
