FROM docker:28-cli AS cli

FROM node:22-bookworm-slim AS reader
COPY --from=cli /usr/local/bin/docker /usr/local/bin/docker
WORKDIR /app
COPY ops/reader.mjs ops/pace.mjs ops/media.exs ./ops/
CMD ["node","ops/reader.mjs"]

FROM node:22-bookworm-slim AS web
WORKDIR /app
COPY docs ./docs
COPY data ./data
COPY server.mjs catalog.mjs ./
USER node
EXPOSE 8774
CMD ["node","server.mjs"]
