# Deployment

## Local containers

Install Docker with Compose v2, then run

```sh
docker compose up --build
```

Open http://localhost:3000. The realtime endpoint is http://localhost:3001. MongoDB and Redis are bound to the host loopback interface for local development. Data persists in named volumes. Use `docker compose down` to stop the services while retaining data. The `-v` option deletes the volumes and their contents.

The Compose defaults are for local development only. For an internet-facing deployment set strong, independent `AUTH_SECRET` and `REALTIME_INTERNAL_SECRET` values, enable secure cookies with `AUTH_COOKIE_SECURE=true`, and configure TLS and the public URLs. Never expose the included unauthenticated MongoDB or Redis services to the internet.

## Local Node development

Use Node.js 22.9 or newer and npm. Start MongoDB and Redis with `docker compose up -d mongo redis`, copy `.env.example` to `.env.local`, and set unique secrets. Run `npm ci`, then run `npm run dev` and `npm run realtime:dev` in separate terminals. Both read `.env.local`. The realtime development command watches its source files and restarts the Socket.IO process on changes.

After switching release branches or editing `.env.local`, restart both processes and reload open tabs so the browser and Socket.IO server use the same release and settings. For a production build, run `npm run build` and `npm run start` alongside `npm run realtime`. If using HTTP locally with a production build, set `AUTH_COOKIE_SECURE=false`.

## Public deployment

Deploy the Next.js service and realtime service as independently scalable processes. Place both behind a TLS reverse proxy. Configure WebSocket upgrade forwarding and appropriate idle timeouts for Socket.IO. Set `NEXT_PUBLIC_SOCKET_URL` to the browser-reachable HTTPS realtime origin **before building** the Next.js image because Next.js embeds public variables in the client bundle. Set `REALTIME_ALLOWED_ORIGINS` to the exact browser app origin. Separate multiple allowed origins with commas. Keep `REALTIME_INTERNAL_URL` on a private network and set the same strong `REALTIME_INTERNAL_SECRET` on both services. All instances must share `AUTH_SECRET` and the database. Keep cookies secure and use the same site for app and realtime origins. Verify cookie delivery and CORS through the actual public proxy.

Use a managed MongoDB replica set with authentication, TLS, backups, point-in-time recovery and appropriate indexes. Set `MONGODB_MAX_POOL_SIZE` with the total number of application and realtime processes in mind. Run Redis with authentication, TLS and high availability, and set `REDIS_URL` on every realtime replica. Configure load-balancer affinity if Socket.IO HTTP long polling is enabled. Restrict access to the internal publish endpoint at the network layer as well as by its secret.

## Capacity and operations

Socket.IO with the Redis adapter distributes room events across realtime replicas. In-process state and best-effort publication still require reconciliation from MongoDB after disconnects. Test reconnects, Redis outages, rolling restarts, message ordering and concurrent writes under load before setting capacity targets. Add centralized logs, tracing, rate limits at the edge, alerting, backups and load tests appropriate to the deployment.

Voice and video use browser WebRTC peer connections. Configure a production TURN service for users behind restrictive NATs and firewalls. Set `NEXT_PUBLIC_ICE_SERVERS` before building to a JSON array of RTCIceServer objects, for example `[{"urls":"stun:stun.example.com:3478"},{"urls":"turn:turn.example.com:3478","username":"user","credential":"pass"}]`. This value is public in the browser bundle. For production, implement a server endpoint to issue short-lived TURN credentials and update the voice hook to fetch them. Peer-to-peer mesh bandwidth and CPU grow rapidly with participant count. Large voice rooms require an SFU and associated media infrastructure. Browser permission, HTTPS and device availability affect calling. Do not assume unlimited room capacity.

The current MongoDB guild schema stores membership arrays on guild documents. Very large guilds require a separate membership collection and pagination, and may need sharding and dedicated permission caches. GridFS uploads consume database storage and bandwidth. For high-volume media, introduce object storage, signed URLs, CDN delivery, malware scanning, quotas and retention policies. Validate these changes with real workload measurements.

## Optional LiveKit SFU

For a local SFU, run

```sh
LIVEKIT_URL=ws://localhost:7880 docker compose --profile sfu up --build
```

The app issues room tokens with the local development key and secret. When the URL or credentials are absent, calling uses the peer-to-peer mode. For Node development, start the SFU with `docker compose --profile sfu up -d livekit` and set `LIVEKIT_URL`, `LIVEKIT_API_KEY` and `LIVEKIT_API_SECRET` in `.env.local` using the same values as the container. The local config advertises loopback and is intended for browsers on the Docker host only.

For production, deploy LiveKit Cloud or configure a separate hardened LiveKit deployment. Use a browser-reachable `wss://` URL, strong credentials and TLS. Configure the signaling endpoint (default TCP 7880) behind a TLS proxy, expose the advertised media TCP port (default 7881) and UDP port (default 7882 with UDP mux) or the configured UDP range. Configure a public node IP or external IP discovery, TURN/TLS for restrictive networks, Redis for multi-node deployments, monitoring and firewall rules. The local Compose profile binds ports to loopback and contains development credentials. Pin a tested LiveKit image version or digest for production. See [LiveKit deployment guidance](https://docs.livekit.io/transport/self-hosting/deployment/) and [port requirements](https://docs.livekit.io/transport/self-hosting/ports-firewall/).
