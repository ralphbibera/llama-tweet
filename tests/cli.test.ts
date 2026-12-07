import { describe, expect, test } from "bun:test";

import { EXIT_ERROR, EXIT_OK, EXIT_USAGE, runCli, type CliIo } from "../src/cli.ts";
import type { LlamaGateway } from "../src/runtime.ts";
import { LlamaRuntimeError, type TweetRequest, type TweetResponse } from "../src/schema.ts";

class FakeLlamaGateway implements LlamaGateway {
  healthy: boolean;
  failStart: boolean;
  reply: string;
  readonly events: string[] = [];
  readonly requests: TweetRequest[] = [];

  constructor(options: { healthy?: boolean; failStart?: boolean; reply?: string } = {}) {
    this.healthy = options.healthy ?? true;
    this.failStart = options.failStart ?? false;
    this.reply = options.reply ?? "running a 12B tweet writer locally on my M4 for $0.";
  }

  async isHealthy(): Promise<boolean> {
    this.events.push("isHealthy");
    return await Promise.resolve(this.healthy);
  }

  async startServer(onStatus: (message: string) => void): Promise<void> {
    this.events.push("startServer");
    onStatus("Starting local llama-server...");
    if (this.failStart) {
      throw new LlamaRuntimeError("llama-server not found on PATH.");
    }
    this.healthy = true;
    await Promise.resolve();
  }

  async generate(request: TweetRequest): Promise<TweetResponse> {
    this.events.push("generate");
    this.requests.push(request);
    return await Promise.resolve({ text: this.reply, charCount: this.reply.length });
  }
}

function makeIo(
  stdinText = "",
  isStdinTty = true,
): {
  io: CliIo;
  stdout: () => string;
  stderr: () => string;
} {
  let out = "";
  let err = "";
  return {
    io: {
      readStdin: async () => await Promise.resolve(stdinText),
      isStdinTty,
      writeStdout: (text) => {
        out += text;
      },
      writeStderr: (text) => {
        err += text;
      },
    },
    stdout: () => out,
    stderr: () => err,
  };
}

describe("llama-tweet CLI", () => {
  test("cold run starts llama-server once and prints only the post to stdout", async () => {
    const gateway = new FakeLlamaGateway({ healthy: false });
    const harness = makeIo();

    const code = await runCli(["shipped", "local", "cli"], gateway, harness.io);

    expect(code).toBe(EXIT_OK);
    expect(gateway.events).toEqual(["isHealthy", "startServer", "generate"]);
    expect(gateway.requests[0]?.context).toBe("shipped local cli");
    expect(harness.stdout()).toBe(`${gateway.reply}\n`);
    expect(harness.stderr()).toContain("Starting local llama-server");
  });

  test("warm run skips server startup and writes nothing to stderr", async () => {
    const gateway = new FakeLlamaGateway({ healthy: true });
    const harness = makeIo();

    const code = await runCli(["context dump"], gateway, harness.io);

    expect(code).toBe(EXIT_OK);
    expect(gateway.events).toEqual(["isHealthy", "generate"]);
    expect(harness.stdout()).toBe(`${gateway.reply}\n`);
    expect(harness.stderr()).toBe("");
  });

  test("reads context from piped stdin when no positional args are passed", async () => {
    const gateway = new FakeLlamaGateway({ healthy: true });
    const harness = makeIo("piped note about local inference\n", false);

    const code = await runCli([], gateway, harness.io);

    expect(code).toBe(EXIT_OK);
    expect(gateway.requests[0]?.context).toBe("piped note about local inference");
    expect(harness.stdout()).toBe(`${gateway.reply}\n`);
  });

  test("returns EXIT_USAGE when no context is provided on a TTY", async () => {
    const gateway = new FakeLlamaGateway({ healthy: true });
    const harness = makeIo("", true);

    const code = await runCli([], gateway, harness.io);

    expect(code).toBe(EXIT_USAGE);
    expect(gateway.events).toEqual([]);
    expect(harness.stdout()).toBe("");
    expect(harness.stderr()).toContain("Usage: llama-tweet");
  });

  test("returns EXIT_ERROR with clean stderr when llama-server fails to start", async () => {
    const gateway = new FakeLlamaGateway({ healthy: false, failStart: true });
    const harness = makeIo();

    const code = await runCli(["context dump"], gateway, harness.io);

    expect(code).toBe(EXIT_ERROR);
    expect(harness.stdout()).toBe("");
    expect(harness.stderr()).toContain("llama-server not found on PATH.");
  });
});
