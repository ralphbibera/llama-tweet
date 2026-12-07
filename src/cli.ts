#!/usr/bin/env bun
import { LocalLlamaGateway, type LlamaGateway } from "./runtime.ts";
import {
  buildTweetRequest,
  LlamaRuntimeError,
  type TweetRequest,
  type TweetResponse,
} from "./schema.ts";

export const EXIT_OK = 0 as const;
export const EXIT_ERROR = 1 as const;
export const EXIT_USAGE = 2 as const;

export interface CliIo {
  readonly readStdin: () => Promise<string>;
  readonly isStdinTty: boolean;
  readonly writeStdout: (text: string) => void;
  readonly writeStderr: (text: string) => void;
}

const USAGE_TEXT =
  'Usage: llama-tweet "context dump of the tweet you want"\n' +
  '   or: echo "context dump" | llama-tweet\n';

export async function executeTweet(
  request: TweetRequest,
  gateway: LlamaGateway,
  writeStderr: (text: string) => void,
): Promise<TweetResponse> {
  if (!(await gateway.isHealthy())) {
    await gateway.startServer((msg) => {
      writeStderr(`${msg}\n`);
    });
  }
  return gateway.generate(request);
}

export async function runCli(
  argv: readonly string[],
  gateway: LlamaGateway,
  io: CliIo,
): Promise<number> {
  if (argv.includes("-h") || argv.includes("--help")) {
    io.writeStdout(USAGE_TEXT);
    return EXIT_OK;
  }

  let rawContext = argv.join(" ").trim();
  if (rawContext.length === 0 && !io.isStdinTty) {
    rawContext = (await io.readStdin()).trim();
  }

  if (rawContext.length === 0) {
    io.writeStderr(USAGE_TEXT);
    return EXIT_USAGE;
  }

  let request: TweetRequest;
  try {
    request = buildTweetRequest(rawContext);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    io.writeStderr(`Invalid input: ${detail}\n`);
    return EXIT_USAGE;
  }

  try {
    const response = await executeTweet(request, gateway, io.writeStderr);
    io.writeStdout(`${response.text}\n`);
    return EXIT_OK;
  } catch (error) {
    const detail = error instanceof LlamaRuntimeError ? error.message : String(error);
    io.writeStderr(`Error: ${detail}\n`);
    return EXIT_ERROR;
  }
}

if (import.meta.main) {
  const exitCode = await runCli(process.argv.slice(2), new LocalLlamaGateway(), {
    readStdin: async () => await Bun.stdin.text(),
    isStdinTty: process.stdin.isTTY === true,
    writeStdout: (text) => {
      process.stdout.write(text);
    },
    writeStderr: (text) => {
      process.stderr.write(text);
    },
  });
  process.exit(exitCode);
}
