import { openSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  DEFAULT_SERVER_CONFIG,
  LlamaRuntimeError,
  parseChatCompletionResponse,
  type ServerConfig,
  type TweetRequest,
  type TweetResponse,
} from "./schema.ts";

export interface LlamaGateway {
  isHealthy(): Promise<boolean>;
  startServer(onStatus: (message: string) => void): Promise<void>;
  generate(request: TweetRequest): Promise<TweetResponse>;
}

const HEALTH_POLL_INTERVAL_MS = 500;
const HEALTH_REQUEST_TIMEOUT_MS = 1_500;

export class LocalLlamaGateway implements LlamaGateway {
  readonly #config: ServerConfig;

  constructor(config: ServerConfig = DEFAULT_SERVER_CONFIG) {
    this.#config = config;
  }

  get #baseUrl(): string {
    return `http://${this.#config.host}:${String(this.#config.port)}`;
  }

  async isHealthy(): Promise<boolean> {
    try {
      const resp = await fetch(`${this.#baseUrl}/health`, {
        signal: AbortSignal.timeout(HEALTH_REQUEST_TIMEOUT_MS),
      });
      return resp.ok;
    } catch {
      return false;
    }
  }

  async startServer(onStatus: (message: string) => void): Promise<void> {
    const binary = Bun.which("llama-server");
    if (binary === null) {
      throw new LlamaRuntimeError(
        "llama-server not found on PATH. Install it with: brew install llama.cpp",
      );
    }

    const logPath = join(tmpdir(), "llama-tweet-server.log");
    const logFd = openSync(logPath, "a");

    onStatus(
      "Starting local llama-server (first run downloads ~7.38 GB once; auto-sleeps after " +
        `${String(this.#config.sleepIdleSeconds)}s idle)...`,
    );

    const child = Bun.spawn(
      [
        binary,
        "-hf",
        this.#config.modelRepo,
        "--host",
        this.#config.host,
        "--port",
        String(this.#config.port),
        "--ctx-size",
        String(this.#config.ctxSize),
        "--sleep-idle-seconds",
        String(this.#config.sleepIdleSeconds),
      ],
      {
        stdin: "ignore",
        stdout: logFd,
        stderr: logFd,
      },
    );
    child.unref();

    const deadline = Date.now() + this.#config.readyTimeoutMs;
    await this.#waitUntilHealthy(child, deadline, logPath);
  }

  async #waitUntilHealthy(
    child: Bun.Subprocess<"ignore", number, number>,
    deadline: number,
    logPath: string,
  ): Promise<void> {
    if (child.exitCode !== null) {
      throw new LlamaRuntimeError(
        `llama-server exited early with code ${String(child.exitCode)}. Inspect ${logPath}.`,
      );
    }
    if (await this.isHealthy()) {
      return;
    }
    if (Date.now() >= deadline) {
      throw new LlamaRuntimeError(
        `Timed out waiting for llama-server on ${this.#baseUrl}. Inspect ${logPath}.`,
      );
    }
    await Bun.sleep(HEALTH_POLL_INTERVAL_MS);
    await this.#waitUntilHealthy(child, deadline, logPath);
  }

  async generate(request: TweetRequest): Promise<TweetResponse> {
    let resp: Response;
    try {
      resp = await fetch(`${this.#baseUrl}/v1/chat/completions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: [
            { role: "system", content: request.systemPrompt },
            { role: "user", content: request.context },
          ],
          max_tokens: request.maxTokens,
          temperature: request.temperature,
          chat_template_kwargs: { enable_thinking: false },
        }),
      });
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new LlamaRuntimeError(`Failed to reach llama-server: ${detail}`);
    }

    if (!resp.ok) {
      const bodyText = await resp.text();
      throw new LlamaRuntimeError(
        `llama-server returned HTTP ${String(resp.status)}: ${bodyText.slice(0, 300)}`,
      );
    }

    const body: unknown = await resp.json();
    try {
      return parseChatCompletionResponse(body);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new LlamaRuntimeError(detail);
    }
  }
}
