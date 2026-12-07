# llama-tweet

Zero-management local CLI for turning rough notes into candid X posts on Apple Silicon using [`micic-mihajlo/gemma-4-12b-it-social-post-lora-GGUF`](https://huggingface.co/micic-mihajlo/gemma-4-12b-it-social-post-lora-GGUF) (`7.38 GB`, `Q4_K_M`) and [`llama.cpp`](https://github.com/ggml-org/llama.cpp).

One command. Zero cloud accounts, zero API keys, `$0` forever.

```bash
llama-tweet "shipped a local tweet cli that runs offline on my 16GB M4"
```

## How it works

1. **Auto-start:** Checks `http://127.0.0.1:11435/health`. If `llama-server` is not running yet, spawns it automatically with `-hf micic-mihajlo/gemma-4-12b-it-social-post-lora-GGUF:Q4_K_M` (downloads once into the `llama.cpp` cache, ~7.38 GB).
2. **Generate:** Sends your context dump to the local OpenAI-compatible endpoint and writes only the post text to `stdout`.
3. **Auto-sleep:** Passes `--sleep-idle-seconds 120` to `llama-server` so GPU/RAM is released automatically after 2 minutes of inactivity.

Because `stdout` contains only the post text, it pipes cleanly:

```bash
llama-tweet "rough note here" | pbcopy
echo "rough note from stdin" | llama-tweet
```

## Prerequisites

```bash
brew install llama.cpp
```

## Install

```bash
bun install
bun run install:local
```

This compiles a standalone native binary and copies it to `~/.local/bin/llama-tweet`.

## Development

```bash
bun run check
```

Runs `oxfmt --check`, `oxlint --deny-warnings`, `tsc --noEmit` (strict), and `bun test`.

## License

Apache-2.0.
