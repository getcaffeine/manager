# caffeine manager: one static binary (the web app inside) on an empty image.
#   docker build -t ghcr.io/getcaffeine/manager .

FROM node:24-alpine AS web
WORKDIR /web
COPY web/package.json web/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY web/ ./
RUN npm run build

FROM rust:1-alpine AS build
RUN apk add --no-cache musl-dev
WORKDIR /src
COPY Cargo.toml Cargo.lock ./
COPY src src
COPY --from=web /web/dist web/dist
RUN cargo build --release --locked
# Where the token is kept: writable whatever --user the container runs as.
RUN mkdir -p /out/state && chmod 1777 /out/state

FROM scratch
COPY --from=build /src/target/release/caffeine-manager /caffeine-manager
COPY --from=build /out /
ENV MANAGER_DATA=/data MANAGER_STATE=/state MANAGER_ADDR=0.0.0.0:7878 MANAGER_URL=http://127.0.0.1:7878
USER 65532:65532
EXPOSE 7878
ENTRYPOINT ["/caffeine-manager"]
