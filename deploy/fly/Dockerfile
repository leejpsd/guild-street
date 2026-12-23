# The Guild Street Arbiter on Fly.io: the API and its own agentic site on one origin.
#
# Build context: the repository root. deploy/README.md runs, from the root:
#   fly deploy . --config deploy/fly/fly.toml --dockerfile deploy/fly/Dockerfile \
#     --ignorefile deploy/fly/.dockerignore --ha=false
# Build the sites for production first (GUILD_USE=production npm run build), so
# sites/arbiter/ carries the production addresses and keys.
#
# Only what the server imports or serves goes in. services/arbiter/tests/deploy.test.mjs
# walks the import graph from server.mjs and fails when a file it needs is not copied
# here, or when a COPY could take a private key. No private key is ever in the image: the
# server reads them from the ARBITER_PRIVATE_KEY secret at start, and refuses to start
# without them. Nor is the model relay's provider key: it is the OTARI_API_KEY secret
# (deploy/README.md, "The model relay's key"); without it the relay answers 503.
FROM node:22-alpine

ENV NODE_ENV=production
WORKDIR /app

# "type": "module", so Node loads the .js files below as ES modules (the repository's
# own package.json is not copied).
COPY deploy/fly/package.json ./package.json

# The server and every module it imports (src/rules.js imports the members' rules module,
# which imports the package table).
COPY services/arbiter/server.mjs services/arbiter/server.mjs
COPY services/arbiter/src/ services/arbiter/src/
COPY members/template/member-rules.js members/template/package-kinds.js members/template/

# The public key set, so the server can say at start which keys it holds. Public only.
COPY shared/arbiter-keys.json shared/arbiter-keys.json

# The sites' public addresses: the model relay allows Guild Street's own pages from them
# (services/arbiter/src/llm-relay.mjs, relayOrigins). Public only.
COPY shared/site-addresses.json shared/site-addresses.json

# The arbiter's own agentic site, served on the same origin (src/static-site.mjs).
COPY sites/arbiter/ sites/arbiter/

# Fail the build if a private key file got in after all.
RUN if find /app -name '*.private.jwk.json' -o -name 'arbiter-private-key.json' -o -path '*/arbiter/keys*' | grep -q .; then echo "A private key file is in the image." >&2; exit 1; fi

USER node
EXPOSE 8080
CMD ["node", "services/arbiter/server.mjs", "--host", "0.0.0.0", "--port", "8080"]
