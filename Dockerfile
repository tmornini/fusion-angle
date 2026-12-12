FROM denoland/deno:2.9.8 AS builder
ARG RENDER_GIT_COMMIT
ARG RENDER_GIT_REPO_SLUG
ARG FA_COMMIT_LOG_BASE64
WORKDIR /srv
RUN apt-get update \
    && apt-get install -y --no-install-recommends git ca-certificates \
    && rm -rf /var/lib/apt/lists/*
COPY . .
RUN ./bin/build --no-zip render-out/

FROM denoland/deno:2.9.8 AS runtime
WORKDIR /srv
COPY --from=builder /srv/render-out ./render-out
COPY --from=builder /srv/bin/render-host-step.ts /srv/deno.json \
    /srv/deno.lock ./host/
COPY --from=builder /srv/bin/render-rotate-passwords.ts ./host/
USER deno
RUN deno cache --frozen --config ./host/deno.json \
    ./host/render-host-step.ts
RUN deno cache --frozen --config ./host/deno.json \
    ./host/render-rotate-passwords.ts
CMD ["sh", "-c", \
    "cd render-out \
    && export FA_GIT_SHA=\"$RENDER_GIT_COMMIT\" \
    && exec ./fusion-angle serve"]
