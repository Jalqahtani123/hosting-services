FROM node:22-bookworm-slim
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates python3 python3-requests tzdata \
  && rm -rf /var/lib/apt/lists/* \
  && npm install -g @anthropic-ai/claude-code@2.1.357
# The script and its .env, state and contacts are mounted here at run time.
WORKDIR /app
CMD ["python3", "-u", "/app/wa_claude_bot.py"]
