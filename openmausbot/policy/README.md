# OpenMausBot for Olares

Set MODEL_ENTRANCE to the first DNS label of an installed model or agent's HTTPS entrance in the same Olares zone. Set MODEL_ID to its exact OpenAI-compatible chat model ID. MODEL_KEY is optional for entrances that accept calls from this installation without a bearer credential.

The private entrance serves the upstream interface. Bots use the configured Olares provider with tools disabled. The server-side fetch policy permits model discovery and text generation on that endpoint and rejects redirects. The chart does not configure a general pod network firewall.

The official server runs as UID 1000 and loads a chart-supplied Linux amd64 seccomp filter. It denies execve and execveat for the server and its descendants, including command MCP. The startup probe checks that the library is mapped and that executing pwd fails with EPERM before loading the upstream server. OMB_TEST_SEALED_PATH skips upstream CLI discovery through a login shell. The separate edge proxy does not load the filter.

Version 0.0.5 starts a clean workspace under the application's api-home directory. The previous home directory is retained for rollback. Legacy credentials, conversations, tools, and routines are not imported.

## Reproduce the filter

From this directory on a Docker host, run the following on Linux amd64. The compiler is only used to reproduce the checked-in library.

```sh
docker run --rm --platform linux/amd64 --network none \
  -v "$PWD:/qa" golang@sha256:f6946db66567acc1497655237e58f06ec3a57478a5e0d67fca29d2ffcf2ea136 \
  gcc -O2 -Wall -Werror -shared -fPIC /qa/no-exec.c -o /qa/no-exec.rebuilt.so
cmp no-exec.so no-exec.rebuilt.so
```

## Verify workspace recovery

Use a disposable installation with its own application data. Pair the upstream web interface, create a bot and start a conversation with a unique batch code. Ask it to count 12 boxes of four items, then reserve six. Record the bot, task and thread IDs. Save the IDs, timestamps, roles and text of the two requests and two replies returned by the thread history API.

Restart only the disposable application through Olares Market. Confirm that the new Pod UID differs and that the same bot lists the original task. Open that task in the web interface and compare its history with the saved four records. Ask it to ship five more without repeating the batch code or previous total. The reply should identify the original batch and 37 remaining items. Confirm that the original four records are intact and exactly two records were appended.

For automated turns, pass a stable, distinct `--send-id` for each logical request to the upstream CLI, including when creating the task with `--task new`. Reuse that ID on retries. Match tasks by ID because the UI can open a different conversation by default.
