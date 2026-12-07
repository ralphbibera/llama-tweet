import { describe, expect, test } from "bun:test";

import {
  buildTweetRequest,
  normalizeContext,
  parseChatCompletionResponse,
  sanitizePost,
} from "../src/schema.ts";

describe("schema contracts", () => {
  test("normalizeContext trims surrounding whitespace and rejects blank input", () => {
    expect(normalizeContext("  shipped a local tweet cli  ")).toBe("shipped a local tweet cli");
    expect(() => normalizeContext("   \n\t  ")).toThrow("empty");
  });

  test("sanitizePost strips Gemma and XML thought channels plus stop tokens", () => {
    const gemmaRaw =
      "<|channel>thought\nplanning the wording<channel|>running a 12B model locally on my M4 for $0.<turn|>extra";
    expect(sanitizePost(gemmaRaw)).toBe("running a 12B model locally on my M4 for $0.");

    const xmlRaw = "<think>drafting</think>clean local post<end_of_turn>garbage";
    expect(sanitizePost(xmlRaw)).toBe("clean local post");

    const unclosedRaw = "kept text<|channel>thought\ntruncated reasoning";
    expect(sanitizePost(unclosedRaw)).toBe("kept text");
  });

  test("parseChatCompletionResponse validates OpenAI-compatible payload shape", () => {
    const parsed = parseChatCompletionResponse({
      choices: [{ message: { content: "  offline tweets on an M4 feel unreal  " } }],
    });
    expect(parsed).toEqual({
      text: "offline tweets on an M4 feel unreal",
      charCount: "offline tweets on an M4 feel unreal".length,
    });

    expect(() => parseChatCompletionResponse(null)).toThrow("JSON object");
    expect(() => parseChatCompletionResponse({ choices: [] })).toThrow("no completion choices");
    expect(() =>
      parseChatCompletionResponse({ choices: [{ message: { content: "   " } }] }),
    ).toThrow("empty post");
  });

  test("buildTweetRequest applies strict defaults", () => {
    const req = buildTweetRequest("shipped v1");
    expect(req.context).toBe("shipped v1");
    expect(req.maxTokens).toBe(280);
  });
});
