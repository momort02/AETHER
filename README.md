# AETHER

AETHER is a local Rust file engine with a French-language web interface.

## Run locally

```bash
cargo run
```

Open [http://127.0.0.1:8765](http://127.0.0.1:8765) to use the dashboard. The interface supports browsing detected local roots, searching indexed file names, starting or monitoring an index, and chatting with a local Ollama model.

The Explorer can create folders and rename, copy, or move files after confirmation. Every action is logged in History and can be undone when it is safe to do so. The Storage view reports large files, and the Duplicates view compares BLAKE3 hashes calculated during indexing. Hashing reads file bytes locally; contents are neither stored in the index nor sent to Ollama. Re-index existing roots to calculate hashes for files indexed by older versions.

## Local AI assistant

### GitHub Codespaces

Install Ollama **inside the Codespace terminal** (not on your personal computer), then run its service and download a small model suitable for a Codespace:

```bash
curl -fsSL https://ollama.com/install.sh | sh
ollama serve
```

Keep `ollama serve` running. In a second Codespaces terminal, run:

```bash
ollama pull llama3.2:1b
AETHER_OLLAMA_URL=http://127.0.0.1:11434 cargo run
```

Open the AETHER forwarded port `8765` in the browser. No port forwarding for Ollama is needed: the AETHER server and Ollama both run inside the same Codespace, so AETHER connects to Ollama over the Codespace's loopback interface.

### Other local environments

Install [Ollama](https://ollama.com), start its local server, and download a model:

```bash
ollama pull llama3.2
cargo run
```

By default, AETHER connects to Ollama at `http://127.0.0.1:11434`. To use another Ollama-compatible endpoint, set `AETHER_OLLAMA_URL` before starting AETHER. Chat messages and basic indexed-storage statistics are sent to that configured Ollama endpoint. File contents are never included in the chat context.

The assistant can discuss the selected storage's indexed file count and total indexed size. Requests such as “trouve les fichiers PDF” search indexed names and paths directly, without sending file metadata or contents to Ollama. The assistant cannot read file contents or perform file operations. Permanent deletion, multi-device agents, and configurable autonomy are not implemented.