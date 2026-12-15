FROM node:22-alpine
WORKDIR /app
COPY lib.mjs page.mjs server.mjs ./
ENV NODE_ENV=production PORT=3085
EXPOSE 3085
# Runs as root on purpose: it only needs to read and write /var/run/docker.sock.
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:3085/healthz || exit 1
CMD ["node", "server.mjs"]
