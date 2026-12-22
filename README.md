# Barwaqt API

Node.js (ES modules), Express 5, PostgreSQL, Prisma 7. Based on the supplied Barwaqt Workflow PDF and the customer/vendor frontend domains. Application files use names such as `auth.controller.js`, `auth.routes.js`, `auth.service.js`, and `auth.middleware.js`.

## Run locally testing...

Requires Node 22.12+ (tested on Node 24) and PostgreSQL 16+.

```sh
cd server
npm install
cp .env.example .env
```

Edit `.env`: set your PostgreSQL `DATABASE_URL` and a randomly generated `JWT_SECRET` (at least 32 characters). Generate a secret with `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`.

Existing PostgreSQL installations work without Docker. To run the API and PostgreSQL in Docker instead, see [Run with Docker](#run-with-docker).

```sh
npm run db:generate
npm run db:migrate
# Set ADMIN_EMAIL and ADMIN_PASSWORD (12+ characters) in .env first:
npm run db:seed
npm run dev
```

API: `http://localhost:4000/api/v1`. Health: `/health`; database readiness: `/ready`. Seeding creates one administrator and five categories without overwriting existing passwords. Do not keep seed credentials in shared files.

## Run with Docker

Docker runs the API and PostgreSQL 16 together. The API container is named `barwaqt-server` and listens on port 4000. PostgreSQL is available to tools on your machine at **localhost:5433** (database and user `barwaqt`). No Node.js or PostgreSQL install is needed on your machine.

1. Install Docker Desktop, or Docker Engine with the Compose plugin.
2. Pull the latest code.
3. Go to the `server` folder:

   ```sh
   cd server
   ```

4. Optional: copy the example environment file and edit the values you need:

   ```sh
   cp .env.example .env
   ```

   Docker Compose accepts an empty or missing `.env`. It sets `DATABASE_URL` to the `postgres` container automatically, so do not point it at `localhost` for Docker. Set `ADMIN_EMAIL` and `ADMIN_PASSWORD` (12+ characters) before seeding.

5. Build and start both containers:

   ```sh
   docker compose up -d --build
   ```

   The API runs pending database migrations (`prisma migrate deploy`) on every start, then starts the server.

6. Check that the API is ready:

   ```sh
   docker compose ps
   curl http://localhost:4000/ready
   ```

   `docker compose ps` must show `barwaqt-server` and `barwaqt-postgres` as `healthy`. Follow logs with `docker compose logs -f barwaqt-server`.

7. First time only: create the admin user and categories:

   ```sh
   docker compose exec barwaqt-server npm run db:seed
   ```

8. Use the API at `http://localhost:4000/api/v1`.

Common commands:

```sh
# Stop the containers; database and uploads are kept in Docker volumes
docker compose down

# Stop and delete all Docker data for this project
docker compose down -v

# Open a shell in the API container
docker compose exec barwaqt-server sh

# Apply code changes after pulling
docker compose up -d --build
```

Uploaded files are stored in the `barwaqt_uploads` volume, and the database is stored in the `barwaqt_postgres` volume. Pushing code does not push data. Do not commit `.env`; it contains secrets.

## Share the image through Docker Hub

The developer does not need Node.js, npm, PostgreSQL or the source code. They only need Docker. The image contains the API, Node.js and all npm packages. PostgreSQL is also a Docker image, so Docker pulls it too.

### One time: publish the image (you)

1. Create a free account at https://hub.docker.com.
2. Log in on your machine:

   ```sh
   docker login
   ```

3. Go to the `server` folder and build the image:

   ```sh
   cd server
   docker build -t anisuli/barwaqt-server:latest .
   ```

4. Push the image to Docker Hub:

   ```sh
   docker push anisuli/barwaqt-server:latest
   ```

5. Send `docker-compose.deploy.yml` to the other developer. They do not need Git or the source code. You can also put it in a chat message.

Run these two commands again after every code change to publish a new image.

### On the other developer's machine

1. Install Docker Desktop (or Docker Engine with Compose). Nothing else.
2. Save `docker-compose.deploy.yml` in a folder.
3. Open a terminal in that folder and run:

   ```sh
   docker compose -f docker-compose.deploy.yml up -d
   ```

   Docker downloads the API image and the PostgreSQL image by itself. No Node.js, no npm and no database install are needed.
4. Check: `curl http://localhost:4000/ready` must return `{"status":"ready"}`.
5. First time only, create the admin user and categories. For this step, create a `.env` file next to the compose file with `ADMIN_EMAIL` and `ADMIN_PASSWORD` (12+ characters), then run:

   ```sh
   docker compose -f docker-compose.deploy.yml exec barwaqt-server npm run db:seed
   ```

   You can also set the other settings from `.env.example` in that `.env` file if they are needed (for example Firebase or SMTP keys).
6. API address: `http://localhost:4000/api/v1`. Database from their machine: `localhost:5433`, user and database `barwaqt`.
7. To update later, after you push a new image:

   ```sh
   docker compose -f docker-compose.deploy.yml pull
   docker compose -f docker-compose.deploy.yml up -d
   ```

If the Docker Hub repository is private, the other developer must run `docker login` first. Database data and uploads stay in that developer's own Docker volumes. They are not part of the image.

## Architecture

See the [backend architecture diagrams](docs/ARCHITECTURE.md) for application layers, integrations, route responsibilities, and the order/payment flow.

- `prisma/schema.prisma`: relational models and enums (the Prisma equivalent of ORM model definitions).
- `prisma/migrations`: versioned SQL migrations, including stock/amount constraints and one-open-shift uniqueness.
- `src/models`: reusable persistence projections and queries.
- `src/controllers`: HTTP input/output adapters.
- `src/services`: business rules and transactional workflows.
- `src/routes`: versioned route definitions with role guards.
- `src/middlewares`: authentication, authorization, validation, error handling.
- `src/validators`: strict Zod request schemas; unknown properties are rejected.
- `src/config`: validated configuration, Prisma adapter, serializable transactions.
- `tests`: unit and real PostgreSQL integration tests.

## Implemented workflow

1. Customers register; **only administrators create vendors and staff**. Public registration always creates a customer. There is no public vendor approval bypass.
2. Approved vendor products are discoverable by category, city and zone. Vendors manage only their own products.
3. Customer cart/wishlist/addresses/reviews are scoped to the authenticated customer. Reviews require a delivered purchase.
4. COD checkout uses database prices and stock, reserves inventory atomically, validates service zones/coupon limits, and creates one customer order plus vendor orders.
5. Each vendor accepts/rejects independently, prepares items and marks them ready. Rejection/cancellation restores stock once.
6. Dispatch assigns an available on-shift rider. The rider picks up, reports location, and delivers using the customer's six-digit PIN and exact COD amount.
7. Failed deliveries must be retried or returned by dispatch. A retry keeps the same rider/custody; a confirmed return restores inventory and releases the rider.
8. Finance records received rider cash; outstanding cash blocks shift end. Reconciled delivered orders become eligible for settlement.
9. Finance records refunds made externally before settlement, creates a settlement, processes it, then marks it paid with a unique bank/reference identifier. These endpoints record payments; they do not initiate bank transfers.
10. Customer notifications, vendor summaries, administrator reports, order events and audit logs capture the workflow.

## Explicit business rules

- Currency is **PKR**. Every `*Minor` integer is paisa: `125000` means PKR 1,250. No client-calculated totals are accepted.
- Delivery is one configured fee per checkout, proportionally allocated across vendor orders. Coupons are vendor-funded, allocated proportionally; commission is charged on each vendor's discounted product subtotal. Integer rounding remainder is distributed deterministically.
- For a cancelled vendor order, its product amount and allocated delivery fee are not collected. Parent totals preserve the original checkout quote; each child status/total shows the outstanding or fulfilled part. Coupon usage is not released by cancellation.
- COD is collected independently per vendor order. One rider handles one active assignment at a time. A rider can receive another assignment after completing or returning the previous one.
- Cash can be remitted partially. Orders become settlement-eligible only after that rider's entire outstanding balance is reconciled. This conservative policy prevents partially received cash being paid out twice.
- Refunds are restricted to reconciled deliveries not yet linked to a settlement. Refunds cannot exceed the discounted product amount; commission is proportionally reversed and audited. Delivery fees are not refunded by this endpoint. Post-settlement disputes need a separate adjustment process, not mutation of paid history.
- Settlements progress `PENDING → PROCESSED → PAID`. Duplicate cash/payment references and settling the same order twice are rejected.
- Delivery is confirmed by the assigned rider with an uploaded photo of the drop-off; the stored `/api/media/<id>` URL is returned as `proofImage` for admin review. No delivery code is generated or sent to the customer.
- Address availability currently uses exact case-insensitive city/zone matching, not geofencing. Shift break seconds are deducted from working time; breaks do not require a separate approval workflow.

## Authentication and operations

Access JWTs expire after 15 minutes by default. Refresh tokens are random, hashed in PostgreSQL, rotated on refresh, and expire after 30 days. Each access request checks the persisted session and active user. Logout/password changes revoke sessions. Only allowed roles and resource owners can operate on private resources.

Bearer authentication is used; the API does not set authentication cookies. Store tokens appropriately in your frontend/BFF; never store actual passwords or delivery photos in logs. Browser origins are allowlisted. Helmet, bounded JSON bodies, request IDs, strict validation, password hashing and rate limits are configured. Built-in rate limiting is per process; use a shared store at multi-instance deployment. Configure proxy trust explicitly for your deployment rather than accepting arbitrary forwarded IP headers.

## Push notifications (FCM)

When dispatch assigns a ready order, the API notifies the rider. When the shipment status changes (vendor accepts, ready, rider assigned, picked up, delivered, cancelled, failed, returned), the API notifies the customer. Each push goes by Firebase Cloud Messaging to every device the user has registered. Delivery is best effort: a missing Firebase config or a provider error never fails the order action.

Use **one Firebase project** for all apps (customer web, rider web, customer mobile, rider mobile). Inside that project, register each app separately (Web app, Android app, iOS app). The server sends from one service account, and a device token belongs to one user, so the API knows who receives the push.

1. In Firebase Console, create/select a project and add a **Web app** for each web portal (customer and rider).
2. Enable **Cloud Messaging**, generate a **Web Push certificate** key pair, and set it in `server/.env` as `FIREBASE_WEB_VAPID_KEY` (and `FIREBASE_RIDER_WEB_VAPID_KEY`; the VAPID key is the same project-wide key).
3. Set both web apps' public config in `server/.env` only: customer as `FIREBASE_WEB_*` and rider as `FIREBASE_RIDER_WEB_*` (API key, auth domain, storage bucket, messaging sender ID, app ID). `web` reads `GET /api/v1/notifications/config` and `rider_web` reads `GET /api/v1/notifications/config?app=rider`. Neither web app keeps Firebase keys in its own env.
4. In **Project settings → Service accounts**, generate a key. Set `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL` and `FIREBASE_PRIVATE_KEY` in `server/.env` (keep the quoted `\n` line breaks; the API converts them).
5. Run `npm run db:migrate` from `server` to create the `DeviceToken` table.
6. Sign in to the rider app in a browser and press **Enable delivery alerts**. Sign in to the customer app, open Profile → Notifications, and press **Enable order alerts**. Both register the FCM token with `POST /api/v1/notifications/devices`.
7. For mobile apps (customer and rider), the mobile developer downloads `google-services.json` (Android) or `GoogleService-Info.plist` (iOS) for each app from the same Firebase project and puts it in that app. No other keys are needed in the mobile apps and no extra keys are needed in `server/.env`; the shared sender keys send push to both mobile apps. The apps register their FCM token with `POST /api/v1/notifications/devices` using `platform: "ANDROID"` or `"IOS"` (see `complete_api.md` → Mobile app integration).

Push notifications require HTTPS (localhost is exempt) and a browser that supports service workers. On iOS, web push works only for home-screen web apps on iOS 16.4+.

## Frontend integration

The `web` and `vendor_web` authentication and commerce screens call the backend through HttpOnly-cookie proxies. Customer catalog, cart, wishlist, addresses, COD checkout, orders and notifications use persisted API data. Vendor products, order actions, dashboard, settlements and business settings are connected. All commerce amounts use PKR and resource IDs use backend UUIDs. See [complete API reference](complete_api.md) and [frontend integration guide](docs/FRONTEND.md).

Authentication is connected in both frontends; see [authentication setup](docs/AUTH_SETUP.md) for SMTP, Google and Apple credentials. Provider credentials are required for live email/social sign-in. Not connected: online gateways (CARD/JAZZCASH/EASYPAISA return 503), SMS/OTP sign-in, bank transfers, document storage/verification, and warehouse fulfillment. No mock payment success or fake identity verification is exposed. Vendor identity/bank documents should be verified through your chosen provider/storage before production onboarding. The PDF explicitly places warehouse fulfillment in a future phase.

## Verification

```sh
npm run check
npm test
# Use a dedicated database named barwaqt_test; never a production database:
NODE_ENV=test DATABASE_URL=postgresql://.../barwaqt_test JWT_SECRET=<32-or-more-characters> npm run db:migrate
NODE_ENV=test DATABASE_URL=postgresql://.../barwaqt_test JWT_SECRET=<32-or-more-characters> npm run test:integration
```

Integration tests create uniquely named fixtures (they do not truncate databases). They verify ownership/role rejection, multi-vendor checkout, idempotency, concurrent stock protection, coupons, dispatch, PIN failures, COD, refunds, settlements, session rotation and revocation. Remove the dedicated test database when finished.

Framework references: [Prisma PostgreSQL adapter](https://www.prisma.io/docs/orm/v7/core-concepts/supported-databases/postgresql), [Express 5 error handling](https://expressjs.com/en/5x/guide/error-handling/).

## Import existing storefront catalog

Run `npm run db:seed:catalog` after migrations to import the original 218 products and 171 category entries, assigned to a manageable vendor. See [catalog seed instructions](prisma/CATALOG_SEED.md) for images, login credentials, stock, price conventions and repeat-run behavior.

Run `npm run db:seed:brands` to add starter product brands (Apple, Samsung, Xiaomi and others) with bundled logos. The seed copies the PNGs from `prisma/brand-logos` into the server upload store (`uploads/public`), records them as uploads, and stores the same `/uploads/...` URLs that Admin → Brands produces. It is idempotent: uploads are reused, and a logo uploaded by an administrator is never overwritten. Replace logos from Admin → Brands.

## CI/CD

GitHub Actions runs backend tests with PostgreSQL on pushes and pull requests to `main`. Successful pushes to `main` automatically publish tested code to the VPS through SSH, apply pending production migrations, and restart PM2; no server-side `git pull` or manual migration command is needed. See [deployment setup](docs/DEPLOYMENT.md) for secrets, prerequisites and migration handling.

The API trusts forwarded headers only from loopback peers for the same-host Nginx deployment. Remote peers are not trusted. See [Express proxy configuration](https://expressjs.com/en/guide/behind-proxies/).

## Product approval

New vendor products require admin review before publication. Vendors see rejection reasons and can resubmit corrected listings. See [product review API and rollout](docs/PRODUCT_REVIEW.md) for states, re-review rules and the required database migration.

## Private developer API reference

Open `https://api.barwaqt.com/integerate/api/complete_api.md` and enter the shared developer PIN. The server returns the current `complete_api.md` as readable plain text only after a correct form submission. Each access requires the PIN; no URL token or public static copy is created. Share the PIN separately. Responses disable caching and search indexing. Five failed attempts per IP within 15 minutes block further attempts until the window resets (in-memory limits reset on API restart). No new environment variables or database migrations are required for this route. Deploy the backend to make it available.

## Session and support updates

Search popularity requires migration `20261026120000_search_terms`. Support contacts use the existing StorefrontPage table. See complete_api.md for support and search endpoints.

SMS phone signup and admin SMS/WhatsApp campaigns: see [Veevo setup](docs/VEEVO_SETUP.md) and the [API reference](docs/API.md#sms-phone-authentication-veevo). Dummy credentials disable delivery until real provider keys are configured.
