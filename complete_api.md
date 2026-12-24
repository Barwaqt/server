# Barwaqt complete API reference

This document describes the endpoints implemented in `src/app.js` and `src/routes`, including service-level requirements. It describes the Node API directly; the Next.js authentication proxy has a different cookie-based interface.

Last updated: 2026-12-23.

**Release scope:** This documents the checked-out source, not a verification of the live deployment. Product moderation requires migration `20261025120000_product_moderation` and the corresponding backend release. See [rollout instructions](docs/PRODUCT_REVIEW.md). The moderation contract below is authoritative when using older Postman templates.

## Postman and mobile developer quick start

Import [the complete Postman collection](postman/Barwaqt.postman_collection.json) and [the local environment template](postman/Barwaqt.local.postman_environment.json). The collection includes endpoint payloads and explicit order-action/shift/settlement examples. Every request includes its contract description, authentication configuration, and JSON payload where needed.

Select an environment, set `baseUrl` to `https://api.barwaqt.com` (without `/api/v1`; collection paths already include it), set your account email/password, and run login. Login/refresh automatically save tokens; selected create requests capture resource IDs. Duplicate environments per role. Read [the Postman/mobile integration guide](postman/README.md) for setup, variables, workflow order and mobile token handling. Do not run the whole collection blindly: many requests mutate data.

For push notifications, read [Mobile app integration](#mobile-app-integration-android--ios) below: it lists the exact FCM message, the app handler, the test steps and how to read the `[push]` server logs.

This file is the human-readable contract; the collection is its importable request companion. Both describe implemented APIs, not unimplemented features. Marketplace and operations additions are included in the corresponding Postman folder; use resourceId for its path placeholders.

## Connection and conventions

- Production origin: `https://api.barwaqt.com`.
- API base URL: `https://api.barwaqt.com/api/v1`. Endpoint headings below include the full path.
- Send `Content-Type: application/json` for JSON bodies. Protected endpoints require `Authorization: Bearer <accessToken>`.
- `Public` means no token required. `Authenticated` means any active account with a valid session. Other access labels are exact uppercase roles.
- Resource IDs are UUIDs unless an endpoint states otherwise. Parent Order and VendorOrder IDs are customer-facing numbers (`barwaqt-######`). Replace example values with IDs returned by the API; frontend demo product IDs are not valid backend IDs.
- Amounts ending in `Minor` are integer PKR paisa: `125000` means PKR 1,250. Percentages ending in `Bps` use basis points: `1000` means 10%.
- Datetimes are ISO 8601 strings; nullable database fields can be `null`.
- Unless stated otherwise, success is `{ "data": ... }`. Arrays are not automatically paginated envelopes. `204` has no response body.
- Request bodies use strict validation: unknown fields are rejected. Optional does not imply nullable. GET requests and endpoints marked **None** need no body.
- Global rate limit: 300 requests/minute per IP. Each sensitive `/auth` POST action (register, login, forgot-password, reset-password, verify-email, resend-verification, challenge, social, link-provider, change-password, phone-signup, phone-login, phone-verify, phone-resend) also has its own 30 requests/15 minutes per IP budget. Refresh, logout, me and providers use only the global limit. Limit responses are HTTP 429 and may be plain text rather than the JSON error format.
- JSON body limit: 256 KB. Browser origins must be configured in `CORS_ORIGINS`.

### Authentication/session response

Login and social sign-in return:

```json
{"data":{"accessToken":"<JWT>","refreshToken":"<opaque token>","expiresIn":900,"user":{"id":"11111111-1111-4111-8111-111111111111","email":"customer@example.com","phone":"+923001234567","role":"CUSTOMER","firstName":"Ali","lastName":"Khan","profile":{},"active":true,"emailVerifiedAt":"2026-10-12T10:00:00.000Z","createdAt":"2026-10-12T10:00:00.000Z"}}}
```

Registration never returns tokens. It returns `{message, email, verificationSent}`; the account is activated immediately when email delivery is not configured, otherwise the customer must enter the 6-digit code emailed at signup. Login is refused with 403 until the address is verified.

`expiresIn` is seconds and configurable (default 15 minutes). Refresh tokens default to 30 days. Refresh rotates the token: save both new tokens and never reuse the old refresh token. Refresh does not extend the original session expiry. Logout revokes the current session; password change/reset revokes every session. The direct Node API returns tokens in JSON and does not set authentication cookies. Existing Next.js `/api/auth/[action]` proxies store them in HttpOnly cookies; do not mix those endpoints with this API contract.

### Errors

```json
{"error":{"message":"Validation failed","details":[{"path":"email","message":"Invalid email address"}]},"requestId":"<request UUID>"}
```

`details` is optional. Common statuses: `401` missing/expired authentication or invalid credentials; `403` wrong role/ownership; `404` missing resource; `409` duplicate, stock conflict, invalid state, or concurrent update; `422` invalid input/business requirement; `503` unconfigured provider/payment service; `500` unexpected server error. Preserve `requestId` when reporting a failure. Invalid JSON can return 400 and oversized bodies 413.

### Shared validation rules

| Type | Rule |
|---|---|
| text | Trimmed string, 1–200 characters |
| email | Valid email; normalized to lowercase |
| password | 12–72 characters for registration/new passwords |
| phone | Optional leading `+`, followed by 9–15 digits; no spaces |
| UUID | Valid UUID string |
| minor | Integer 0–100,000,000; positive fields must be at least 1 |
| slug | Lowercase letters, digits, hyphens; 1–180 characters |
| pagination | `page` defaults 1, minimum 1; `limit` defaults 20, range 1–100 |

Only use query parameters explicitly documented for each endpoint. Several routes share a broader query validator, but their services ignore unused filters. Unknown query keys are stripped, not applied.

## Endpoint index

| Method | Endpoint | Access |
|---|---|---|
| GET | `/` | Public |
| GET | `/api/v1` | Public |
| GET | `/health` | Public |
| GET | `/ready` | Public |
| GET | `/favicon.ico` | Public |
| POST | `/api/v1/auth/register` | Public |
| POST | `/api/v1/auth/login` | Public |
| POST | `/api/v1/auth/refresh` | Public |
| GET | `/api/v1/auth/providers` | Public |
| POST | `/api/v1/auth/forgot-password` | Public |
| POST | `/api/v1/auth/reset-password` | Public |
| POST | `/api/v1/auth/verify-email` | Public |
| POST | `/api/v1/auth/resend-verification` | Public |
| POST | `/api/v1/auth/challenge` | Public |
| POST | `/api/v1/auth/social` | Public |
| POST | `/api/v1/auth/link-provider` | Authenticated |
| GET | `/api/v1/auth/me` | Authenticated |
| POST | `/api/v1/auth/logout` | Authenticated |
| POST | `/api/v1/auth/change-password` | Authenticated |
| POST | `/api/v1/auth/phone-signup` | Public |
| POST | `/api/v1/auth/phone-login` | Public |
| POST | `/api/v1/auth/phone-verify` | Public |
| POST | `/api/v1/auth/phone-resend` | Public |
| GET | `/api/v1/catalog/homepage` | Public |
| GET | `/api/v1/catalog/support` | Public |
| POST | `/api/v1/catalog/searches` | Public |
| GET | `/api/v1/admin/support` | ADMIN |
| PUT | `/api/v1/admin/support` | ADMIN |
| GET | `/api/v1/admin/settings` | ADMIN |
| PUT | `/api/v1/admin/settings` | ADMIN |
| GET | `/api/v1/admin/search-terms` | ADMIN |
| DELETE | `/api/v1/admin/search-terms` | ADMIN |
| DELETE | `/api/v1/admin/search-terms/:term` | ADMIN |
| GET | `/api/v1/catalog/categories` | Public |
| GET | `/api/v1/catalog/brands` | Public |
| GET | `/api/v1/catalog/products` | Public |
| GET | `/api/v1/catalog/products/:id` | Public |
| GET | `/api/v1/catalog/vendors` | Public |
| GET | `/api/v1/catalog/vendors/top` | Public |
| GET | `/api/v1/catalog/vendors/:vendorId` | Public |
| PATCH | `/api/v1/customer/profile` | CUSTOMER |
| GET | `/api/v1/customer/addresses` | CUSTOMER |
| POST | `/api/v1/customer/addresses` | CUSTOMER |
| PUT | `/api/v1/customer/addresses/:id` | CUSTOMER |
| DELETE | `/api/v1/customer/addresses/:id` | CUSTOMER |
| GET | `/api/v1/customer/cart` | CUSTOMER |
| PUT | `/api/v1/customer/cart/:id` | CUSTOMER |
| GET | `/api/v1/customer/wishlist` | CUSTOMER |
| PUT | `/api/v1/customer/wishlist/:id` | CUSTOMER |
| DELETE | `/api/v1/customer/wishlist/:id` | CUSTOMER |
| PUT | `/api/v1/customer/reviews/:id` | CUSTOMER |
| POST | `/api/v1/orders/quote` | CUSTOMER |
| POST | `/api/v1/orders/checkout` | CUSTOMER |
| GET | `/api/v1/orders` | CUSTOMER, VENDOR, RIDER, ADMIN, DISPATCHER, FINANCE |
| GET | `/api/v1/orders/:id` | CUSTOMER, VENDOR, RIDER, ADMIN, DISPATCHER, FINANCE |
| POST | `/api/v1/orders/:id/actions` | Authenticated; action-specific permissions below |
| POST | `/api/v1/orders/:id/assign` | ADMIN, DISPATCHER |
| PATCH | `/api/v1/orders/:id/location` | RIDER |
| GET | `/api/v1/vendor/profile` | Approved VENDOR |
| PATCH | `/api/v1/vendor/profile` | Approved VENDOR |
| GET | `/api/v1/vendor/dashboard` | Approved VENDOR |
| GET | `/api/v1/vendor/products` | Approved VENDOR |
| POST | `/api/v1/vendor/products` | Approved VENDOR |
| PATCH | `/api/v1/vendor/products/:id` | Approved VENDOR |
| GET | `/api/v1/vendor/settlements` | Approved VENDOR |
| GET | `/api/v1/admin/customers` | ADMIN |
| GET | `/api/v1/admin/customers/:id` | ADMIN |
| DELETE | `/api/v1/admin/customers/:id` | ADMIN |
| GET | `/api/v1/admin/homepage` | ADMIN |
| PUT | `/api/v1/admin/homepage` | ADMIN |
| POST | `/api/v1/admin/vendors` | ADMIN |
| GET | `/api/v1/admin/vendors` | ADMIN |
| GET | `/api/v1/admin/vendors/:id` | ADMIN |
| PATCH | `/api/v1/admin/vendors/:id` | ADMIN |
| GET | `/api/v1/admin/products` | ADMIN |
| PATCH | `/api/v1/admin/products/:id` | ADMIN |
| DELETE | `/api/v1/admin/products/:id` | ADMIN |
| POST | `/api/v1/admin/products/:id/review` | ADMIN |
| GET | `/api/v1/admin/staff` | ADMIN |
| POST | `/api/v1/admin/staff` | ADMIN |
| PATCH | `/api/v1/admin/staff/:id` | ADMIN |
| GET | `/api/v1/admin/categories` | ADMIN |
| POST | `/api/v1/admin/categories` | ADMIN |
| POST | `/api/v1/admin/categories/reorder` | ADMIN |
| PATCH | `/api/v1/admin/categories/:id` | ADMIN |
| DELETE | `/api/v1/admin/categories/:id` | ADMIN |
| GET | `/api/v1/admin/brands` | ADMIN |
| POST | `/api/v1/admin/brands` | ADMIN |
| PATCH | `/api/v1/admin/brands/:id` | ADMIN |
| DELETE | `/api/v1/admin/brands/:id` | ADMIN |
| GET | `/api/v1/admin/coupons` | ADMIN |
| POST | `/api/v1/admin/coupons` | ADMIN |
| PATCH | `/api/v1/admin/coupons/:id` | ADMIN |
| DELETE | `/api/v1/admin/coupons/:id` | ADMIN |
| GET | `/api/v1/admin/reports` | ADMIN |
| GET | `/api/v1/admin/audit-logs` | ADMIN |
| GET | `/api/v1/rider/shifts` | RIDER, ADMIN, DISPATCHER |
| POST | `/api/v1/rider/shifts` | RIDER |
| POST | `/api/v1/finance/remittances` | ADMIN, FINANCE |
| GET | `/api/v1/finance/remittances` | ADMIN, FINANCE |
| GET | `/api/v1/finance/settlements` | ADMIN, FINANCE |
| GET | `/api/v1/finance/settlement-preview` | ADMIN, FINANCE |
| GET | `/api/v1/finance/rider-balances` | ADMIN, FINANCE |
| POST | `/api/v1/finance/settlements` | ADMIN, FINANCE |
| PATCH | `/api/v1/finance/settlements/:id` | ADMIN, FINANCE |
| GET | `/api/v1/finance/refunds` | ADMIN, FINANCE |
| POST | `/api/v1/finance/orders/:id/refunds` | ADMIN, FINANCE |
| GET | `/api/v1/notifications` | Authenticated |
| GET | `/api/v1/notifications/config` | Public |
| GET | `/api/v1/notifications/badges` | Authenticated |
| PATCH | `/api/v1/notifications/:id/read` | Authenticated |
| POST | `/api/v1/notifications/devices` | Authenticated |
| DELETE | `/api/v1/notifications/devices` | Authenticated |
| GET | `/api/v1/payments/accounts` | CUSTOMER, ADMIN, FINANCE |
| PUT | `/api/v1/payments/accounts` | ADMIN |
| GET | `/api/v1/payments` | CUSTOMER, ADMIN, FINANCE |
| POST | `/api/v1/payments/orders/:id/submissions` | CUSTOMER |
| POST | `/api/v1/payments/submissions/:id/review` | ADMIN, FINANCE |
| GET | `/api/v1/payments/gateways` | ADMIN, FINANCE |
| PUT | `/api/v1/payments/gateways/:gateway` | ADMIN |
| POST | `/api/v1/payments/orders/:id/gateway` | CUSTOMER |
| POST | `/api/v1/payments/gateway/callback/:gateway` | Public (provider post back) |
| GET | `/api/v1/delivery/slots` | CUSTOMER, ADMIN, DISPATCHER |
| POST | `/api/v1/delivery/slots` | ADMIN, DISPATCHER |
| PATCH | `/api/v1/delivery/slots/:id` | ADMIN, DISPATCHER |
| GET | `/api/v1/returns` | CUSTOMER, VENDOR, ADMIN, FINANCE, DISPATCHER |
| GET | `/api/v1/returns/:id` | CUSTOMER, VENDOR, ADMIN, FINANCE, DISPATCHER |
| POST | `/api/v1/returns` | CUSTOMER |
| POST | `/api/v1/returns/:id/actions` | ADMIN, DISPATCHER |
| POST | `/api/v1/uploads` | ADMIN, Approved VENDOR, RIDER |
| GET | `/api/v1/uploads` | ADMIN, Approved VENDOR, RIDER |
| GET | `/api/v1/uploads/:id/content` | Public for IMAGE; owner or ADMIN for DOCUMENT |
| DELETE | `/api/v1/uploads/:id` | Owner (Approved VENDOR, RIDER) or ADMIN |

## System endpoints
### GET /

**Access:** Public.

**Body:** None.

**Success:** 200; unwrapped `{name, version, message, endpoints}` API discovery object.

### GET /api/v1

**Access:** Public.

**Body:** None.

**Success:** 200; unwrapped `{name, version, message, endpoints}` API discovery object.

### GET /health

**Access:** Public.

**Body:** None.

**Success:** 200; `{"status":true,"message":"Barwaqt API is Running..."}`.

Liveness only; does not check the database.

### GET /ready

**Access:** Public.

**Body:** None.

**Success:** 200; `{"status":"ready"}`.

Runs a database query; database errors use the error handler.

### GET /favicon.ico

**Access:** Public.

**Body:** None.

**Success:** 204; empty body.

## Authentication

### POST /api/v1/auth/register

**Access:** Public.

**Example JSON body:**

```json
{
  "email": "customer@example.com",
  "password": "ExamplePass123!",
  "firstName": "Ali",
  "lastName": "Khan",
  "phone": "+923001234567"
}
```

**Success:** 201; `data: {message, email, verificationSent}`. No access or refresh tokens are returned. When email delivery is not configured, the account is already activated and `verificationSent` is `false`. When SMTP is configured (`SMTP_HOST` and `SMTP_FROM`), `verificationSent` is `true` and the customer must enter the 6-digit verification code before signing in.

Required: email, password, firstName. Optional: lastName (trimmed, max 200; empty allowed), phone. Always creates CUSTOMER. Vendors/staff are created by ADMIN; a `role` field is rejected. The account is deleted if the verification email cannot be sent, so the customer can simply retry.

### POST /api/v1/auth/login

**Access:** Public.

**Example JSON body:**

```json
{
  "identity": "customer@example.com",
  "password": "ExamplePass123!"
}
```

**Success:** 200; session response.

Both fields required. identity is an email or exact phone string (text); password 1–72 characters. Supports all roles; check returned user.role to choose the portal. Password login itself does not enforce vendor approval; vendor routes do.

If the account has not verified its email, login returns 403 with `Verify your email address before signing in. Request a new verification code if it expired.` Use `resend-verification` and then `verify-email`. Administrator-provisioned vendors and staff are created verified, so this normally affects only customer signups.

### POST /api/v1/auth/refresh

**Access:** Public.

**Example JSON body:**

```json
{
  "refreshToken": "<opaque refresh token from login>"
}
```

**Success:** 200; `data: {accessToken, refreshToken, expiresIn}` (no user).

refreshToken is required, 32–200 characters. Serialize refresh calls to avoid reusing a rotated token.

### GET /api/v1/auth/providers

**Access:** Public.

**Body:** None.

**Success:** 200; `data: {googleClientId, appleClientId, appleRedirectUri, passwordReset}`.

Client IDs/redirect URI are public configuration strings; empty strings mean unconfigured. passwordReset is a boolean configuration check, not proof of SMTP connectivity.

### POST /api/v1/auth/forgot-password

**Access:** Public.

**Example JSON body:**

```json
{
  "email": "customer@example.com",
  "portal": "customer"
}
```

**Success:** 200; `data: {message: "If an eligible account exists, a password-reset link will be emailed shortly."}`.

email required; portal customer/vendor, defaults customer. Only active matching-role accounts receive email. SMTP configuration is required (503 if missing). Link is `<portal URL>/reset-password#token=<token>`, expires in 20 minutes. The API never returns the reset token.

### POST /api/v1/auth/reset-password

**Access:** Public.

**Example JSON body:**

```json
{
  "token": "<token extracted from email URL fragment>",
  "newPassword": "NewExamplePass123!"
}
```

**Success:** 200; `data: {message: "Your password has been changed. Sign in with your new password."}`.

Both required. token 32–200 characters; newPassword 12–72. Single use; invalid/expired links return 422. Clears all reset tokens and sessions for the user.

### POST /api/v1/auth/verify-email

**Access:** Public.

**Example JSON body:**

```json
{
  "code": "482913"
}
```

**Success:** 200; `data: {message: "Email verified. You are signed in.", email: "customer@example.com", accessToken, refreshToken, expiresIn, user}` — the same session payload login returns, so the customer is signed in as soon as the code is accepted. The Next.js proxy stores it in HttpOnly cookies.

code required, exactly six digits. The signup and resend emails carry the code, and the form that submits it is `<WEB_URL>/verify-email` for customers and `<VENDOR_WEB_URL>/verify-email` for vendors. Codes expire after 15 minutes; issuing a new code invalidates the previous one. Verification is single use and removes every verification code for that account. Invalid or expired codes return 422, as does a payload that is not six digits; disabled accounts return 403. Sessions started by verification are independent, so the same email and password still sign in from any other device. When email is configured, a welcome email is sent on a best-effort basis.

### POST /api/v1/auth/resend-verification

**Access:** Public.

**Example JSON body:**

```json
{
  "email": "customer@example.com"
}
```

**Success:** 200; `data: {message: "If this account needs verification, a new verification code will be emailed shortly."}`.

email required. The response is deliberately generic and does not reveal whether the account exists. A new 15-minute code is sent only for an active, unverified account when SMTP is configured; otherwise no email is sent. The code invalidates any previous verification code. This action has its own rate-limit budget, separate from login.

### POST /api/v1/auth/challenge

**Access:** Public.

**Example JSON body:**

```json
{
  "provider": "google"
}
```

**Success:** 200; `data: {nonce: "<opaque challenge>"}`.

provider required: google/apple. Challenge expires after five minutes. Provider must be configured (503 otherwise). Pass this nonce to the provider SDK so it is included in the signed ID token.

### POST /api/v1/auth/social

**Access:** Public.

**Example JSON body:**

```json
{
  "provider": "google",
  "credential": "<provider-issued signed ID token>",
  "nonce": "<nonce from challenge endpoint>",
  "portal": "customer"
}
```

**Success:** 200; session response.

Required: provider google/apple, credential (20–10,000 characters), nonce (32–200). portal customer/vendor defaults customer. Use an ID token, not an OAuth access token or authorization code. Signature, issuer/audience, verified email and matching nonce are checked. Successful challenges are single use. New identities create CUSTOMER only and are marked email-verified because the provider has verified the address. Existing email without provider link returns 409; sign in with password and link explicitly. Vendor identities must already be linked to an admin-created, approved vendor.

### POST /api/v1/auth/link-provider

**Access:** Authenticated.

**Example JSON body:**

```json
{
  "provider": "google",
  "credential": "<provider-issued signed ID token>",
  "nonce": "<nonce from challenge endpoint>",
  "portal": "customer"
}
```

**Success:** 200; `data: {message: "Google account linked. You can now use it to sign in."}` (Apple wording for Apple).

Same payload validation/challenge flow as social sign-in. Provider email must match the signed-in account email. A provider linked elsewhere returns 409. Does not issue a new session.

### GET /api/v1/auth/me

**Access:** Authenticated.

**Body:** None.

**Success:** 200; `data: PublicUser` (see response fields below).

### POST /api/v1/auth/logout

**Access:** Authenticated.

**Body:** None.

**Success:** 204; empty body.

Revokes only the session associated with the supplied access token.

### POST /api/v1/auth/change-password

**Access:** Authenticated.

**Example JSON body:**

```json
{
  "currentPassword": "ExamplePass123!",
  "newPassword": "NewExamplePass123!"
}
```

**Success:** 200; `data: {message: "Password changed. Sign in again."}`.

Both required. currentPassword max 72; newPassword 12–72. Revokes all sessions, including the current one.

## Public catalog

### GET /api/v1/catalog/homepage

**Access:** Public.

**Body/query:** None. The response is sent with `Cache-Control: no-store`.

**Success:** 200; `data: {content, version, updatedAt}`. `version` is a positive integer that increments on every publish; `updatedAt` is the server publish time. Returns 503 when the homepage row is missing (apply migrations and publish homepage content).

`content` is the complete homepage document. All nested objects are strict; unknown fields are rejected when publishing. `flash.endsAt` accepts an ISO date-time or null; the storefront shows the countdown only while that time is in the future. `flash.discountPercent` is an optional integer 0–90 (default 0) applied to the prices shown on the flash deal cards. `href` is always an internal path beginning `/` (never `//`, and without backslashes, spaces or control characters). `image` is an HTTPS URL or an internal path.

| Field | Shape |
|---|---|
| `heroMain`, `heroSide` | `{enabled, slides:[panel]}`; up to 12 slides. A legacy single-panel value is normalized to this shape. |
| `topCategories`, `popularCategories`, `moreCategories` | `{enabled, title, linkLabel, href, items:[{label, icon, categorySlug}]}`; up to 16 items. `icon` may be a glyph or an image URL — see the icon rendering rules below. |
| `featured` | `{enabled, title, badge, description, linkLabel, href, items:[card], promos:[{eyebrow, title, description, linkLabel, href}]}`; up to 8 cards and 2 promos. |
| `flash` | `{enabled, title, description, categorySlug, linkLabel, productIds, endsAt, discountPercent}`. `endsAt` is an optional ISO date-time for the "ENDS IN" countdown; null/absent hides the timer. `discountPercent` is an optional integer 0–90 (default 0) shown as an extra reduction on the flash deal cards, on top of each product's own compare-at price. It is display-only: cart, quote and checkout still use the product's normal selling price. |
| each `productRows[]` | `{enabled, title, description, categorySlug, linkLabel, productIds}`; `productRows` max 20; `productIds` max 30 UUIDs. |
| `banners` | `{enabled, items:[card]}`; up to 6 cards. |
| `productPromos` | `{enabled, items:[productPromo]}`; up to 4 items. Clickable banners under the product details gallery. |
| `upgrade` | panel. |
| `benefits` | `{enabled, items:[{icon, title, description}]}`; up to 8 items. `icon` follows the same glyph-or-image rule as category icons. |
| `searches` | `{enabled, title, terms:[text]}`; up to 100 terms. |
| `footer` | `{columns:[{title, links:[{label, href}]}], title, description, linkLabel, href, copyright, paymentLabel}`; up to 6 columns and 12 links per column. |

`featured` is the **"Top Picks Near You"** block. `items` there are CMS fallback cards only: the storefront replaces them with live ranked vendors from `GET /catalog/vendors/top` (see below) and uses `items` when that list comes back empty. Mobile apps should do the same — render `title`, `badge`, `description` and `linkLabel`/`href` from `featured`, and the vendor row from `/catalog/vendors/top`.

`panel` is `{enabled, eyebrow, title, highlight, description, image, alt, linkLabel, href}`. `card` is `{title, description, image, alt, linkLabel, href}`. `productPromo` is `{image, alt, href}` — one banner shown on the product details page, linked to `href`. `icon` is 1–2,000 characters: either a short glyph (an emoji or symbol such as `🛒`, `✿`, `◇`) or an image URL. Title, link label, alt and copyright are 1–160 characters; eyebrow is max 100; highlight is max 160; descriptions are max 1,000; featured badge is max 100; payment label is max 200; image URLs are max 2,000. `categorySlug` uses lowercase letters, digits and hyphens; `all-products` is accepted as a category sentinel.

**Icon rendering:** an icon is an image when it starts with `http://`, `https://`, `/api/media/`, `/uploads/`, `/shop/`, `/category/` or `/product/`; otherwise it is text and must be rendered as a glyph. Storefronts and mobile apps should follow the same rule, render image icons with `object-fit: contain` inside the existing circular/tile badge, and use an empty `alt` because the adjacent label already names the item. Uploaded icons come from `POST /api/v1/uploads` (kind IMAGE) and are normally absolute HTTPS URLs; older records may hold `/api/media/<upload UUID>`. Upload a square PNG, JPEG or WebP (5 MB maximum): these tiles render at roughly 20–32 px, so simple artwork reads best.

Publishing validates referenced category slugs and featured products. See `PUT /api/v1/admin/homepage`.

A homepage document published before `productPromos` existed is returned with two default banners, so the field is always present in responses.

### GET /api/v1/catalog/categories

**Access:** Public.

**Body:** None.

**Success:** 200; `data: Category[]`, sorted by `position` ascending with name as the tie-break (the admin-managed storefront navigation order). Unordered legacy categories share position 0 and therefore stay alphabetical.

No pagination or separate hierarchy endpoint. Nullable parentSlug describes the hierarchy. productIds contains published products explicitly assigned to the collection.

### GET /api/v1/catalog/brands

**Access:** Public.

**Query:** page, limit (default 20, max 100); optional search (name contains, case-insensitive).

**Body:** None.

**Success:** 200; `data: Brand[]`, sorted by name. This route returns a plain array rather than a paginated wrapper. Each brand is `{id,name,slug,image,description,createdAt,updatedAt}`. `image` is null when no logo is set; otherwise it is an HTTPS URL or a `/uploads/...` path served by the API. Used by the vendor product form and the storefront brand strip. Example: `/api/v1/catalog/brands?search=sam&limit=100`.

### GET /api/v1/catalog/products

**Access:** Public.

**Query:** page, limit; optional search (name contains, case-insensitive), city and zone (exact case-insensitive vendor match), categoryId UUID, vendorId UUID, brandId UUID. String filters max 100. Optional minPriceMinor/maxPriceMinor (integer 0–100,000,000; min must not exceed max), inStock=true to require stock > 0 (false means no stock restriction), deals=true to return only products with an active discount (`discountPercent` > 0; false or omitted means no restriction), sort=newest/price-asc/price-desc/name/rating/recommended (default newest). `rating` orders by average review score, then review count, then newest. `recommended` uses the same weighted score as top vendors: the rating is pulled towards the 4.2 platform average until the product has enough reviews, then review and delivered-sale counts are added, with sales, rating and newest as tie-breakers. Rating and recommendation sorts rank the whole filtered result before applying page/limit, so `total` and every page are consistent. brandId, categoryId, deals, price, search and inStock filters combine. For the app-side mapping of each filter and sort control, see "Catalog, filters and return detail" under Mobile app integration.

**Body:** None.

**Success:** 200; `data: {items: Product[], total, page, limit}`. Each item includes category, brand (the related Brand object, or null when unassigned), vendor `{id,name,city,zone,logo}`; `logo` is null when the vendor has not uploaded one, pricing fields `priceMinor` (selling price), optional `compareAtPriceMinor` (original price before discount) and `discountPercent` (integer 0–99; null if no discount), plus `variants` ordered oldest first (up to 50 rows `{id,name,priceMinor,compareAtPriceMinor,stock,image,options}`; empty when the product has none). Cards show the lowest variant price, original compare price if discounted, and the summed variant stock. Delivery fields are set per product: the item advertises express only while `expressDelivery` is true, promised in `expressEtaMinutes` minutes, and standard within `standardDeliveryDays` (1–7) days. Each item also carries `rating` (average review score rounded to one decimal, 0 when unreviewed), `reviewCount` (number of reviews), and `soldCount` (quantity sold on DELIVERED vendor orders), so cards can show `★ 4.8 (420)` without a second request. Rank "best sellers" client-side by `soldCount` descending, then `rating` and `reviewCount`, to surface products that actually sell well. When compareAtPriceMinor > priceMinor, storefronts show the original price struck through alongside the discounted selling price.

Only APPROVED, active products from APPROVED vendors are returned; default sorting is newest first. Example: `/api/v1/catalog/products?page=1&limit=20&search=rice&city=Lahore&zone=Gulberg`.

`stock` is the exact on-hand count. It is returned for cart limits and availability checks, but customer-facing surfaces (product cards, product details, cart) present it only as in stock or out of stock — the count is never shown to shoppers.

### GET /api/v1/catalog/products/:id

**Access:** Public.

**Body:** None.

**Success:** 200; `data: Product` with category, brand (the related Brand object, or null), vendor `{id,name,city,zone,logo}` (`logo` nullable), product-level delivery fields as in the listing, `variants` ordered oldest first (up to 50 rows `{id,name,priceMinor,stock,image,options}`; empty when the product has none), and up to 50 newest reviews `{rating,comment,createdAt}`, plus `rating` (average over those reviews, one decimal) and `reviewCount` (total reviews, not capped at 50). Stock follows the same rule as the listing: exact count in the payload, in-stock/out-of-stock only in the UI.

The customer image gallery shows `images` first, then each variant's `image` appended in variant order and de-duplicated against the product images, so vendor variant/color photos are browsable without selecting the variant. Selecting a variant still switches the main image to that variant's photo.

id is product UUID. Pending, rejected or inactive products, and products from suspended vendors, return 404.

## Customer profile, addresses, cart, wishlist, reviews

### PATCH /api/v1/customer/profile

**Access:** CUSTOMER.

**Example JSON body:**

```json
{
  "firstName": "Ali",
  "lastName": "Khan",
  "phone": "+923001234567",
  "profile": {
    "birthday": "1995-06-20",
    "gender": "Male",
    "nationality": "Pakistani",
    "tourist": false
  }
}
```

**Success:** 200; `data: PublicUser`.

All fields optional. firstName text; lastName max 100; phone shared format. profile allows only birthday (ISO YYYY-MM-DD), gender Male/Female/Other, nationality max 100, tourist boolean. Supplied profile replaces the stored JSON object; send retained fields too. Cannot change email or role here.

### GET /api/v1/customer/addresses

**Access:** CUSTOMER.

**Body:** None.

**Success:** 200; `data: Address[]`, own addresses newest first.

### POST /api/v1/customer/addresses

**Access:** CUSTOMER.

**Example JSON body:**

```json
{
  "kind": "Home",
  "firstName": "Ali",
  "lastName": "Khan",
  "phone": "+923001234567",
  "city": "Lahore",
  "zone": "Gulberg",
  "street": "Main Boulevard",
  "building": "Building A",
  "apartment": "Flat 12",
  "directions": "Call on arrival",
  "latitude": 31.52,
  "longitude": 74.35
}
```

**Success:** 201; `data: Address`.

Required: firstName, phone, city, zone, street. Optional: kind Home/Work/Other (default Home), lastName max 100 (default empty), building max 200, apartment max 100, directions max 500 (these default empty), latitude −90…90, longitude −180…180. Other required strings use text rules.

### PUT /api/v1/customer/addresses/:id

**Access:** CUSTOMER.

**Example JSON body:**

```json
{
  "kind": "Home",
  "firstName": "Ali",
  "lastName": "Khan",
  "phone": "+923001234567",
  "city": "Lahore",
  "zone": "Gulberg",
  "street": "Main Boulevard",
  "building": "Building A",
  "apartment": "Flat 12",
  "directions": "Call on arrival",
  "latitude": 31.52,
  "longitude": 74.35
}
```

**Success:** 200; `data: Address`.

id is owned address UUID. Full validated address input required, not a partial PATCH. Required: firstName, phone, city, zone, street. Optional: kind Home/Work/Other (default Home), lastName max 100 (default empty), building max 200, apartment max 100, directions max 500 (these default empty), latitude −90…90, longitude −180…180. Other required strings use text rules.

### DELETE /api/v1/customer/addresses/:id

**Access:** CUSTOMER.

**Body:** None.

**Success:** 204; empty body.

Only deletes an owned address. Missing/non-owned IDs also return 204.

### GET /api/v1/customer/cart

**Access:** CUSTOMER.

**Body:** None.

**Success:** 200; `data: CartItem[]`, each including product, product.vendor `{id,name,status,city,zone}` and the selected `variant` (`null` when the product has no variants). A cart row stores at most one variant per product; choosing another variant replaces the row's variant.

No totals envelope; checkout calculates authoritative prices and totals.

### PUT /api/v1/customer/cart/:id

**Access:** CUSTOMER.

**Example JSON body:**

```json
{
  "quantity": 2,
  "variantId": "22222222-2222-4222-8222-222222222222"
}
```

**Success:** 200; `data: {userId,productId,quantity,variantId}`; quantity 0 returns `data: {count}`.

id is PRODUCT UUID, not cart item ID. quantity required integer 0–99. Sets absolute quantity, not an increment. Zero removes the item. variantId is optional for products without variants and required when the product has variants; it must belong to that product. Positive quantities require active product, approved vendor and sufficient stock of the selected variant (or of the product when it has no variants). Cart does not reserve stock.

### GET /api/v1/customer/wishlist

**Access:** CUSTOMER.

**Body:** None.

**Success:** 200; `data: WishlistItem[]`, each `{userId,productId,product}`.

### PUT /api/v1/customer/wishlist/:id

**Access:** CUSTOMER.

**Body:** None.

**Success:** 200; `data: {userId,productId}`.

id is product UUID. Idempotently saves an active product from an approved vendor.

### DELETE /api/v1/customer/wishlist/:id

**Access:** CUSTOMER.

**Body:** None.

**Success:** 204; empty body.

id is product UUID. Idempotently removes the caller’s wishlist item.

### PUT /api/v1/customer/reviews/:id

**Access:** CUSTOMER.

**Example JSON body:**

```json
{
  "rating": 5,
  "comment": "Arrived on time and in good condition."
}
```

**Success:** 200; `data: Review`.

id is product UUID. Both fields required: rating integer 1–5, comment trimmed 1–2,000. Requires a DELIVERED purchase of the product. Creates or updates the caller’s single review for that product.

## Orders and delivery

### POST /api/v1/orders/checkout

**Access:** CUSTOMER.

**Example JSON body:**

```json
{
  "addressId": "11111111-1111-4111-8111-111111111111",
  "couponCode": "WELCOME10",
  "paymentMethod": "COD",
  "deliveryOption": "EXPRESS"
}
```

**Success:** 201; `data: Order` including `vendorOrders`, their items and events, plus `isWspan: Boolean`, `cancelledShipments: Int`, `deliveryOption` (`EXPRESS` or `STANDARD`) and `deliveryEtaMinutes`. Each `VendorOrder` snapshots the same option with that vendor's own promised ETA. Replaying the same request also returns 201.

Delivery option: `deliveryOption` is optional and defaults to `STANDARD`. `EXPRESS` is only accepted when every product in the purchase offers express delivery; otherwise the request returns 422 (`Express delivery is not available for every product in this order`). Each child order's ETA is the slowest product in that vendor's group. The delivery fee is the admin-configured fee for the chosen option: Standard uses `deliveryFeeMinor`, Express uses `expressDeliveryFeeMinor`. The chosen option and ETA are snapshotted on the parent order and on each child order, so later product changes never rewrite placed orders. Each item snapshots `variantId` and `variantName` (both null for a product without variants) alongside the variant's `unitPriceMinor`, so later variant edits or deletion never rewrite placed orders.

WSPAN flag: at checkout the server counts the customer's cancelled child orders (`VendorOrder.status = CANCELLED`). If the count is 2 or more, the new parent order is flagged `isWspan: true` with `cancelledShipments` set to that count, routing it to the separate WSPAN section (see `GET /api/v1/orders` `section` filter); otherwise `isWspan: false`. The flag is decided server-side from cancellation history at checkout time — the request payload is unchanged, and no client can set it. Existing orders keep their flag; cancelling an order after checkout does not re-flag it.

Required header: `Idempotency-Key: checkout-20261012-001` (8–100 letters, digits, hyphen or underscore). addressId required; optional productIds is an array of 1–100 product UUIDs from the authenticated customer’s cart (omit to purchase the entire cart); couponCode optional max 30; paymentMethod defaults COD. JAZZCASH/EASYPAISA pay online on the provider page when the gateway is enabled and configured (payment stays AWAITING_ONLINE until the callback, and the order cannot be accepted before that); otherwise they use the configured active platform transfer account and require admin verification. BANK_TRANSFER always uses the manual transfer path. Disabled methods and CARD return 503. See Central platform payments. Uses the server cart (1–100 distinct products), owned address, current prices/stock. Customers can purchase products from any vendor nationwide across Pakistan without city or zone restrictions. Reserves stock, applies coupon and configured delivery fee, splits into one child order per vendor, and removes only purchased cart items atomically; unchecked items remain. Retry the identical payload with the same key; changed payload returns 409. Start a new purchase with a new key. No delivery code is generated: riders confirm delivery with an uploaded photo.

### GET /api/v1/orders

**Access:** CUSTOMER, VENDOR, RIDER, ADMIN, DISPATCHER, FINANCE.

**Query:** page, limit; status filters child orders for non-customers; for customers it returns parent orders having at least one matching child (all children remain included). `section=wspan` returns only WSPAN orders (customers with 2+ prior cancellations, see checkout) and `section=regular` returns all other orders; omit for both. `search` (max 100) matches order ID by case-insensitive contains: for staff it matches the shipment (`VendorOrder`) ID or the parent `Order` ID; for customers it matches the parent `Order` ID. Other shared filters are ignored. Status: NEW/PREPARING/READY/ASSIGNED/PICKED_UP/DELIVERED/FAILED/CANCELLED/RETURNED.

**Body:** None.

**Success:** 200; `data: Order[]` for CUSTOMER, `data: VendorOrder[]` for all other roles.

Customer sees own parent orders with children/items/events. Vendor sees own children; rider sees assigned children; admin/dispatch/finance see all children. Non-customer rows include items, events, and order `{address,currency,paymentMethod,isWspan,cancelledShipments}`. Every order item includes `{id,productId,variantId,variantName,name,image,quantity,unitPriceMinor}`; `variantId` is null after the variant is deleted and `variantName` retains the snapshot. Customer parent orders include `isWspan` and `cancelledShipments` at the top level. Newest first. No total-count envelope. WSPAN orders use the same accept/reject/ready actions as regular orders (`POST /api/v1/orders/:id/actions`); only the `section` filter and the flag/badge differ.

### GET /api/v1/orders/:id

**Access:** CUSTOMER, VENDOR, RIDER, ADMIN, DISPATCHER, FINANCE.

**Body:** None.

**Success:** 200; `data: Order` for CUSTOMER; `data: VendorOrder` for other roles, with relations as in the list.

CUSTOMER supplies parent Order.id. All other roles supply child VendorOrder.id. Order and vendor-order IDs are customer-facing numbers (`barwaqt-` plus six digits, e.g. `barwaqt-482913`), unique across both tables; they are not UUIDs. Ownership restrictions match the list. Parent orders do not have a single status: inspect vendorOrders[].status.

### POST /api/v1/orders/:id/actions

**Access:** Authenticated; action-specific permissions below.

**Example JSON body:**

```json
{
  "action": "deliver",
  "proofImage": "/api/media/6f1c2a9e-0d4b-4c1e-9a5d-2b7c8e3f1a60",
  "cashCollectedMinor": 130000
}
```

**Success:** 200; `data: VendorOrder` scalar fields (without items/events).

Always supply child VendorOrder.id, including customer cancellation. Required action; optional reason trimmed 3–500, proofImage is the `/api/media/<upload UUID>` URL of an IMAGE the rider uploaded, cashCollectedMinor nonnegative minor integer. The action table below specifies conditional requirements. Example values are placeholders: use your own uploaded photo URL and the child totalMinor.

### Order action payloads and transitions

Every row uses `POST /api/v1/orders/:id/actions` with the child order number (`barwaqt-######`).

| Action | Allowed actor | Required current status | Next status | JSON payload |
|---|---|---|---|---|
| accept | Owning approved VENDOR | NEW | PREPARING | `{"action":"accept"}` |
| reject | Owning approved VENDOR | NEW | CANCELLED | `{"action":"reject","reason":"Item unavailable"}` |
| ready | Owning approved VENDOR | PREPARING | READY | `{"action":"ready"}` |
| cancel | Owning CUSTOMER or ADMIN | NEW | CANCELLED | `{"action":"cancel"}` |
| pickup | Assigned RIDER | ASSIGNED | PICKED_UP | `{"action":"pickup"}` |
| deliver | Assigned RIDER | PICKED_UP | DELIVERED | `{"action":"deliver","proofImage":"/api/media/<upload UUID>","cashCollectedMinor":130000}` |
| fail | Assigned RIDER | ASSIGNED or PICKED_UP | FAILED | `{"action":"fail","reason":"Customer unavailable"}` |
| retry | ADMIN or DISPATCHER | FAILED | ASSIGNED | `{"action":"retry"}` |
| return | ADMIN or DISPATCHER | FAILED | RETURNED | `{"action":"return","reason":"Returned to vendor"}` |

Delivery requires proofImage to reference an IMAGE uploaded by that rider and cashCollectedMinor to equal the **child** totalMinor exactly; a missing, malformed or foreign photo URL returns 422. The stored URL is returned as `proofImage` on the delivered child order for admin and dispatch review. Cancellation/return restores stock. Retry retains the assigned rider and requires pickup again. FAILED deliveries keep the rider busy; completed/cancelled/returned deliveries release the rider when no active assignments remain. Returns here concern failed deliveries, not customer returns after delivery. Refunds have a separate finance endpoint.

### POST /api/v1/orders/:id/assign

**Access:** ADMIN, DISPATCHER.

**Example JSON body:**

```json
{
  "riderId": "11111111-1111-4111-8111-111111111111"
}
```

**Success:** 200; `data: VendorOrder` scalar fields.

id is the child order number (`barwaqt-######`). Order must be READY. riderId required UUID for active RIDER on an AVAILABLE open shift. Sets ASSIGNED and marks rider BUSY.

### PATCH /api/v1/orders/:id/location

**Access:** RIDER.

**Example JSON body:**

```json
{
  "latitude": 31.52,
  "longitude": 74.35
}
```

**Success:** 200; `data: {updated: true}`.

id is the assigned child order number (`barwaqt-######`) in ASSIGNED or PICKED_UP state. Both coordinates required (latitude −90…90; longitude −180…180). Updates locationAt. No active matching assignment returns 404.

## Vendor portal

### GET /api/v1/vendor/profile

**Access:** Approved VENDOR.

**Body:** None.

**Success:** 200; `data: Vendor`.

All endpoints in this section require the caller’s vendor status APPROVED.

### GET /api/v1/vendor/dashboard

**Access:** Approved VENDOR.

**Body:** None.

**Success:** 200; `data: {currency:"PKR",products,orders,delivered,recent,productStatus,sales,topProducts,pendingPayableMinor}`.

products is a count. orders is `[{status,_count}]`. delivered is `{_sum:{subtotalMinor,commissionMinor,payableMinor}}` (sums can be null). recent contains up to 10 `{id,status,totalMinor,createdAt}` child orders.

`productStatus` contains `{active,inactive,outOfStock}` counts. `sales` contains 30 UTC days of `{date:"YYYY-MM-DD",totalMinor}` delivered gross sales, including zero days. `topProducts` contains up to five `{id,name,image,sold,totalMinor}` products ranked by delivered quantity; `totalMinor` is delivered gross item revenue. `pendingPayableMinor` sums delivered child-order payables not yet in a PAID settlement (cash reconciliation is still required before payout). All results are scoped to the authenticated vendor.

### GET /api/v1/vendor/products

**Access:** Approved VENDOR.

**Query:** page, limit; optional search (case-insensitive name contains), categoryId UUID and reviewStatus (`PENDING`, `APPROVED`, `REJECTED`).

**Body:** None.

**Success:** 200; `data: Product[]`, newest first, including inactive owned products. Each product includes its `variants` (oldest first), the related `brand` object when assigned, and current review fields.

No total-count wrapper. All review states are included unless reviewStatus is supplied. Use reviewStatus, not status, to filter moderation.

### POST /api/v1/vendor/products

**Access:** Approved VENDOR.

**Example JSON body:**

```json
{
  "name": "Basmati Rice 5kg",
  "slug": "basmati-rice-5kg",
  "categoryId": "11111111-1111-4111-8111-111111111111",
  "brandId": "33333333-3333-4333-8333-333333333333",
  "description": "Premium basmati rice.",
  "priceMinor": 125000,
  "discountPercent": 20,
  "stock": 50,
  "images": [
    "https://example.com/rice.jpg",
    "/shop/rice.webp"
  ],
  "attributes": {
    "weight": "5kg",
    "brand": "Example"
  },
  "variants": [
    {
      "name": "Color: White / Size: 5kg",
      "priceMinor": 125000,
      "stock": 30,
      "image": "https://example.com/rice-5kg.jpg",
      "options": {
        "Color": "White",
        "Size": "5kg"
      }
    },
    {
      "name": "Color: White / Size: 10kg",
      "priceMinor": 235000,
      "stock": 20,
      "image": "https://example.com/rice-10kg.jpg",
      "options": {
        "Color": "White",
        "Size": "10kg"
      }
    }
  ],
  "expressDelivery": true,
  "expressEtaMinutes": 120,
  "standardDeliveryDays": 3,
  "active": true
}
```

**Success:** 201; `data: Product`.

Required: name text, slug, categoryId UUID of existing category, positive priceMinor, stock integer 0–1,000,000. When `variants` is supplied, those two values are derived by the server instead: priceMinor becomes the lowest variant price and stock the sum of variant stock. Optional: nullable `brandId` UUID of an existing brand (send null to clear it), `discountPercent` nullable integer 0–99 (when set, the base price becomes `compareAtPriceMinor` and `priceMinor` is saved as the discounted selling price: `priceMinor = Math.round(basePrice * (1 - discountPercent / 100))`; setting 0 or null removes the discount and clears `compareAtPriceMinor`), optional `compareAtPriceMinor` nullable positive integer, description max 10,000 (default empty), images max 12 strings (max 2,000 each; HTTPS URL or single-leading-slash path), attributes string map (keys max 50, values max 500; default {}), variants up to 50 rows `{id?, name, priceMinor, compareAtPriceMinor?, stock, image?, options?}` where name is 1–120 characters and unique per product (case-insensitive), priceMinor is positive, stock is 0–1,000,000, optional nullable image string (max 2,000; HTTPS URL or single-leading-slash path) for variant/color photos, optional options string map (keys max 50, values max 100) storing structured variant dimensions (e.g. {"Size": "M", "Color": "Navy Blue"}), expressDelivery boolean (default false), expressEtaMinutes nullable integer 15–1440 (required while expressDelivery is true; turning express off clears it), standardDeliveryDays integer 1–7 (default 7), active boolean (default true). Delivery options belong to each product: express is only offered at checkout when every product in the basket supports it, and the ETA shown is the slowest product's. Owner vendorId is server assigned. New products are PENDING with reviewVersion=1 and null rejectionReason/reviewedAt/reviewedById. They are unpublished even if active=true until approved. Moderation fields cannot be supplied in product create/update bodies. Slug is globally unique. Upload files with /uploads first, then pass the returned media URL here.

### PATCH /api/v1/vendor/products/:id

**Access:** Approved VENDOR.

**Example JSON body:**

```json
{
  "priceMinor": 120000,
  "discountPercent": 15,
  "stock": 40,
  "active": true
}
```

**Success:** 200; `data: Product`.

id must belong to caller’s vendor. Same fields/rules as product creation, all optional. Supplied stock is absolute; supplied images/attributes/variants replace those values. Variant rows without an `id` are created, rows with an owned `id` are updated, and omitted ids are deleted. When variants are supplied, priceMinor and stock are derived from them as on creation. Set active false to unpublish; no product DELETE route. Sending delivery fields follows the same rules as creation; setting `expressDelivery: false` clears `expressEtaMinutes`. Content or delivery changes reset approval as described in Product publication rules below.

### GET /api/v1/vendor/settlements

**Access:** Approved VENDOR.

**Body:** None.

**Success:** 200; `data: Settlement[]` with orders `{id,subtotalMinor,discountMinor,commissionMinor,payableMinor}`.

Own settlements only, newest first, max 100; no pagination query.

## Administration

### GET /api/v1/admin/customers

**Access:** ADMIN.

**Query:** page, limit, search. Search is split on whitespace; every term must match at least one of firstName, lastName, email or phone (case-insensitive contains).

**Body:** None.

**Success:** 200; `data: {items, total, page, limit}`, newest first. Each item contains `{id, firstName, lastName, email, phone, active, createdAt, totalOrders, totalSpentMinor}`. `totalOrders` counts parent orders; `totalSpentMinor` is delivered child-order sales minus recorded refunds, in PKR paisa. Only CUSTOMER accounts are returned.

### GET /api/v1/admin/customers/:id

**Access:** ADMIN.

**Query:** page, limit (for the embedded order history).

**Body:** None.

**Success:** 200; the customer summary above plus `orders: {items, total, page, limit}`. Each order contains `{id, createdAt, totalMinor, paymentMethod, currency, vendorOrders}`; each vendor order contains `{id, status, totalMinor, vendor:{name}, items:[{id,productId,variantId,variantName,name,image,quantity,unitPriceMinor}]}`. Missing customers and non-CUSTOMER ids return 404.

### DELETE /api/v1/admin/customers/:id

**Access:** ADMIN.

**Body:** None.

**Success:** 200; `data: {id, deleted: true}`. Deleting a customer removes their account: addresses, cart, wishlist, notifications, password resets, verification records and sessions are cleared, the password, email, phone and social logins are erased, and the row is anonymised, deactivated and marked deleted. The customer disappears from the admin customer list and marketing imports and can never sign in again. Orders, payments, refunds and reviews are retained so vendor, finance and audit history stay intact (retained reviews show as "Deleted Customer"). The action is recorded in the audit log as CUSTOMER_DELETED. Missing, non-CUSTOMER and already-deleted ids return 404.

### GET /api/v1/admin/homepage

**Access:** ADMIN.

**Body:** None.

**Success:** 200; same `{content, version, updatedAt}` shape as the public catalog homepage, with `Cache-Control: no-store`.

### PUT /api/v1/admin/homepage

**Access:** ADMIN.

**Example JSON body:**

```json
{
  "version": 3,
  "content": {
    "heroMain": {"enabled": true, "slides": []},
    "heroSide": {"enabled": true, "slides": []},
    "topCategories": {"enabled": true, "title": "Shop by category", "linkLabel": "View all", "href": "/categories", "items": []},
    "featured": {"enabled": true, "title": "Featured", "badge": "", "description": "", "linkLabel": "View all", "href": "/products", "items": [], "promos": []},
    "flash": {"enabled": false, "title": "Flash deals", "description": "", "categorySlug": "all-products", "linkLabel": "View all", "productIds": [], "discountPercent": 0},
    "banners": {"enabled": false, "items": []},
    "productPromos": {"enabled": true, "items": [{"image": "/product/cashback.webp", "alt": "Cashback promotion", "href": "/category/deals"}]},
    "popularCategories": {"enabled": true, "title": "Popular", "linkLabel": "View all", "href": "/categories", "items": []},
    "productRows": [],
    "moreCategories": {"enabled": true, "title": "More", "linkLabel": "View all", "href": "/categories", "items": []},
    "upgrade": {"enabled": false, "eyebrow": "", "title": "Upgrade", "highlight": "", "description": "", "image": "/brand/home.webp", "alt": "Upgrade", "linkLabel": "Learn more", "href": "/account"},
    "benefits": {"enabled": true, "items": []},
    "searches": {"enabled": false, "title": "Popular searches", "terms": []},
    "footer": {"columns": [], "title": "Barwaqt", "description": "", "linkLabel": "Contact", "href": "/contact", "copyright": "Barwaqt", "paymentLabel": "Cash on delivery"}
  }
}
```

Requires the full homepage `content` object and the current positive integer `version`. Every publish increments the version and records a `HOMEPAGE_PUBLISHED` audit entry. Referenced category slugs must exist (except `all-products`), and featured products must be active and owned by an APPROVED vendor; otherwise 422. A stale `version` returns 409 with instructions to reload before publishing. Unknown fields, invalid internal links and invalid image paths are rejected. Missing homepage row returns 503; apply migrations before first use.

`icon` fields in `topCategories`, `popularCategories`, `moreCategories` and `benefits` accept 1–2,000 characters, so an admin can keep the default glyph or switch any item to an uploaded icon image. Upload the image first with `POST /api/v1/uploads` (`{"filename":"icon.png","kind":"IMAGE","data":"<base64>"}`) and put the returned `url` in `icon`; there is no separate icon-image field. The admin UI offers preset glyphs, accepts a pasted emoji or URL, and enforces the 5 MB image limit client-side. Changing an icon is a normal content edit: it takes effect for storefronts and apps on the next publish, and increments `version` like any other change.

**Success:** 200; `data: {content, version, updatedAt}` with the newly incremented version.

### POST /api/v1/admin/vendors

**Access:** ADMIN.

**Example JSON body:**

```json
{
  "email": "vendor@example.com",
  "password": "VendorPass123!",
  "phone": "+923001234568",
  "firstName": "Sara",
  "lastName": "Ahmed",
  "name": "Gulberg Market",
  "slug": "gulberg-market",
  "logo": "https://example.com/gulberg-market.png",
  "coverImage": "https://example.com/gulberg-market-cover.jpg",
  "description": "Local groceries",
  "city": "Lahore",
  "zone": "Gulberg",
  "address": "Main Boulevard",
  "categoryIds": ["<category-uuid-1>", "<category-uuid-2>"],
  "categoryCommissions": {
    "<category-uuid-1>": 800,
    "<category-uuid-2>": 1200
  },
  "bankDetails": {
    "method": "BANK_TRANSFER",
    "accountTitle": "Vendor Business",
    "accountNumber": "00123456789",
    "bankName": "Example Bank"
  }
}
```

**Success:** 201; `data: Vendor` (not a session).

Required: email, password, phone, firstName, name, slug, city, zone, address, at least one category (`categoryIds` or `categoryId`), and bankDetails. Optional: lastName text, description max 5,000, businessType (defaults to primary category name or "Retail"), logo and coverImage (both nullable; HTTPS URL or single-leading-slash internal path, max 2,000 characters), commissionBps (0–10,000), and categoryCommissions object mapping category UUID to rate in basis points. Categories without an explicit override inherit their category default rate. bankDetails requires method BANK_TRANSFER/EASYPAISA/JAZZCASH, accountTitle (1–200 characters), accountNumber (5–100 characters, stored as text), and bankName for BANK_TRANSFER. Wallet provider names are normalized automatically. Creates owner role VENDOR and vendor status APPROVED. The owner account is created email-verified, so it can sign in immediately without the customer verification flow. Owner signs in using assigned credentials. No public vendor registration.

### GET /api/v1/admin/vendors

**Access:** ADMIN.

**Query:** page, limit; optional search (vendor name contains, case-insensitive), status APPROVED/SUSPENDED, city and zone (case-insensitive exact match). String filters max 100.

**Body:** None.

**Success:** 200; `data: Vendor[]`, including owner PublicUser.

Newest first. No total-count wrapper. Filters are applied server-side.

### GET /api/v1/admin/vendors/:id

**Access:** ADMIN.

**Body:** None.

**Success:** 200; `data: Vendor`, including owner PublicUser.

id is vendor UUID. Unlike the public `/catalog/vendors/:id`, this returns suspended vendors too and includes the owner account and commission. Missing vendors return 404.

### PATCH /api/v1/admin/vendors/:id

**Access:** ADMIN.

All fields are optional; provide at least one. Owner fields are nested under `owner`. Optional `owner.password` (12–72 characters) resets the password; omit it to keep the current password. Email or password changes revoke existing sessions and outstanding reset links and verification codes. Owner role and IDs cannot be changed. Duplicate email, phone or slug returns 409 and rolls back the entire update. Optional categoryId assigns a category and adopts its commission. Optional bankDetails replaces the payout account using the creation rules. Categorized vendors cannot override commissionBps; change the rate under Categories. Legacy vendors without an assigned category retain their rate until assigned, and can still use commissionBps (integer 0–10,000). Status is APPROVED or SUSPENDED. Name, address, city, zone, business type and first name are trimmed nonempty text up to 200 characters; last name may be empty. Description allows 5,000 characters. Slug uses lowercase letters, digits and hyphens, up to 180 characters. Logo is the image shown beside the vendor name in the catalog and on product pages, and coverImage is the wide banner (roughly 16:6) at the top of the vendor's storefront page. Both accept an HTTPS URL or a single-leading-slash internal path, max 2,000 characters; send `null` (or an empty string) to remove either one. Delivery options are per product now: set them on each product with `POST`/`PATCH /api/v1/vendor/products`.

**Example JSON body:**

```json
{
  "name": "Gulberg Market",
  "slug": "gulberg-market",
  "logo": "https://example.com/gulberg-market.png",
  "coverImage": "https://example.com/gulberg-market-cover.jpg",
  "businessType": "Grocery",
  "description": "Local groceries",
  "city": "Lahore",
  "zone": "Gulberg",
  "address": "Main Boulevard",
  "status": "APPROVED",
  "categoryId": "<category-uuid>",
  "owner": {
    "firstName": "Sara",
    "lastName": "Ahmed",
    "email": "vendor@example.com",
    "phone": "+923001234568"
  }
}
```

**Success:** 200; `data: Vendor` with public `owner` information. Password hashes are never returned or audited. Existing order snapshots are unchanged.

### POST /api/v1/admin/staff

**Access:** ADMIN.

**Example JSON body:**

```json
{
  "email": "rider@example.com",
  "password": "RiderPass123!",
  "phone": "+923001234569",
  "firstName": "Usman",
  "lastName": "Ali",
  "role": "RIDER"
}
```

**Success:** 201; `data: PublicUser` (not a session).

Required: email, password, firstName, role RIDER/DISPATCHER/FINANCE. Optional: phone, lastName text. The account is created email-verified and can sign in immediately. ADMIN cannot be created through this route; the initial administrator uses the verified seed setup.

### GET /api/v1/admin/staff

**Access:** ADMIN.

**Query:** page, limit; optional role RIDER/DISPATCHER/FINANCE, search (name or email contains, case-insensitive). String filters max 100.

**Body:** None.

**Success:** 200; `data: {items: PublicUser[], total, page, limit}`, newest first.

Lists staff accounts. Omitting role returns all RIDER, DISPATCHER and FINANCE accounts. ADMIN and other roles are never listed.

### PATCH /api/v1/admin/staff/:id

**Access:** ADMIN.

**Example JSON body:**

```json
{
  "active": false,
  "role": "DISPATCHER"
}
```

**Success:** 200; `data: PublicUser`.

id is a staff user UUID. Both fields optional (at least one required): active boolean, role RIDER/DISPATCHER/FINANCE. Only existing RIDER/DISPATCHER/FINANCE accounts can be updated; other or missing ids return 404. Changes are audited as STAFF_UPDATED.

### GET /api/v1/admin/products

**Access:** ADMIN.

**Query:** page, limit; optional search (name contains, case-insensitive), vendorId UUID, categoryId UUID, active true/false, reviewStatus (`PENDING`, `APPROVED`, `REJECTED`). String filters max 100.

**Body:** None.

**Success:** 200; `data: {items: Product[], total, page, limit}`.

Lists products from every vendor regardless of vendor status, including inactive products; each item includes category and vendor `{id,name,city,zone,status}`. Newest first. This is the administrative counterpart to the public `/catalog/products`, which only shows APPROVED, active products from approved vendors. The admin list includes all review states unless filtered.

### PATCH /api/v1/admin/products/:id

**Access:** ADMIN.

**Example JSON body:**

```json
{
  "active": false,
  "priceMinor": 120000,
  "stock": 40
}
```

**Success:** 200; `data: Product`.

id is product UUID; the product may belong to any vendor. Same fields/rules as the vendor product routes, all optional. Supplied stock is absolute; supplied images/attributes replace those values; setting a new categoryId resets explicit category memberships. Changes are audited as PRODUCT_UPDATED. Missing products return 404. Content edits reset moderation as described below; active=true does not approve. Use the review endpoint to decide.

### DELETE /api/v1/admin/products/:id

**Access:** ADMIN.

Permanently deletes a product along with its variants, cart items, wishlist items, and reviews. If the product has customer orders, returns 409 (`Cannot delete a product that has existing orders. Unpublish it instead.`); unpublish or reject instead. Changes are audited as `PRODUCT_DELETED`. Returns 204 No Content. Missing product returns 404.

### POST /api/v1/admin/products/:id/review

**Access:** ADMIN. id is the product UUID. No query parameters.

Fetch `GET /api/v1/admin/products?reviewStatus=PENDING`, review all product details/images, and retain that item's reviewVersion.

**Approve JSON body:**

```json
{"decision":"APPROVED","reviewVersion":1}
```

**Reject JSON body:**

```json
{"decision":"REJECTED","reviewVersion":1,"reason":"Please replace the blurred product images."}
```

reviewVersion is a required positive integer from the reviewed product. reason is required for rejection, trimmed, 3–2000 characters. Unknown fields are rejected; do not include reason with APPROVED or product edits in this request.

**Success:** 200; `{ "data": Product }` with resulting reviewStatus, rejectionReason (null for approval), reviewedAt, reviewedById and reviewVersion. Audit entries and vendor notifications are committed with the decision. Approval publishes only when active=true and the vendor is APPROVED.

**Errors:** 404 missing product; 409 stale reviewVersion or product no longer PENDING; 422 invalid body; 401/403 authentication/role failure. On 409, reload and review the latest content before deciding again; do not blindly retry with a newer version.

### POST /api/v1/admin/categories

**Access:** ADMIN.

**Example JSON body:**

```json
{
  "name": "Groceries",
  "slug": "groceries"
}
```

**Success:** 201; `data: Category`.

Both required: name text, slug. Slug unique. Optional commissionBps is an integer from 0 to 10,000 (1000 = 10%), defaulting to 1000. Each category has its own rate, editable through PATCH /admin/categories/:id. A rate change synchronizes linked vendors atomically and affects future checkouts only; existing order commission amounts are unchanged. Categories assigned to vendors cannot be deleted. See Operations additions for image, hierarchy, collection membership and update/delete routes.

### POST /api/v1/admin/coupons

**Access:** ADMIN.

**Example JSON body:**

```json
{
  "code": "WELCOME10",
  "categoryIds": ["11111111-1111-4111-8111-111111111111"],
  "percentBps": 1000,
  "maxDiscountMinor": 50000,
  "minSubtotalMinor": 100000,
  "maxUses": 100,
  "expiresAt": "2030-12-31T23:59:59.000Z"
}
```

**Success:** 201; `data: Coupon`.

Required: categoryIds (1–500 unique existing category UUIDs), code (trimmed/uppercased, 3–30 uppercase letters/digits/_/-), percentBps integer 1–10,000, positive maxDiscountMinor, maxUses integer 1–1,000,000, expiresAt ISO datetime. Optional minSubtotalMinor defaults 0. New coupons active=true and used=0. A coupon applies to every product shown in the selected categories, including their subcategories (parentSlug descendants) and catalog collection members; the eligible subtotal, minimum and discount use those matching products only. Checkout validates expiry, usage and minimum; list/update/delete are documented in Operations additions.

### GET /api/v1/admin/reports

**Access:** ADMIN.

**Body:** None.

**Success:** 200; `data: {currency,orders,delivered,codRemittedMinor,codOutstandingMinor,settlementsPaidMinor,refundsMinor}`.

All-time aggregates, no date filter. orders: `{_sum:{totalMinor},_count}`. delivered: `{_sum:{subtotalMinor,discountMinor,commissionMinor,deliveryMinor,payableMinor,codCollectedMinor},_count}` for DELIVERED children. Aggregate sums can be null; scalar report amounts default to zero.

### GET /api/v1/admin/audit-logs

**Access:** ADMIN.

**Body:** None.

**Success:** 200; `data: AuditLog[]`, newest 100.

No pagination/filter parameters.

## Rider shifts

### GET /api/v1/rider/shifts

**Access:** RIDER, ADMIN, DISPATCHER.

**Body:** None.

**Success:** 200; `data: Shift[]` with rider `{id,firstName,lastName}` and computed workedSeconds.

Rider sees own shifts; admin/dispatch see all. Newest 100, no query filters. workedSeconds excludes recorded breaks and any current break.

### POST /api/v1/rider/shifts

**Access:** RIDER.

**Example JSON body:**

```json
{
  "action": "start"
}
```

**Success:** 200; `data: Shift` scalar fields.

action required: start/break/resume/end. Payloads: `{"action":"break"}`, `{"action":"resume"}`, `{"action":"end"}`. start requires no open shift; break requires AVAILABLE; resume requires BREAK. BUSY riders cannot break/resume/end. End requires all collected COD remitted, including earlier shifts, unless finance recorded a partial remittance with `allowShiftEnd: true` during this shift (signalled by `codShortfallApproved: true` on the shift). Shift statuses AVAILABLE/BUSY/BREAK/ENDED; assignment updates BUSY automatically.

## Finance and settlements

### POST /api/v1/finance/remittances

**Access:** ADMIN, FINANCE.

**Example JSON body:**

```json
{
  "riderId": "11111111-1111-4111-8111-111111111111",
  "amountMinor": 130000,
  "reference": "CASH-20261012-001",
  "allowShiftEnd": true
}
```

**Success:** 201; `data: Remittance`.

All required: riderId UUID, positive amountMinor, reference text (unique). Amount cannot exceed rider’s outstanding COD. Partial remittances are allowed; delivered orders become cashReceived=true only when the entire outstanding balance is cleared. This records money received; it does not transfer money.

`allowShiftEnd` is optional and defaults to false. Use it for a partial payment when finance accepts the remaining COD shortfall: it sets `codShortfallApproved=true` on the rider’s open shift so the rider can end that shift without remitting the full balance. It does not clear the balance, mark orders cashReceived, or affect future shifts — the outstanding amount stays visible in `/finance/rider-balances`.

### GET /api/v1/finance/settlements

**Access:** ADMIN, FINANCE.

**Body:** None.

**Success:** 200; `data: Settlement[]` with orders `{id,subtotalMinor,discountMinor,commissionMinor,payableMinor}`.

All vendors, newest 100. No filters/pagination.

### POST /api/v1/finance/settlements

**Access:** ADMIN, FINANCE.

**Example JSON body:**

```json
{
  "vendorId": "11111111-1111-4111-8111-111111111111"
}
```

**Success:** 201; `data: Settlement`, status PENDING.

vendorId required UUID. Collects that vendor’s DELIVERED, cashReceived, unsettled children. Sum payableMinor must be positive. Post-settlement refunds create negative adjustments against future payouts; open returns are excluded.

### PATCH /api/v1/finance/settlements/:id

**Access:** ADMIN, FINANCE.

**Example JSON body:**

```json
{
  "status": "PAID",
  "reference": "BANK-20261012-001"
}
```

**Success:** 200; `data: Settlement`.

id is settlement UUID. status required PROCESSED/PAID. Only PENDING→PROCESSED→PAID allowed. First send `{"status":"PROCESSED"}`; then the example above. reference text required for PAID and must be unique; a reference supplied at PROCESSED is ignored. Records payout status; does not execute a bank transfer.

### POST /api/v1/finance/orders/:id/refunds

**Access:** ADMIN, FINANCE.

**Example JSON body:**

```json
{
  "amountMinor": 25000,
  "reason": "Damaged item adjustment",
  "reference": "REFUND-20261012-001"
}
```

**Success:** 201; `data: Refund`.

id is the child order number (`barwaqt-######`). All fields required: positive amountMinor, reason text, reference unique text. Requires DELIVERED and cashReceived=true. See Operations additions for return receipt and post-settlement adjustment rules. Cumulative refunds cannot exceed subtotalMinor−discountMinor; delivery fee is not refundable here. Adjusts payable and proportionally reverses commission. Records an externally handled refund; no payment gateway transfer is executed.

## Notifications

### GET /api/v1/notifications

**Access:** Authenticated.

**Body:** None.

**Success:** 200; `data: Notification[]`, newest 100 owned notifications.

Includes customer order status notifications. No pagination/unread filter or WebSocket endpoint. Push delivery (FCM) is opt-in per device; see the device-token endpoints and the mobile app integration section below.

### GET /api/v1/notifications/badges

**Access:** Authenticated. **Body:** None.

**Success:** 200; `data: {notifications, orders?, products?, payments?, returns?, finance?}` — actionable pending counts for sidebar/menu badges. `notifications` (unread count) is returned for every role. ADMIN additionally gets `orders` (NEW child orders), `products` (PENDING product reviews), `payments` (SUBMITTED payment submissions), `returns` (REQUESTED return requests) and `finance` (PENDING settlements). VENDOR additionally gets `orders` (own NEW child orders), `products` (own REJECTED products), `returns` (own REQUESTED return requests) and `finance` (own PENDING settlements). CUSTOMER/RIDER/FINANCE/DISPATCHER receive only `notifications`. Counts are live at call time; clients typically poll every 30 seconds. No request payload and no other endpoint's payload changed.

### PATCH /api/v1/notifications/:id/read

**Access:** Authenticated.

**Body:** None.

**Success:** 200; `data: {count: 1}` on an owned match, `{count: 0}` otherwise.

id is notification UUID. Sets readAt; does not return the notification object.

### POST /api/v1/notifications/devices

**Access:** Authenticated (any role).

**Body:** `{token: string (20–4096 chars), platform?: "WEB" | "ANDROID" | "IOS" (default WEB)}`.

**Success:** 201; `data: DeviceToken`. Registers the device's FCM registration token for the signed-in user. Tokens are unique, so re-registering an existing token reassigns it to the current user.

### DELETE /api/v1/notifications/devices

**Access:** Authenticated.

**Body:** `{token: string}`.

**Success:** 200; `data: {count}`. Removes the token from the caller's devices. Use on sign-out or when the browser token is revoked.

Push is sent to registered devices in these cases (best effort, requires the `FIREBASE_*` server variables):

- **Rider**: when admin or dispatcher assigns a ready order (title "New delivery assigned", body naming the order and vendor, data `{type: "ORDER_ASSIGNED", orderId, link}`).
- **Customer**: on every shipment status change — `PREPARING`, `READY`, `ASSIGNED`, `PICKED_UP`, `DELIVERED`, `CANCELLED`, `FAILED`, `RETURNED` (data `{type: "ORDER_STATUS", orderId, status, link}`). The in-app notification uses the same text.

All apps (customer and rider, web and mobile) can share one Firebase project. Backend credentials are per project, so one service account sends to every app in it. Register each app in the same project; the device token itself tells the API which user gets the message.

**Public client config endpoint (no auth):** `GET /api/v1/notifications/config?app=customer|rider` returns `{data: {apiKey, authDomain, projectId, storageBucket, messagingSenderId, appId, vapidKey}}` for the selected web app from the server's `FIREBASE_WEB_*` (customer) or `FIREBASE_RIDER_WEB_*` (rider) variables, or `{data: null}` if not set. The default is `customer`. Both web apps read config from the backend, so they keep no Firebase keys in their own env. These values are public identifiers, not secrets.

## Mobile app integration (Android / iOS)

There is no separate mobile push API. A mobile client uses the same public API as the web clients and the same Firebase project as the server; the server already sends the FCM message, so no push-sending code is written in the app. The app only registers its FCM registration token and displays the message it receives.

### 0. Who does what

| Step | Who does it | Where |
|---|---|---|
| Save the service-account keys | Backend | `server/.env` (`FIREBASE_*`) |
| Send the FCM message | Backend | Already coded in `sendPushToUser()` (`src/services/push.service.js`) |
| Put the app in the same Firebase project | Mobile developer | `google-services.json` / `GoogleService-Info.plist` |
| Get the FCM registration token | Mobile app | Firebase SDK |
| Save the token to the API | Mobile app | `POST /api/v1/notifications/devices` |
| Show the notification | Mobile app | Background handler + local notification |
| Ask for notification permission | Mobile app | Runtime prompt, on a user tap |

The backend work is already done. The app must do the last four rows.

**Quick checklist for the mobile developer**

1. The app uses the **same Firebase project** as the server. Check that `projectId` in `google-services.json` is equal to the server's `FIREBASE_PROJECT_ID` (currently `barwaqt`).
2. After login, read the FCM token and send it to `POST /api/v1/notifications/devices` with `platform: "ANDROID"` or `"IOS"`.
3. Add a background message handler that reads `title`, `body` and `orderId` from the data and shows a local notification.
4. Create the Android notification channel and ask for the `POST_NOTIFICATIONS` permission on Android 13+ from a button tap.
5. Test it: the server must show `[push] device tokens found: 1` (or more) and `FCM response: { successCount: 1, failureCount: 0 }`.

**Prerequisites**

- The Firebase project used by the app must be the one whose service account is configured on the server (`FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`).
- Create two apps in the same Firebase project: **customer** and **rider** (Android package names, and iOS bundle IDs if needed). The mobile developer downloads `google-services.json` (Android) or `GoogleService-Info.plist` (iOS) for each app from Firebase and puts it in that app. **No other keys are needed in the mobile apps.**
- All server push keys are in `server/.env` only. The shared service-account keys send push to the customer mobile app, rider mobile app, customer web app and rider web app. The mobile app only registers its FCM token with `POST /api/v1/notifications/devices`.
- iOS additionally needs an APNs auth key or certificate uploaded in Firebase and the Push Notifications capability enabled in Xcode.
- All push endpoints require a normal user access token: `Authorization: Bearer <accessToken>` from the login/refresh endpoints. The token must belong to the rider account that admin assigns orders to, because push is sent to that user's devices.

### 1. Register the device token

After login (and again whenever the FCM SDK rotates the token), call:

```http
POST /api/v1/notifications/devices
Authorization: Bearer <accessToken>
Content-Type: application/json

{ "token": "<fcm registration token>", "platform": "ANDROID" }
```

- `platform` must be `"ANDROID"` or `"IOS"` for native apps. It defaults to `"WEB"`, which would still work, but keeping it accurate matters for diagnostics.
- `token` is 20–4096 characters; the body is strict, so no extra keys.
- The call is an upsert: repeating it is safe and moving a token to the current user is automatic. Register on every app start after the user is known, and in the SDK's token-refresh callback.
- Success is `201` with `data: DeviceToken`.

On sign-out, remove the device so the next user on that phone does not receive the previous rider's pushes:

```http
DELETE /api/v1/notifications/devices
Authorization: Bearer <accessToken>
Content-Type: application/json

{ "token": "<fcm registration token>" }
```

Success is `200` with `data: {count}`.

Android example (Kotlin):

```kotlin
FirebaseMessaging.getInstance().token.addOnSuccessListener { token ->
    api.post("/api/v1/notifications/devices", mapOf("token" to token, "platform" to "ANDROID"))
}
```

Token refresh (Android): override `onNewToken` in the `FirebaseMessagingService` and repeat the `POST` while a user is signed in. iOS: use the `MessagingDelegate` `didReceiveRegistrationToken` callback.

### 2. Message format

The API sends FCM **data-only** messages (no `notification` block). This is the exact call the server makes to Firebase:

```json
{
  "tokens": ["<fcm token 1>", "<fcm token 2>"],
  "data": {
    "type": "ORDER_ASSIGNED",
    "orderId": "barwaqt-088544",
    "title": "New delivery assigned",
    "body": "You have been assigned delivery order barwaqt-088544. Collect it from <vendor name>.",
    "link": "/"
  },
  "android": { "priority": "high" }
}
```

The app receives only the `data` object. Every value arrives as a **string**, including numbers. Do not expect a `notification` key.

| Key | Meaning |
|---|---|
| `type` | Event name. Currently `ORDER_ASSIGNED` for riders and `ORDER_STATUS` for customers. Treat it as an open set and ignore types the app does not handle. |
| `orderId` | Vendor order number in the form `barwaqt-######`. Use it to open the order screen. |
| `title` | Notification title to show. |
| `body` | Notification text to show. |
| `link` | Web path used by the web apps (`/` for riders, `/profile` for customers). A native app can ignore it. |
| `status` | Customer messages only: the new shipment status (`ASSIGNED`, `PICKED_UP`, and so on). |

A user can have more than one device token. The server sends one message to all of them, so each phone gets its own copy.

Because the message has no `notification` block, the operating system does **not** show it by itself. The app must handle it in a background handler and post a local notification. This is deliberate: it lets each client show exactly one notification and control the text and deep link.

### 3. Display the notification

**Android** — data messages are delivered to `FirebaseMessagingService.onMessageReceived` even when the app is in the background, provided the app is not force-stopped. Create a notification channel (Android 8+) and post a local notification:

```kotlin
class PushService : FirebaseMessagingService() {
    override fun onMessageReceived(message: RemoteMessage) {
        val data = message.data
        if (data["type"] != "ORDER_ASSIGNED") return
        val intent = Intent(this, MainActivity::class.java)
            .putExtra("orderId", data["orderId"])
        val pending = PendingIntent.getActivity(
            this, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val notification = NotificationCompat.Builder(this, "deliveries")
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(data["title"])
            .setContentText(data["body"])
            .setAutoCancel(true)
            .setContentIntent(pending)
            .build()
        NotificationManagerCompat.from(this).notify(1, notification)
    }

    override fun onNewToken(token: String) { /* POST the new token */ }
}
```

Also declare the service in `AndroidManifest.xml` with the `MESSAGING_EVENT` intent filter, create the `"deliveries"` channel at startup, and request the runtime `POST_NOTIFICATIONS` permission on Android 13+ from a user gesture (a permission prompt on first launch is often auto-denied).

**iOS** — data messages arrive as APNs silent pushes. Register for remote notifications, forward the APNs token to FCM, and in `application(_:didReceiveRemoteNotification:fetchCompletionHandler:)` build a `UNMutableNotificationContent` from `title`/`body` and add it with `UNUserNotificationCenter`. Silent pushes are low priority and can be throttled or deferred by iOS, so they are best effort. Ask for notification authorization (`UNUserNotificationCenter.requestAuthorization`) from a user action, not at launch.

**Foreground** — with data-only messages the OS never displays anything while the app is open. Listen for messages in the foreground and render your own in-app banner or call the same local-notification code: Android `FirebaseMessagingService.onMessageReceived` already fires in the foreground; iOS uses the `MessagingDelegate` `didReceiveRemoteMessage`/`application(_:didReceiveRemoteNotification:)` path.

### 4. Notes and limitations

- **`successCount` does not mean the phone showed the notification.** It only means Google accepted the message for that token. A missing background handler, a denied permission or battery saver can still drop it. To prove delivery, look at the phone, not only at the server log.
- Delivery is best effort by design: the assignment succeeds even if FCM fails, and tokens reported as unregistered are deleted from the database automatically.
- The server sends data-only messages with `android.priority: "high"` so Android can deliver them while the app is in the background. During Doze/App Standby, delivery may still be delayed; attach a `notification` block if native auto-display is preferred over app-rendered notifications.
- If the app must show a notification without any background code, ask the backend to add a `notification` block (`{title, body}`) for `ANDROID` and `IOS` tokens. Then the system tray shows the message and the app only handles the tap. The trade-off: the server cannot control duplicates, and `data` must still carry `orderId` for the deep link.
- Customer apps receive the same data-only format with `type: "ORDER_STATUS"` and `status` set to the new order status. Use `orderId` to open the order screen.
- The device must be able to reach the API host over HTTPS; the app's `POST /notifications/devices` call needs the same base URL as the other API calls.
- For React Native/Flutter, the flow is identical: obtain the FCM token from `@react-native-firebase/messaging` or `firebase_messaging`, `POST` it with `platform`, and show a local notification in the background handler.

### 5. Where the Firebase credentials belong

The server service-account credentials are secret and belong **only in the backend**; they must never be shipped inside a mobile app.

| Credential | Where it goes | Secret | Purpose |
|---|---|---|---|
| `FIREBASE_PROJECT_ID` | `server/.env` | No | Identifies the Firebase project to `firebase-admin`. |
| `FIREBASE_CLIENT_EMAIL` | `server/.env` | Yes | Service account identity used to send FCM messages. |
| `FIREBASE_PRIVATE_KEY` | `server/.env` | Yes | Signs the service-account auth; keep it quoted with `\n` escapes. |
| `google-services.json` | Customer Android app module | No | Public client config from the same Firebase project; downloaded by the mobile developer. |
| `google-services.json` | Rider Android app module | No | Public client config from the same Firebase project; downloaded by the mobile developer. |
| `GoogleService-Info.plist` | Customer/rider iOS app target | No | Public client config from the same Firebase project; downloaded by the mobile developer. |
| `FIREBASE_WEB_API_KEY`, `FIREBASE_WEB_AUTH_DOMAIN`, `FIREBASE_WEB_STORAGE_BUCKET`, `FIREBASE_WEB_MESSAGING_SENDER_ID`, `FIREBASE_WEB_APP_ID`, `FIREBASE_WEB_VAPID_KEY` | `server/.env` | No | Public customer web client config. Served at `GET /api/v1/notifications/config`; `projectId` comes from `FIREBASE_PROJECT_ID`. VAPID key is project-wide. |
| `FIREBASE_RIDER_WEB_API_KEY`, `FIREBASE_RIDER_WEB_AUTH_DOMAIN`, `FIREBASE_RIDER_WEB_STORAGE_BUCKET`, `FIREBASE_RIDER_WEB_MESSAGING_SENDER_ID`, `FIREBASE_RIDER_WEB_APP_ID`, `FIREBASE_RIDER_WEB_VAPID_KEY` | `server/.env` | No | Public rider web client config. Served at `GET /api/v1/notifications/config?app=rider`. |
| APNs auth key (`.p8`) | Firebase Console → Project settings → Cloud Messaging | Yes | Lets FCM deliver to Apple devices. Not placed in app code or `server/.env`. |

Read the three service-account values (`FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`) from Firebase Console → Project settings → Service accounts → Generate new private key. The `FIREBASE_WEB_*` values come from the customer Web App config, the `FIREBASE_RIDER_WEB_*` values come from the rider Web App config, and the VAPID value comes from Cloud Messaging → Web Push certificates. Without the service-account values `pushConfigured()` is false: assignment still succeeds and still writes the in-app notification, but no push is sent and no error is raised. After adding or changing server values, restart the API. No rebuild of the web apps is needed for key changes because they read the config at runtime.

### 6. Web browser integration (customer and rider web apps)

Both web apps in this repo already do this; these steps are the reference for any new web client.

1. Read the public config from `GET /api/v1/notifications/config?app=customer|rider`. Do not keep Firebase keys in the web app's env.
2. Ask for permission from a **user tap**, never on page load. Browsers block an automatic prompt.
3. Register a service worker at `/firebase-messaging-sw.js` and get the token with the `vapidKey` from the config.
4. Send the token to `POST /api/v1/notifications/devices` with `platform: "WEB"`.
5. In the service worker, show the notification inside `onBackgroundMessage` (data-only messages are not shown by the browser). In the open page, listen with `onMessage` and show it yourself, so the user gets exactly one.

The web service worker file is generated at `/firebase-messaging-sw.js` and reads the config from the API at runtime. Keep its `dynamic = 'force-dynamic'` export, or the config becomes stale.

### 7. Test the push before you debug the app

1. Sign in as the rider on the phone, so the app registers its token. The server must log `[push] device registered { userId, role: 'RIDER', platform: 'ANDROID', token: '...' }`.
2. Start an **available shift** for that rider. `POST /orders/:id/assign` returns 409 `Rider must be on an available shift` without one.
3. Set the order to `READY`, then assign it to that rider from admin or dispatcher.
4. Watch the server output:

```bash
pm2 logs barwaqt-api --lines 200 --nostream | grep -E "\[assign\]|\[push\]"
```

If step 2 or 3 failed, the request never reached the push code. Fix the assign error first.

### 8. Troubleshooting with the server logs

The push path logs every step with the tag `[push]`, and the assign action with `[assign]`. Read the log lines in this order.

| Log line | Meaning | What to do |
|---|---|---|
| `[assign] order lookup ... found: false` | The order id does not exist. | Check the id in the admin screen. |
| `[assign] order lookup ... status: 'PREPARING'` | The order is not `READY`. The API returns 409. | Move the order to `READY` first. |
| `[assign] rider lookup ... found: false` or `active: false` | Not a rider account, or the account is disabled. | Pick an active rider. |
| `[assign] shift lookup ... availableShiftFound: false` | The rider has no open `AVAILABLE` shift. The API returns 409. | The rider must start a shift in the app. |
| `[push] device tokens found: 0` | The user has no saved token. Nothing was sent. | The app never called `POST /notifications/devices`, or called it as another user. |
| `[push] token previews: [{ platform: 'ANDROID', token: 'ec64GXIARyam...' }]` | Good: tokens exist for the right user. | No action. |
| `[push] FCM response: { successCount: 2, failureCount: 0 }` | Google accepted both messages. The server side is correct. | Look at the phone: permission, channel, background handler, battery saver. |
| `[push] ... token ... FAILED: { code: 'messaging/registration-token-not-registered' }` | The token is dead (app reinstalled, data cleared). The server deletes it. | Open the app and sign in again to save a new token. |
| `[push] ... token ... FAILED: { code: 'messaging/mismatched-credential' }` | The token belongs to another Firebase project than the server keys. | Make the app use the same project as `FIREBASE_PROJECT_ID`. |
| `[push] ... token ... FAILED: { code: 'messaging/invalid-argument' }` | The token string is malformed. | Register the token again from the SDK. |
| `[push] FCM is not configured` | One of `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` is missing. | Add them to `server/.env`, then `pm2 restart barwaqt-api --update-env`. |

When the server logs `delivered. messageId: projects/...` for every token and the phone still shows nothing, the problem is in the app, not in the API. Check these on the phone:

- Notification permission is **allowed** for the app (Android 13+: Settings → Apps → Barwaqt → Notifications).
- The notification channel used by the code exists and is not set to silent or off.
- The app has a background handler (`onMessageReceived` / `onBackgroundMessage`) that posts the notification.
- Battery optimisation is off for the app, and the app is not force-stopped.
- The app is the same build that uses the `barwaqt` project.

### 9. Catalog, filters and return detail

The app browses the same public catalog as the web storefront, but it should let the server filter and sort instead of loading every page:

| App control | Request |
|---|---|
| Barwaqt Recommended | `GET /catalog/products?sort=recommended` |
| Top rated | `GET /catalog/products?sort=rating` |
| Brand filter | add `brandId=<brand UUID>` (brands come from `GET /catalog/brands`) |
| Deals | add `deals=true` (products with any active discount) |
| Under PKR 100 | add `maxPriceMinor=10000` — prices are in paisa, so PKR 100 is 10,000 |
| Price range | `minPriceMinor` / `maxPriceMinor` |
| Search inside results | `search=<text>` (product name, case-insensitive) |
| City / zone | `city` / `zone` (exact vendor match, case-insensitive) |

- Keep using `page` and `limit` (maximum 100) and read `total` for the result count and "load more". Restart at page 1 whenever a filter or sort changes.
- `rating` and `recommended` rank the **whole filtered result** on the server before slicing the page, so page 1 is the real top page and `total` is exact. Do not re-sort or re-filter the returned cards in the app: that only sees the loaded page and is why results looked incomplete before.
- `deals=true` returns every product with an active discount; there is no minimum-percent filter yet. If the UI label is "20% off or more", apply the percentage check per card after loading (the server response includes `discountPercent`), or show all discounted products to keep paging correct.
- Best sellers is still a client-side ranking: sort by `soldCount` descending, then `rating` and `reviewCount`, over products the app already holds. There is no `sort=best-sellers`; if a sales-weighted order is acceptable, `sort=recommended` also counts delivered sales.
- Open Return Detail with `GET /returns/:id` (id from `GET /returns`) instead of reusing the list row, so status, note, restocked and refunds are current. Customer scoping is enforced; another customer's return returns 404.
- Open Order Detail with `GET /orders/:id` for the same reason; the list response is a snapshot and can go stale while the screen stays open.

## Response field reference

These are scalar response fields, not additional writable fields. Relations appear only where specified in endpoint responses. `?` indicates a nullable value. Datetimes serialize as ISO strings. Creation/update endpoints generally return scalar records without loaded relations.

| Record | Scalar fields |
|---|---|
| Vendor | `id: String`, `ownerId: String`, `name: String`, `slug: String`, `logo: String?`, `description: String`, `businessType: String`, `city: String`, `zone: String`, `address: String`, `status: VendorStatus`, `categoryId: String?`, `commissionBps: Int`, `bankDetails: Json`, `createdAt: DateTime` |
| Category | `id: String`, `name: String`, `slug: String`, `commissionBps: Int` |
| Brand | `id: String`, `name: String`, `slug: String`, `image: String?`, `description: String`, `createdAt: DateTime`, `updatedAt: DateTime` |
| Product | `id: String`, `vendorId: String`, `categoryId: String`, `brandId: String?`, `name: String`, `slug: String`, `description: String`, `priceMinor: Int`, `stock: Int`, `active: Boolean`, `reviewStatus: PENDING | APPROVED | REJECTED`, `rejectionReason: String?`, `reviewedAt: DateTime?`, `reviewedById: String?`, `reviewVersion: Int`, `images: String[]`, `attributes: Json`, `expressDelivery: Boolean`, `expressEtaMinutes: Int?`, `standardDeliveryDays: Int`, `createdAt: DateTime`, `updatedAt: DateTime` |
| Address | `id: String`, `userId: String`, `kind: String`, `firstName: String`, `lastName: String`, `phone: String`, `city: String`, `zone: String`, `street: String`, `building: String`, `apartment: String`, `directions: String`, `latitude: Float?`, `longitude: Float?`, `createdAt: DateTime` |
| CartItem | `userId: String`, `productId: String`, `quantity: Int` |
| WishlistItem | `userId: String`, `productId: String` |
| Coupon | `categoryIds: String[]`, `id: String`, `code: String`, `percentBps: Int`, `maxDiscountMinor: Int`, `minSubtotalMinor: Int`, `maxUses: Int`, `used: Int`, `active: Boolean`, `expiresAt: DateTime` |
| Order | `id: String (barwaqt-######)`, `customerId: String`, `idempotencyKey: String`, `requestHash: String`, `address: Json`, `currency: String`, `paymentMethod: String`, `subtotalMinor: Int`, `discountMinor: Int`, `deliveryMinor: Int`, `totalMinor: Int`, `couponId: String?`, `deliveryOption: EXPRESS | STANDARD`, `deliveryEtaMinutes: Int?`, `isWspan: Boolean`, `cancelledShipments: Int`, `createdAt: DateTime` |
| VendorOrder | `id: String (barwaqt-######)`, `orderId: String (barwaqt-######)`, `vendorId: String`, `status: OrderStatus`, `deliveryOption: EXPRESS | STANDARD`, `deliveryEtaMinutes: Int?`, `subtotalMinor: Int`, `discountMinor: Int`, `deliveryMinor: Int`, `totalMinor: Int`, `commissionMinor: Int`, `payableMinor: Int`, `riderId: String?`, `codCollectedMinor: Int`, `cashReceived: Boolean`, `deliveredAt: DateTime?`, `failureReason: String?`, `latitude: Float?`, `longitude: Float?`, `locationAt: DateTime?`, `settlementId: String?`, `createdAt: DateTime`, `updatedAt: DateTime` |
| OrderItem | `id: String`, `vendorOrderId: String`, `productId: String`, `name: String`, `unitPriceMinor: Int`, `quantity: Int`, `image: String?` |
| OrderEvent | `id: String`, `vendorOrderId: String`, `actorId: String`, `status: OrderStatus`, `note: String?`, `createdAt: DateTime` |
| Shift | `id: String`, `riderId: String`, `status: ShiftStatus`, `startedAt: DateTime`, `endedAt: DateTime?`, `breakStartedAt: DateTime?`, `breakSeconds: Int`, `codShortfallApproved: Boolean` |
| Remittance | `id: String`, `riderId: String`, `amountMinor: Int`, `reference: String`, `receivedBy: String`, `createdAt: DateTime` |
| Settlement | `id: String`, `vendorId: String`, `amountMinor: Int`, `status: SettlementStatus`, `reference: String?`, `createdBy: String`, `paidAt: DateTime?`, `createdAt: DateTime` |
| Refund | `id: String`, `vendorOrderId: String`, `amountMinor: Int`, `reason: String`, `reference: String`, `createdBy: String`, `createdAt: DateTime` |
| Notification | `id: String`, `userId: String`, `title: String`, `body: String`, `readAt: DateTime?`, `createdAt: DateTime` |
| Review | `id: String`, `userId: String`, `productId: String`, `rating: Int`, `comment: String`, `createdAt: DateTime` |
| AuditLog | `id: String`, `actorId: String`, `action: String`, `entityId: String`, `metadata: Json`, `createdAt: DateTime` |
| StorefrontPage | `key: String`, `content: Json`, `version: Int`, `updatedAt: DateTime` |
| DeliverySlot | `id: String`, `city: String`, `zone: String`, `startsAt: DateTime`, `endsAt: DateTime`, `capacity: Int`, `reserved: Int`, `active: Boolean`, `createdAt: DateTime` |
| ReturnRequest | `id: String`, `vendorOrderId: String`, `customerId: String`, `reason: String`, `status: String`, `note: String`, `restocked: Boolean`, `refundId: String?`, `createdAt: DateTime`, `updatedAt: DateTime` |
| Upload | `id: String`, `ownerId: String`, `kind: String`, `filename: String`, `mimeType: String`, `size: Int`, `createdAt: DateTime` |
| PaymentAccount | `id: String`, `method: String`, `accountTitle: String`, `accountNumber: String`, `bankName: String`, `instructions: String`, `active: Boolean`, `updatedAt: DateTime` |
| Payment | `id: String`, `orderId: String`, `method: String`, `amountMinor: Int`, `status: String`, `accountSnapshot: Json`, `verifiedAt: DateTime?`, `verifiedBy: String?`, `createdAt: DateTime`, `updatedAt: DateTime` |
| PaymentSubmission | `id: String`, `paymentId: String`, `method: String`, `reference: String`, `status: String`, `note: String`, `reviewedBy: String?`, `reviewedAt: DateTime?`, `createdAt: DateTime` |
| VendorAdjustment | `id: String`, `vendorId: String`, `refundId: String`, `amountMinor: Int`, `settlementId: String?`, `createdAt: DateTime` |

PublicUser contains only `id, email, phone, role, firstName, lastName, profile, active, emailVerifiedAt, createdAt`; no password hashes, linked subject identifiers, or sessions. `emailVerifiedAt` is null until the address is verified; administrator-provisioned vendors and staff are verified at creation. Category also returns nullable `image` (asset URL) and `parentSlug` (parent category slug). The public category list adds `productIds` for APPROVED, active approved-vendor products explicitly assigned to that collection; direct and descendant primary-category memberships are included when filtering catalog products. Category has no createdAt field. CartItem and WishlistItem have compound keys and no independent id. `proofImage` is null until the assigned rider confirms delivery with a photo. Parent Order responses currently include idempotencyKey and requestHash; integrations should treat these as internal metadata, not IDs. Address in Order is a checkout-time JSON snapshot (without userId), not a live relation.

## Product publication rules for mobile clients

Changing name, slug, categoryId, description, priceMinor, images, attributes or variants via either vendor or admin PATCH resets reviewStatus to PENDING and clears rejectionReason/reviewedAt/reviewedById. Supplying any of these content fields for a REJECTED product resubmits it even if unchanged. Stock/active-only updates preserve review outcome. Every product update increments reviewVersion. active=true never bypasses approval.

Vendor screens should display reviewStatus and rejectionReason for rejected listings. After resubmitting, refresh and show PENDING until an administrator decides. Product approval and vendor account approval are separate.

Customer catalog, category productIds, cart and wishlist reads omit unpublished products. Adding unavailable products is rejected; quote/checkout revalidates availability, so a stale unavailable cart item can cause 409. Refresh the cart/catalog and resolve unavailable items. Historical orders remain readable.

New image uploads return an absolute URL such as `https://api.barwaqt.com/uploads/<id>.webp`; older records may still hold `/api/media/<upload UUID>`, which resolves through `https://api.barwaqt.com/api/v1/uploads/<upload UUID>/content`. Relative storefront assets such as `/shop/...`, `/product/...` and `/category/...` use the storefront origin, not the API origin. Preserve absolute HTTPS image URLs.

## Integration walkthrough

1. ADMIN logs in, creates category and vendor, and creates RIDER/DISPATCHER/FINANCE accounts as required. Keep each returned resource ID.
2. VENDOR logs in and creates products with the category UUID and integer prices. ADMIN reviews the PENDING queue and approves each product using its current reviewVersion before customers can buy it. Rejections include rejectionReason; the vendor corrects content and resubmits.
3. CUSTOMER registers and, when SMTP is configured, enters the 6-digit code emailed at signup before logging in. Then browse the catalog, create a delivery address (any city or area nationwide across Pakistan), and set cart quantities with product UUIDs.
4. CUSTOMER posts checkout with addressId and a fresh Idempotency-Key. Save parent `data.id` and each `data.vendorOrders[].id` separately (both are `barwaqt-######` numbers). Retry network failures with the same key and payload.
5. VENDOR reads `/orders`, accepts each child, then marks it ready. RIDER starts a shift. ADMIN/DISPATCHER assigns an available rider to a ready child.
6. RIDER marks pickup, updates location as needed, uploads a photo of the drop-off (`POST /api/v1/uploads`, kind IMAGE), then delivers with that `/api/media/<id>` URL as proofImage and the exact child totalMinor. For failed deliveries, dispatch retries or returns the child.
7. FINANCE records COD remittance. Refunds after settlement are carried into future payouts as negative adjustments. Process the settlement, then mark it paid with the actual payment reference. Rider can end the shift after active deliveries are complete and COD is cleared, or once finance records a partial remittance with `allowShiftEnd: true` for that shift.

### curl examples

```bash
# Public catalog
curl 'https://api.barwaqt.com/api/v1/catalog/products?page=1&limit=20'

# Login (example credentials only)
curl -X POST 'https://api.barwaqt.com/api/v1/auth/login' \
  -H 'Content-Type: application/json' \
  -d '{"identity":"customer@example.com","password":"ExamplePass123!"}'

# Use the returned access token and an actual saved address UUID
curl -X POST 'https://api.barwaqt.com/api/v1/orders/checkout' \
  -H 'Authorization: Bearer <accessToken>' \
  -H 'Content-Type: application/json' \
  -H 'Idempotency-Key: checkout-20261012-001' \
  -d '{"addressId":"11111111-1111-4111-8111-111111111111","paymentMethod":"COD"}'
```

## Current boundaries and setup

- Only the endpoints listed here exist. There are no generic CRUD routes for every database model.
- Automated online payment gateways, real-time tracking streams, public vendor signup, and automatic bank payouts are not implemented. SMS phone OTP authentication (Veevo) and marketing campaigns are implemented (see dedicated sections below). COD and configured platform bank/wallet transfers are supported checkout methods.
- Google/Apple sign-in and reset/verification emails require server provider configuration. See [AUTH_SETUP.md](docs/AUTH_SETUP.md). Fetch `/auth/providers` before displaying enabled provider options.
- Customer email verification is enforced only when both `SMTP_HOST` and `SMTP_FROM` are configured; otherwise registration activates the account immediately. Admin-created vendors and staff, social sign-ups and seeded administrators are verified at creation. Existing vendor/staff accounts created before that provisioning rule can be repaired once with `npm run emails:verify-staff` from the backend directory (`--dry-run` previews the changes).
- Homepage publishing requires the migrated `StorefrontPage` row. `GET /catalog/homepage` returns 503 until migrations are applied and content is published.
- Product image URLs must resolve from your deployed frontend/CDN; storing a URL does not upload the image.
- Lists capped at 100 without pagination cannot be made exhaustive by adding page/limit parameters.
- Frontend sample data must be replaced with actual API resources and UUIDs. See [FRONTEND.md](docs/FRONTEND.md) and [README.md](README.md) for setup/context.
- Examples are illustrative; no real credentials or personal data are included.

## Marketplace additions (2026-10-13)

### GET /api/v1/catalog/vendors

**Access:** Public. **Body:** None.

**Query:** page (default 1), limit (default 20, max 100), search (vendor name contains), city, zone (case-insensitive exact match). String filters max 100.

**Success:** 200; `data: {items, total, page, limit}`. Items have `{id,name,slug,logo,coverImage,description,businessType,city,zone}` (`logo` and `coverImage` nullable). Only APPROVED vendors, sorted by name; owner/bank/commission fields are never included. `coverImage` is the wide storefront banner uploaded for the vendor in admin.

### GET /api/v1/catalog/vendors/top

**Access:** Public. **Body:** None.

**Query:** limit (default 8, max 24), city, zone (case-insensitive exact match).

**Success:** 200; `data: {items}`. Items are APPROVED vendors ranked by real activity: `{id,name,slug,logo,description,businessType,city,zone,rating,reviewCount,soldCount,productCount,topProduct}`. `rating` is the average across the vendor's active APPROVED products (0 when unreviewed); `reviewCount` sums those reviews; `soldCount` sums quantities of its items on DELIVERED vendor orders; `topProduct` is `{id,name,slug,image}` from the first catalogue product that has an image, or `null` when the vendor has no products.

Ranking is computed per request (no stored score, no admin action needed): a Bayesian-weighted rating (prior 4.2 over 5 votes) × 100 + reviewCount × 2 + soldCount, so more stars, more reviews and more sales all move a vendor up. Ties break on reviewCount, then name. Use it for "top vendors near you" home sections; `city`/`zone` narrow it to the customer's delivery area.

**Using it for the "Top Picks Near You" row (mobile/storefront):**

1. Call `/catalog/vendors/top?limit=4` (optionally with the customer's `city`/`zone`). 1–24 items are allowed; the web storefront uses 4 because the row is 4 cards wide plus 2 promo blocks.
2. Render items in the order returned — sorting, filtering to APPROVED vendors and the ranking score are all done server-side. Do not re-sort client-side.
3. Card image: use `logo` (the shop logo uploaded for the vendor in admin) as the primary image, contained rather than cropped. Fall back to `topProduct.image` when `logo` is `null`, and to a letter/placeholder when both are missing.
4. Card text: `name`, `description` (fall back to `businessType`), `rating` with `reviewCount` as `★ 4.3 (28)`, and `soldCount` as `"12 sold"` (or `city` when there are no deliveries yet). Show `topProduct.name` only if you want a "most popular item" line; it is informational, not a separate product tile.
5. Tapping a card opens the vendor page: `/vendors/:slug` using `slug`, or `id` if `slug` is empty.
6. No data yet (fresh install) returns `{items: []}` with 200 — hide the row or show the CMS `featured.items` fallback instead of an error.
7. Results change as reviews and delivered orders come in, so fetch it on each homepage load or cache briefly; there is no admin publish step and nothing to configure for ranking.

### GET /api/v1/catalog/vendors/:vendorId

**Access:** Public. **Body:** None. The path value is the vendor UUID **or** its slug.

**Success:** 200; `data` includes `{id,name,slug,logo,coverImage,description,businessType,city,zone,categories,rating,reviewCount,ratingBreakdown,reviews}`. `logo` and `coverImage` are nullable; `coverImage` is the wide banner rendered at the top of the storefront page. `categories` is `[{id,name,slug}]`. `rating` is the average rating across all reviews left on the vendor's products (one decimal, 0 when unreviewed), `reviewCount` is their total, `ratingBreakdown` maps `"5"`–`"1"` to review counts, and `reviews` is up to 6 recent reviews `{rating,comment,createdAt,customer,product:{name,slug}}` (newest first). Missing/suspended vendor returns 404. Fetch its products using `/catalog/products?vendorId=<id>`.

### POST /api/v1/orders/quote

**Access:** CUSTOMER. No Idempotency-Key needed.

```json
{"addressId":"11111111-1111-4111-8111-111111111111","couponCode":"WELCOME10","paymentMethod":"COD","deliveryOption":"EXPRESS"}
```

To quote or purchase only checked cart items, add the same selection to both requests:

```json
{"addressId":"11111111-1111-4111-8111-111111111111","productIds":["22222222-2222-4222-8222-222222222222"],"paymentMethod":"COD"}
```

Product IDs must already be in this customer's cart. Omitting `productIds` uses the entire cart. Quotes do not modify the cart; checkout removes only selected items. A selection containing both cart and non-cart IDs returns 409; an entirely absent selection returns 422 (empty cart).

Same payload validation as checkout: addressId required; productIds optionally selects 1–100 cart product UUIDs; couponCode optional; paymentMethod defaults COD. The result advertises COD plus configured active platform transfer methods. Unsupported/unconfigured methods fail at checkout.

**Success:** 200; `data: {currency:"PKR", paymentMethods, addressId, subtotalMinor, discountMinor, deliveryMinor, totalMinor, deliveryOption, deliveryEtaMinutes, deliveryLabel, deliveryOptions, vendorOrders, isWspan, cancelledShipments, section}` where `section` is `"wspan"` or `"regular"` — the section this checkout would be flagged into (see checkout). `paymentMethods` lists `COD` plus each enabled payment method: a wallet whose gateway is enabled and configured appears once as an online method, otherwise it appears only as a manual method after an admin activates its platform account (see Online payment gateways).

`deliveryOptions` is the list this basket may choose from: `[{option:"EXPRESS", etaMinutes, label, feeMinor}]` only when every product in the basket offers express, plus `{option:"STANDARD", etaMinutes, label, feeMinor}`. ETAs are the slowest product's for the order, and `label` is ready-to-display text such as `Express delivery within 2 hours`. `feeMinor` is the admin-configured charge for that speed. `deliveryOption` echoes the requested option (defaults `STANDARD`) with its `deliveryEtaMinutes`/`deliveryLabel`; requesting `EXPRESS` for a basket that does not support it returns 422. `deliveryMinor` is the fee for the selected option.

Each quote vendorOrders entry contains `{vendorId,vendorName,deliveryOption,deliveryEtaMinutes,subtotalMinor,discountMinor,deliveryMinor,totalMinor,items}`; `deliveryEtaMinutes` there is that vendor group's own promise (the slowest of its products). Items contain `{productId,name,quantity,unitPriceMinor,images}`. Quote entries are NOT persisted orders and have no order ID or delivery proof.

Validates the customer's current cart, owned address, stock, vendor approval and coupon without vendor city/zone restrictions. Same calculations as checkout; no stock reservation, coupon consumption, cart clearing or order creation. The quote is advisory, not a price/stock lock. Requote when inputs change; checkout revalidates atomically. Errors include 404 address, 422 empty cart/invalid coupon and 409 unavailable stock.

### PATCH /api/v1/vendor/profile

**Access:** Approved VENDOR.

```json
{"name":"Gulberg Market","description":"Fresh everyday groceries","address":"Main Boulevard, Building A"}
```

At least one field required. name/address trimmed 1–200; description up to 5,000. All three optional individually. Other fields rejected, including status, commissionBps, ownerId, bankDetails, city, zone and delivery options (delivery options are per product — set them through `POST`/`PATCH /api/v1/vendor/products`). Changes are audited; owner account email uses separate account administration, not this route.

**Success:** 200; `data: Vendor`. Never accepts another vendor's ID; derives ownership from session.

For a screen-by-screen implementation status, see [IMPLEMENTATION_AUDIT.md](docs/IMPLEMENTATION_AUDIT.md).

Category filters now include products assigned to descendant categories and explicit imported collection memberships. Catalog category responses include optional image and parentSlug. See [catalog seed instructions](prisma/CATALOG_SEED.md) for importing the original storefront products.

## Operations additions (2026-10-15)

These routes use the same bearer authentication and `{data: ...}` response envelope. New paginated lists return `{items,total,page,limit}`; defaults are page=1, limit=20, maximum limit=100. GET and DELETE requests have no body. All `:id` values below are UUIDs.

### GET /api/v1/admin/categories

**Access:** ADMIN. Query: page, limit, search (name, case-insensitive).
**Success:** 200; paginated categories including image, parentSlug, `position`, productIds (explicit collection memberships) and `_count: {products,catalogProducts}`. Sorted by `position` then name.

### POST /api/v1/admin/categories/reorder

**Access:** ADMIN.

```json
{"ids":["<category-uuid-3>","<category-uuid-1>","<category-uuid-2>"]}
```

Stores the given order as `position` 0..n-1 and returns `{ids}`. Send every category you want ordered (max 500 unique UUIDs); the admin console uses the arrows in Categories › Storefront navigation order. Category ids must be unique and exist (422 otherwise). New categories are appended to the end automatically. Audited as `CATEGORIES_REORDERED`. The public `/catalog/categories` list and the storefront navigation follow this order immediately.

### PATCH /api/v1/admin/categories/:id

**Access:** ADMIN. The same optional fields are also supported by POST `/admin/categories` (name and slug required on create).

```json
{"name":"Home essentials","slug":"home-essentials","image":"/api/media/11111111-1111-4111-8111-111111111111","parentSlug":null,"productIds":["22222222-2222-4222-8222-222222222222"]}
```

At least one field on PATCH. Name 1–200 trimmed characters; slug/parentSlug lowercase letters, digits, hyphens, max 180. Image is null, empty, HTTPS URL or single-leading-slash path (max 2,000). Parent must exist; cycles rejected. Renaming a slug updates child parentSlug references. `productIds` optionally replaces the collection membership (max 500 existing product UUIDs); `[]` clears it. Omission preserves memberships. Primary product categories remain controlled by product management. Success: 200 Category (POST 201).

### DELETE /api/v1/admin/categories/:id

**Access:** ADMIN. Optional query parameter `reassignTo` (UUID of another category). Success: 204.

When `reassignTo` is provided, all products currently assigned to this category are atomically reassigned to `reassignTo`. Any vendor whose primary category was this category will have their category updated to `reassignTo`, and `reassignTo` is added to their allowed categories if not already present. Child categories move up to this category's parent. Collection memberships are cleared. The category is then deleted and audited as `CATEGORY_DELETED`.

When `reassignTo` is omitted, returns 409 if products remain in the category. Missing category returns 404. Invalid or identical `reassignTo` returns 422.

### GET /api/v1/admin/coupons

**Access:** ADMIN. Query: page, limit, search (code). Success: 200 paginated Coupon records, including used and active.

### PATCH /api/v1/admin/coupons/:id

**Access:** ADMIN.

```json
{"active":false,"percentBps":1500,"maxDiscountMinor":25000,"minSubtotalMinor":100000,"maxUses":500,"expiresAt":"2027-12-31T18:59:59.000Z"}
```

Any nonempty subset of POST coupon fields plus active boolean. `code` may also be changed. Field validation matches creation; maxUses cannot be below used. Success: 200 Coupon. Deactivating does not change existing orders.

### DELETE /api/v1/admin/coupons/:id

**Access:** ADMIN. Success: 204. Used coupons or coupons referenced by orders return 409; deactivate instead.

### GET /api/v1/finance/remittances

**Access:** ADMIN, FINANCE. Query: page, limit. Success: 200 paginated `{id,riderId,amountMinor,reference,receivedBy,createdAt}` records, newest first.

### GET /api/v1/finance/refunds

**Access:** ADMIN, FINANCE. Query: page, limit. Success: 200 paginated `{id,vendorOrderId,amountMinor,reason,reference,createdBy,createdAt}` records, newest first.

**Updated settlement/refund rules:** Creating a settlement excludes orders with open return requests and includes unsettled negative vendor adjustments. A refund on an already-settled order leaves the original settlement amount unchanged and creates a negative adjustment applied to a future payout. If the resulting payout is not positive, settlement creation returns 409. Vendor pending payable includes unsettled orders, PENDING/PROCESSED settlements, and unapplied adjustments, and can be negative. Settlement responses include adjustments. Refund reference retries with the same shipment, amount and reason return the existing refund; conflicting reference reuse returns 409. These endpoints record external cash/bank operations and do not send money.

### GET /api/v1/delivery/slots

**Access:** CUSTOMER, ADMIN, DISPATCHER. Query: page, limit, city, zone (case-insensitive exact matches). Customers only see active, future slots; admins/dispatchers see all matching slots.

**Success:** 200; paginated `{id,city,zone,startsAt,endsAt,capacity,reserved,available,active,createdAt}`. available is max(0,capacity−reserved).

### POST /api/v1/delivery/slots

**Access:** ADMIN, DISPATCHER.

```json
{"city":"Lahore","zone":"Gulberg","startsAt":"2027-01-20T04:00:00.000Z","endsAt":"2027-01-20T08:00:00.000Z","capacity":20,"active":true}
```

All except active required (defaults true). Times are ISO UTC, start must be future and end after start. Capacity integer 1–10,000. City/zone trimmed text 1–200. Success: 201 DeliverySlot.

### PATCH /api/v1/delivery/slots/:id

**Access:** ADMIN, DISPATCHER.

```json
{"capacity":25,"active":false}
```

Nonempty subset of create fields. Capacity cannot drop below reservations. City/zone/start/end cannot change once reserved. Omit unchanged timestamps; disabling a slot keeps existing bookings intact. Success: 200 DeliverySlot.

**Scheduled checkout:** Add `deliverySlotId` to both quote and checkout:

```json
{"addressId":"11111111-1111-4111-8111-111111111111","deliverySlotId":"22222222-2222-4222-8222-222222222222","paymentMethod":"COD"}
```

The selected slot must match the address city/zone, be active and future, and have capacity. Quote includes `deliverySlot` and does not reserve capacity. Checkout reserves one capacity unit per parent order atomically with stock and coupon use. Idempotent retries do not reserve again. If every child shipment is cancelled, capacity is released. Persisted orders contain deliverySlotId and a historical `deliveryWindow:{startsAt,endsAt,city,zone}` snapshot; operational child order responses include the parent deliveryWindow. No slot ID means normal vendor delivery. Availability may change between quote and checkout (409 full, 422 unavailable/mismatched).

### GET /api/v1/returns

**Access:** CUSTOMER (own requests), approved VENDOR (own shipments), ADMIN, FINANCE, DISPATCHER (all).
**Query:** page, limit. Success: 200 paginated ReturnRequest records including vendorOrder with items, subtotalMinor, discountMinor, refunds and order address/paymentMethod. Return record fields: id,vendorOrderId,customerId,reason,status,note,restocked,refundId,createdAt,updatedAt.

### GET /api/v1/returns/:id

**Access:** CUSTOMER (own requests), approved VENDOR (own shipments), ADMIN, FINANCE, DISPATCHER (all).
**Path:** `id` is the return UUID. No body. Success: 200; a single ReturnRequest with the same `vendorOrder` (items, subtotalMinor, discountMinor, refunds, order address/paymentMethod) returned by the listing, plus the return record fields. Another customer's or vendor's return returns 404 so the API does not reveal it exists; use this instead of reading the return out of a cached list.

### POST /api/v1/returns

**Access:** CUSTOMER.

```json
{"vendorOrderId":"11111111-1111-4111-8111-111111111111","reason":"The delivered item is damaged"}
```

Reason trimmed 5–1,000 characters. Full-shipment returns only: customer must own a delivered shipment, request within RETURN_WINDOW_DAYS (default 14) after deliveredAt, and not already have a return or full refund. One request per shipment. Success: 201, status REQUESTED. A return request does not change order status, stock or money. Other customer's shipments return 404.

### POST /api/v1/returns/:id/actions

**Access:** ADMIN, DISPATCHER.

```json
{"action":"approve","note":"Collection arranged with customer"}
```

```json
{"action":"reject","note":"Return window has expired"}
```

```json
{"action":"receive","note":"All items inspected and resalable","restock":true}
```

Transitions: REQUESTED→APPROVED or REJECTED; APPROVED→RECEIVED. Rejection requires note min 3; note max 1,000, defaults empty; restock defaults false. Receive optionally restores each item's quantity exactly once. Repeated/invalid actions return 409. Success: 200 ReturnRequest. All transitions audited and customer notified. Collection itself is coordinated operationally; this does not assign a reverse-logistics rider.

For a RECEIVED request, use existing `POST /finance/orders/:vendorOrderId/refunds` with amountMinor equal to the remaining full product net (subtotal−discount−previous refunds), reason and actual external refund reference. The shipment must have reconciled payment. Delivery fees excluded. Successful recording marks the return REFUNDED. The refund API rejects open returns before receipt. Approval/receipt never automatically sends money.

### POST /api/v1/uploads

**Access:** ADMIN, approved VENDOR, RIDER. JSON endpoint; no multipart form.

```json
{"filename":"product.png","kind":"IMAGE","data":"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a3ioAAAAASUVORK5CYII="}
```

filename 1–200 chars; kind IMAGE (default) or DOCUMENT. data is raw base64 without a data URL prefix. Max decoded size 5 MB; this route has a 7 MB JSON limit. Images: PNG/JPEG/WebP; documents: PDF only. File signature checked, server-generated UUID filenames; SVG/HTML rejected. Invalid format 422, size 413.

RIDERS may upload only IMAGE; DOCUMENT uploads require ADMIN or an approved VENDOR. A rider uploads one delivery proof photo here per drop-off and then passes the returned `url` as `proofImage` in the `deliver` order action with the exact child `totalMinor`.

**Success:** 201; `data:{id,ownerId,kind,filename,mimeType,size,createdAt,url}`. IMAGE files are written to the public upload directory and served directly as static files at `<API base>/uploads/<id>.<ext>`; set PUBLIC_API_URL so `url` is absolute (`https://api.barwaqt.com/uploads/<id>.<ext>`) and usable by browsers and native clients without knowing a frontend origin. DOCUMENT files stay private and return `/api/media/<id>`, readable only through the authenticated content route. Save this URL in product images/category image separately. Homepage category and benefit icons can also use this `url`: put it in the item's `icon` and publish via `PUT /api/v1/admin/homepage`. Riders upload one IMAGE here per delivery and pass its url as proofImage in the deliver action.

### GET /api/v1/uploads

**Access:** ADMIN, approved VENDOR, RIDER. Body/query: none. Success: 200, array of own latest 100 upload metadata records, each with url. Does not list another account's private documents.

### GET /api/v1/uploads/:id/content

**Access:** Public for IMAGE; owner or ADMIN bearer token for DOCUMENT. Success: 200 binary body with correct Content-Type and X-Content-Type-Options:nosniff. PDFs are attachment/private/no-store. No JSON envelope on success. Missing metadata/file 404. Private files require authenticated owner/admin (401/403). Images are also available directly from static storage at `/uploads/<id>.<ext>`; this route remains for older `/api/media/<id>` references.

### DELETE /api/v1/uploads/:id

**Access:** Owner (approved VENDOR or RIDER) or ADMIN. Success: 204. Rejects 409 if image is referenced by a product, category or historical order item. Rejects 403 for another owner's file. Removes metadata and disk file.

**Storage:** Set UPLOAD_DIR to a persistent directory (default server/uploads). Images live in its `public/` subdirectory and are served by Express at `/uploads`; set PUBLIC_API_URL to the public API origin (for example `https://api.barwaqt.com`) so upload responses return absolute image URLs (production falls back to `https://api.barwaqt.com` when it is unset). Keep the directory backed up with PostgreSQL. Shared/replicated deployments need a shared persistent volume; disk uploads are not S3 replication. Migrations: run `npm run db:generate` and `npm run db:migrate`, then restart the API. RETURN_WINDOW_DAYS controls new customer return eligibility. No provider credentials are needed for these operations. Manual platform bank/wallet transfers are supported as described in Central platform payments; automated merchant gateways are not connected.

### GET /api/v1/admin/vendors/:id

**Access:** ADMIN. Body: none. Success: 200 vendor with owner profile and business details; 404 missing.

### GET /api/v1/admin/products

**Access:** ADMIN. Body: none. Query: page, limit, search, vendorId, categoryId, active (`true`/`false`), reviewStatus (`PENDING`/`APPROVED`/`REJECTED`). Success: 200 `{items,total,page,limit}` including inactive products and products of suspended vendors; each item includes vendor and category.

### PATCH /api/v1/admin/products/:id

**Access:** ADMIN.

```json
{"active":false}
```

Accepts a subset of the vendor product creation fields (name, slug, categoryId, brandId, description, priceMinor, stock, images, attributes, active), with the same validation; `variants` is vendor-managed and is ignored by the admin console. Changes are audited. Content edits reset moderation to PENDING; active=true does not approve. Success: 200 Product.

### GET /api/v1/admin/staff

**Access:** ADMIN. Body: none. Query: page, limit, search, role (RIDER/DISPATCHER/FINANCE). Success: 200 `{items,total,page,limit}`. Password hashes are not exposed.

### PATCH /api/v1/admin/staff/:id

**Access:** ADMIN.

```json
{"active":false}
```

Accepts active boolean and/or role (RIDER/DISPATCHER/FINANCE), at least one field required; unknown fields rejected. Changes are audited. Disabling an account invalidates authenticated access. Success: 200 staff profile.

Administrative vendor updates also accept `city` and `zone` text fields on PATCH `/admin/vendors/:id` to change future service coverage. Existing order address snapshots are preserved.

## Central platform payments (2026-10-15)

All funds belong to Barwaqt's collection flow. Customer bank/JazzCash/Easypaisa transfers go to platform accounts configured by ADMIN; vendors cannot configure destinations or verify payments. COD is collected by the rider and remitted to the platform through finance remittances. Vendor settlements are separate payouts after delivery, payment reconciliation, commission and refund adjustments.

Bank and wallet payments work in two ways: **manual transfer plus admin verification** (account configured here), or **online gateway** (Easypaisa or JazzCash hosted page), see Online payment gateways. No card details are collected by Barwaqt. A manual method is enabled only after an admin configures and activates the platform collection account. A gateway is enabled only after its keys are saved in the admin site (or in `server/.env`) and an admin switches it on. COD remains available. CARD remains unavailable (503 at checkout).

### GET /api/v1/payments/accounts

**Access:** CUSTOMER, ADMIN, FINANCE. **Body:** None.
**Success:** 200; array of `{id,method,accountTitle,accountNumber,bankName,instructions,active,updatedAt}`. ADMIN sees inactive accounts too; customers/finance see active accounts. These are platform-owned account details intended for customers to send transfers.

### PUT /api/v1/payments/accounts

**Access:** ADMIN.

```json
{"method":"BANK_TRANSFER","accountTitle":"Barwaqt platform account","accountNumber":"REPLACE-WITH-PLATFORM-IBAN","bankName":"Your bank","instructions":"Transfer the exact order total and submit your transaction reference.","active":false}
```

Method is BANK_TRANSFER, JAZZCASH or EASYPAISA; one account per method. accountTitle trimmed 1–200; accountNumber trimmed 5–100; bankName max 200 defaults empty; instructions max 1,000 defaults empty; active defaults false. Use the real platform wallet number for wallet methods. Full upsert payload; audited. Success: 200 PaymentAccount. Existing orders retain an immutable snapshot of their original destination, even if this configuration changes.

### GET /api/v1/payments

**Access:** CUSTOMER (own orders), ADMIN/FINANCE (all). **Body:** None.
Query: page (default 1), limit (default 20, max 100), optional status AWAITING_TRANSFER/UNDER_REVIEW/REJECTED/PAID/REFUND_DUE/REFUNDED/CANCELLED.
**Success:** 200 `{items,total,page,limit}`. Each item: `{id,orderId,method,amountMinor,status,accountSnapshot,verifiedAt,verifiedBy,createdAt,updatedAt,submissions,order}`. Submissions include id,reference,method,status,note,reviewedBy,reviewedAt,createdAt. Order summary includes id,customerId,address and vendorOrders (id,status,totalMinor,refunds). No COD rows: COD reconciliation is tracked through rider collections/remittances.

### POST /api/v1/payments/orders/:id/submissions

**Access:** CUSTOMER. **id:** parent order number (`barwaqt-######`, not a vendor shipment).

```json
{"reference":"BANK-OR-WALLET-TRANSACTION-123"}
```

Reference trimmed 3–100 characters, normalized uppercase, unique across all submissions for that method. Requires an owned, unverified prepaid order. A cancelled order can accept a reference for money already transferred, so the platform can verify and refund it; customers must not make a new transfer for a cancelled order. Only one reference may await review at a time. Rejected references remain recorded; customers may submit a different corrected reference. Repeating an existing reference on the same payment returns its existing submission; reuse on another payment returns 409. Submitted references never mark money as received. Success: 201 PaymentSubmission; payment moves to UNDER_REVIEW. Ownership failure 404; already verified/pending review 409.

### POST /api/v1/payments/submissions/:id/review

**Access:** ADMIN, FINANCE. **id:** PaymentSubmission UUID.

```json
{"action":"verify","note":"Exact order amount matched to the platform bank statement"}
```

```json
{"action":"reject","note":"Reference not found in the platform statement"}
```

Action verify/reject; note trimmed 3–1,000 required. Verify must only be used after checking that the exact payment.amountMinor was received in the configured platform account. It records verifiedAt/verifiedBy, sets payment PAID (or REFUND_DUE for already cancelled shipments), sets child cashReceived=true and notifies vendors/customer. It does not execute or query a bank/wallet transfer. A verified submission can be retried idempotently; another submission cannot verify an already paid order. A rejected submission can later be verified by finance if the transfer is actually located; it cannot be rejected twice. Rejection leaves the order reserved and marks REJECTED; the customer can correct the reference, or admin/customer can cancel NEW shipments to release stock and scheduled capacity. Success: 200 PaymentSubmission; audited.

**Updated quote/checkout contract:** paymentMethod additionally accepts BANK_TRANSFER. Quote advertises COD plus configured active methods. For a prepaid checkout, a Payment in AWAITING_TRANSFER is created atomically with orders, stock reservation and coupon use. Response includes `payment` with destination snapshot and submissions. Customer transfers **after** order creation and submits the bank/wallet reference. Idempotency-Key behavior is unchanged. Disabled/unconfigured method returns 503 without reserving stock. The customer checkout and Account → Payments use these APIs; Admin → Payments manages accounts and reviews references.

**Fulfillment and refunds:** Vendor accept is blocked until the platform verifies a prepaid payment (409). Prepaid delivery still requires the drop-off photo, but cashCollectedMinor must be 0 (or omitted); COD deliveries still require the exact shipment amount. The legacy cashReceived field means centrally reconciled payment for both COD and prepaid orders. Unverified orders cannot be settled. Verified, delivered orders can be included in the normal vendor settlement without a rider remittance. If a prepaid shipment is CANCELLED or RETURNED, its refund must be the full remaining shipment total including allocated delivery charges. Use the existing finance refund endpoint after externally returning money. The payment is REFUND_DUE until cancelled-shipment liabilities are recorded; fully refunded parent payments become REFUNDED. Delivered customer returns still refund product net only. Online transfers do not increase rider COD balances.

Admin reports now additionally return `transfersReceivedMinor` (gross verified bank/wallet transfers) and `platformCollectedMinor` (gross verified transfers plus COD remittances). Refund and payout totals remain separate; gross receipts are not the available bank balance.

### Vendor order contact and delivery details

For authorized vendor-order responses from `GET /api/v1/orders` and `GET /api/v1/orders/:id`, `order.customer` contains only `firstName`, `lastName`, `email`, and `phone`; `rider` contains the assigned rider's `firstName`, `lastName`, and `phone`, or null. `order.payment` contains only `status`, or null for COD. Vendor access remains restricted to that vendor's own child orders.

`order.address` is the checkout snapshot: recipient name/phone, kind, apartment, building, street, zone, city, directions and optional latitude/longitude. Customer account contact information is current; the delivery recipient may differ. Item snapshots include productId, name, image, quantity, and unitPriceMinor. Child-order totals include subtotalMinor, discountMinor, deliveryMinor, totalMinor, commissionMinor and payableMinor. Monetary fields are in minor currency units. Events contain status, createdAt and optional note; deliveryWindow, deliveredAt and failureReason describe delivery scheduling and progress where available. Passwords are not returned.

Settlement creation, processing and paid transitions create in-app notifications for the vendor owner. Settlement amount is fixed when created; later refunds may change linked order payable values and create deductions for a future settlement. UI breakdowns distinguish current order values from the fixed settlement amount. Recording PAID requires an external payment reference and does not initiate a bank or wallet transfer.

### GET /api/v1/finance/settlement-preview

**Query:** required vendorId UUID. Example: `/api/v1/finance/settlement-preview?vendorId=11111111-1111-4111-8111-111111111111`.

ADMIN or FINANCE. No body. Returns `data: {eligibleCount, awaitingPaymentCount, heldForReturnCount, adjustmentsMinor, amountMinor}` for unbatched delivered orders. Return and payment blocker counts can overlap. Amount is eligible order payable plus unbatched adjustments and may be non-positive. Preview is advisory; settlement creation rechecks eligibility transactionally.

### GET /api/v1/finance/rider-balances

ADMIN or FINANCE. No body. Returns `data: [{id, firstName, lastName, collectedMinor, receivedMinor, outstandingMinor}]`. Amounts are minor PKR units; outstanding is collected COD minus recorded remittances, across all vendors. Recording a partial remittance does not unlock individual orders: existing reconciliation rules unlock delivered orders once the rider’s outstanding balance is fully received. A delivery is not proof of platform receipt; administrators must record only money actually received. A remittance submitted with `allowShiftEnd: true` lets the rider end the current shift despite the remaining balance; the outstanding amount is unchanged.

## Support contacts and popular searches

### GET /api/v1/catalog/support

Public. No body. Returns `{ "data": { "phone": "", "phone2": "", "email": "", "whatsapp": "" } }`. Empty values mean the contact has not been configured. Vendor Support displays these contacts with call, mail and WhatsApp links.

### POST /api/v1/catalog/contact

Public. Sends the storefront contact form to the support inbox and returns `{ "data": { "message": "..." } }` with status 201. Example body:

```json
{"name":"Ayesha Khan","email":"ayesha@example.com","phone":"03001234567","topic":"Order","orderNumber":"barwaqt-000123","message":"My parcel has not arrived yet."}
```

`name` 2–80 characters, `email` valid, `phone` and `orderNumber` optional strings, `topic` one of `Order`, `Payment`, `Delivery`, `Return`, `Vendor`, `Other` (default `Other`), `message` 10–3000 characters. The email goes to `SMTP_USER`, the official sending account; when that is empty it falls back to the support address from `PUT /api/v1/admin/support`, then `SMTP_FROM`. The sender's email is set as `Reply-To`, so the team can answer by replying. Limited to 5 requests per 10 minutes per client. Success 201; invalid input 422; SMTP not configured 503; mail server unreachable 502 with a message that names the support address.

### GET /api/v1/careers

Public. No body. Returns the open job posts, newest first:

```json
[{"id":"uuid","title":"Operations Executive","department":"Operations","city":"Lahore","employmentType":"Full time","description":"...","requirements":"...","active":true,"createdAt":"2026-12-24T09:00:00.000Z"}]
```

Administrators add and edit these posts with `GET|POST|PATCH|DELETE /api/v1/admin/jobs`. Only posts with `active: true` appear here.

### POST /api/v1/careers/apply

Public. Sends a job application to the support inbox with the CV attached as a PDF, and returns `{ "data": { "message": "..." } }` with status 201. Example body:

```json
{"jobId":"uuid","fullName":"Ayesha Khan","email":"ayesha@example.com","phone":"03001234567","cv":{"filename":"ayesha-cv.pdf","data":"JVBERi0xLjQK..."}}
```

`jobId` is optional and must be an open post (404 when it is missing, 410 when it is closed). `fullName` 2–80 characters, `email` valid, `phone` 7–20 characters. `cv.data` is the PDF file in base64 and must be a real PDF of 5 MB or less (413 when larger, 422 when it is not a PDF). The body limit for this route is 8 MB. The email goes to the same address as the contact form, and the candidate's email is set as `Reply-To`. Limited to 5 requests per 10 minutes per client. Success 201; invalid input 422; SMTP not configured 503; mail server unreachable 502 with a message that names the support address.

### GET /api/v1/admin/jobs

ADMIN only. Query: `page`, `limit`, `search` (matches the title). Returns `{ items, total, page, limit }` of all job posts, active and closed.

### POST /api/v1/admin/jobs

ADMIN only. Body: `title` (2–120 characters, required), `department` and `city` (up to 80 characters), `employmentType` one of `Full time`, `Part time`, `Contract`, `Internship`, `description` and `requirements` (up to 5000 characters), `active` (default `true`). Records `JOB_CREATED`. Success 201 `{data: job}`.

### PATCH /api/v1/admin/jobs/:id

ADMIN only. Accepts any of the fields above and records `JOB_UPDATED`. Success 200 `{data: job}`; unknown id 404.

### DELETE /api/v1/admin/jobs/:id

ADMIN only. No body. Records `JOB_DELETED`. Success 204; unknown id 404.

### GET /api/v1/admin/support

ADMIN only. No body. Returns the same contacts object.

### PUT /api/v1/admin/support

ADMIN only. Replaces all four fields, records SUPPORT_UPDATED in the audit log. Example body:

```json
{"phone":"+923001234567","phone2":"","email":"support@example.com","whatsapp":"+923001234567"}
```

All fields are required strings; use an empty string to remove a contact. Phone fields allow digits, spaces, parentheses, hyphens and an optional leading plus (7–30 characters). Email must be valid or empty. Use a full international number for WhatsApp. Success 200 `{data: contacts}`; invalid input 422; wrong role 403.

### GET /api/v1/admin/settings

ADMIN only. No body. Returns the platform settings:

```json
{"deliveryFeeMinor":15000,"expressDeliveryFeeMinor":30000}
```

`deliveryFeeMinor` is the Standard delivery fee charged per order, in minor units (PKR paisa), and `expressDeliveryFeeMinor` is the Express fee. Until an admin saves a value, each falls back to the server `DELIVERY_FEE_MINOR` configuration (default 15000); Express falls back to the saved Standard fee when it has no value of its own.

### PUT /api/v1/admin/settings

ADMIN only. Replaces the settings and records SETTINGS_UPDATED in the audit log. Example body:

```json
{"deliveryFeeMinor":15000,"expressDeliveryFeeMinor":30000}
```

`deliveryFeeMinor` is required and `expressDeliveryFeeMinor` is optional; both are non-negative integers up to 1,000,000 (PKR 0–10,000). Set 0 for free delivery. Quote and checkout charge the selected speed's fee once per order and split it across the order's vendors by subtotal. Success 200 `{data:{deliveryFeeMinor,expressDeliveryFeeMinor}}`; invalid input 422; wrong role 403.

### POST /api/v1/catalog/searches

Public. Called once when a customer submits the product search box, not on each keystroke or catalog fetch. Body:

```json
{"term":"Basmati rice"}
```

Trimmed input length 2–100. Success 204, no body. Rate limit 20 submissions per minute per IP (429 when exceeded). Terms are normalized to lowercase, whitespace is collapsed, and an aggregate count is stored. No customer ID is stored with the term. Search counting failures must not block product search.

Homepage publishing now accepts `content.searches.limit` (integer 1–100, default 10) and `content.searches.dynamic` (boolean, default true), alongside enabled/title/terms. Admin `terms` are pinned first, followed by searches ranked by aggregate count with alphabetical tie-breaking. Case-insensitive duplicates are removed, then the limit is applied. Set dynamic=false for admin-only tags. No fabricated tags fill an empty result. Public GET /catalog/homepage returns resolved tags in searches.terms; admin GET /admin/homepage returns only editable pinned terms. Publish using the normal homepage version check.

Learned terms can be pruned so test or unwanted searches stop appearing:

### GET /api/v1/admin/search-terms

ADMIN only. **Query:** page, limit, optional search (term contains, case-insensitive). Success: 200 `data:{items,total,page,limit}`, ordered by count descending then term ascending. Each item is `{term, count, updatedAt}`.

### DELETE /api/v1/admin/search-terms/:term

ADMIN only. Deletes one learned term; the path value is normalized exactly like a recorded search (lowercase, collapsed whitespace), so `%20`-encoded input works. Success: 200 `data:{term,deleted:true}`; a term that is not stored returns 404. Records SEARCH_TERMS_DELETE in the audit log. Pinned homepage terms are not affected.

### DELETE /api/v1/admin/search-terms

ADMIN only. Deletes every learned term. Success: 200 `data:{deleted:<count>}`. Records SEARCH_TERMS_CLEAR in the audit log. Pinned homepage terms are not affected.

Requires migration `20261026120000_search_terms` before deploying this backend release.

## Category-scoped coupons

POST /api/v1/admin/coupons now requires `categoryIds`, an array of 1–500 unique existing category UUIDs. PATCH /api/v1/admin/coupons/:id accepts the same field to replace the selection. Coupon responses include categoryIds. Example selection: `{"categoryIds":["11111111-1111-4111-8111-111111111111"]}`.

Coupons match every product shown in the selected categories: the product's primary categoryId, its catalog collection memberships, and products in descendant (subcategory) categories. Quote and checkout compute the percentage, cap, and minimum subtotal from matching items only. Other products and delivery fees are not discounted. Unmatched carts or insufficient eligible subtotals return 422. Vendor discount allocation excludes vendors with no eligible items, including rounding remainders.

Migration `20261027120000_coupon_categories` adds the category selection. Existing coupons have an empty selection and cannot be redeemed until an admin chooses categories. Historical order discounts remain unchanged. Customer checkout uses the existing couponCode payload; no mobile payload change is required.


## SMS phone authentication (Veevo)

Base URL: `https://api.barwaqt.com/api/v1`. These routes use SMS, never WhatsApp. Email authentication routes remain available. Phone-only users have `email: null`; use `phone` as their display identity.

| Method / path | JSON body | Result |
| --- | --- | --- |
| POST `/auth/phone-signup` | `{"phone":"+923001234567","password":"A-long-example-password","firstName":"Ali","lastName":"Khan"}` | Pending customer signup; account is created only after verification |
| POST `/auth/phone-login` | `{"phone":"+923001234567","password":"A-long-example-password","portal":"customer"}` | Signs in an existing eligible account with its phone and signup password; portal may be `customer` or `vendor` |
| POST `/auth/phone-resend` | `{"challengeId":"UUID_FROM_PREVIOUS_RESPONSE"}` | New signup challenge; discard the old ID and code |
| POST `/auth/phone-verify` | `{"challengeId":"UUID_FROM_RESPONSE","code":"123456"}` | Consumes the signup code and returns a session |

Signup challenge response:

```json
{"data":{"challengeId":"uuid","phone":"+923001234567","expiresIn":300,"resendAfter":60,"message":"If this number is eligible, a verification code has been sent by SMS."}}
```

Phone login request:

```json
{
  "phone": "+923001234567",
  "password": "A-long-example-password",
  "portal": "customer"
}
```

**Success:** 200; `data: {accessToken, refreshToken, expiresIn, user, message: "Signed in."}` — the same session shape as `/auth/login`. `phone` and `password` are required; `portal` is `customer` (default) or `vendor`.

Phone login returns a session directly (`data: {user, accessToken, refreshToken, expiresIn, message}`), using the password set at phone signup. It sends no SMS and accepts no OTP; phone ownership was already proven at signup. The web portals store tokens in HttpOnly cookies rather than exposing them in frontend JSON. Mobile clients should store refresh tokens securely. Vendors must already be registered by an administrator. Admin/rider phone login is not supported.

Successful signup verification returns the same session payload. Signup codes expire after 5 minutes, permit 5 attempts, and can be requested once per minute, at most 5 times per hour per phone. Resending invalidates the previous challenge. Errors: `422` invalid/expired code or input, `429` cooldown/limits, `409` duplicate signup or conflicting legacy numbers, `503` missing/dummy provider configuration, `502` provider submission unconfirmed. Phone login returns `401 Invalid credentials` for unknown, disabled, wrong-role or wrong-password accounts.

## Admin SMS / WhatsApp marketing

All endpoints require an ADMIN bearer token.

- GET `/admin/marketing/config` → `data: {smsConfigured, whatsappConfigured, maxRecipients:100}`. Never returns credentials.
- GET `/admin/marketing/campaigns` → `data: [...]` (30 most recent campaigns, including per-recipient `messages`).
- POST `/admin/marketing/campaigns` → HTTP `202`, `data: {id, name, channels, content, messages, createdAt, ...}`. Header `Idempotency-Key` is required (8–100 letters/digits/underscores/hyphens). Same key and payload returns the same campaign; a changed payload returns `409`. Limited to 20 creation requests per hour per IP.

```json
{
  "name": "Weekend offers",
  "channels": ["SMS", "WHATSAPP"],
  "recipients": ["+923001234567"],
  "smsText": "Barwaqt weekend offers are here!",
  "whatsapp": {
    "templateId": 42,
    "headerVariables": [],
    "bodyVariables": ["Weekend offers"]
  }
}
```

Select one or both channels. `smsText` (1–1600 characters) is required for SMS; `whatsapp` is required for WhatsApp, with an approved text-only template ID, up to one header variable, and up to 20 body variables. Recipients: 1–100 numbers, normalized/deduplicated. Credentials are configured exclusively in server `.env`. Missing real keys returns `503`; invalid content returns `422`.

Each message contains `id`, `phone`, `channel`, `status`, `providerId`, `error`, and timestamps. Status is `QUEUED`, `SENDING`, `ACCEPTED`, `FAILED`, or `UNKNOWN`. `ACCEPTED` is provider submission acknowledgement, not a delivery/read receipt. Refresh history to follow background processing. Unknown outcomes are not automatically retried. See [Veevo setup](docs/VEEVO_SETUP.md) for deployment and configuration.

## Google Maps & Location Services

Base URL: `https://api.barwaqt.com/api/v1`. These endpoints power real-time address lookup, location search, and GPS coordinate reverse-geocoding for mobile apps, vendor portal, admin console, and storefront. Configured with `GOOGLE_MAPS_API_KEY` supporting Google Places API (New), Geocoding API, and Place Details API. When dummy credentials or development keys are active in offline test environments, the endpoints automatically provide built-in Pakistani city/zone fallbacks so UI development works without live Google billing.

### 1. GET /api/v1/maps/config

**Access:** Public / Any. **Query:** None.

Returns client configuration and default map center for Pakistan. Never exposes the server API key.

```json
{
  "data": {
    "mapsConfigured": true,
    "defaultCenter": {
      "latitude": 33.6844,
      "longitude": 73.0479
    },
    "country": "PK"
  }
}
```

### 2. GET /api/v1/maps/search (Alias: /api/v1/maps/autocomplete)

**Access:** Public / Any.

**Query parameters:**
- `query` (or `q`): string (required, 1–200 characters) — address, area, or place name (e.g., `Chitral`, `Liberty Market`, `F-7`, `Clifton`).
- `sessionToken`: string (optional) — Google Places session UUID for billing grouping.

**Success:** 200; `data: [...]`. Array of matched place predictions in Pakistan with parsed `city` and `zone`:

```json
{
  "data": [
    {
      "placeId": "ChIJJ9brII1S2zgRD07arjb5Sw8",
      "description": "Chitrāl, Pakistan",
      "mainText": "Chitrāl",
      "secondaryText": "Pakistan",
      "city": "Chitrāl",
      "zone": "Chitrāl"
    }
  ]
}
```

### 3. GET /api/v1/maps/reverse-geocode

**Access:** Public / Any.

Converts GPS coordinates (obtained from mobile device GPS `expo-location` / `react-native-geolocation` or browser `navigator.geolocation`) into a structured address with city, zone, and street.

**Query parameters:**
- `lat` (or `latitude`): number (required, -90 to 90)
- `lng` (or `longitude`): number (required, -180 to 180)

**Success:** 200:

```json
{
  "data": {
    "formattedAddress": "Jinnah Super Market, College Road, F-7, Islamabad, Pakistan",
    "street": "Jinnah Super Market, College Road",
    "zone": "F-7",
    "city": "Islamabad",
    "country": "Pakistan",
    "latitude": 33.7215,
    "longitude": 73.0567,
    "placeId": "ChIJbU60gyn83zgR_qqxfD0GlDs"
  }
}
```

### 4. GET /api/v1/maps/place-details

**Access:** Public / Any.

Retrieves exact latitude, longitude, and parsed address components for a `placeId` selected from `/maps/search`.

**Query parameters:**
- `placeId`: string (required)
- `sessionToken`: string (optional)

**Success:** 200:

```json
{
  "data": {
    "placeId": "ChIJbU60gyn83zgR_qqxfD0GlDs",
    "name": "F-7 Markaz",
    "formattedAddress": "F-7 Markaz, Islamabad, Pakistan",
    "street": "College Road",
    "zone": "F-7",
    "city": "Islamabad",
    "country": "Pakistan",
    "latitude": 33.7215,
    "longitude": 73.0567
  }
}
```

### 5. Saving the Location as a Customer Delivery Address

Both the web application and mobile applications can save the location to the customer's account using either of two methods:

#### Method A: Direct Save from Location Coordinates (1-step)
**POST `/api/v1/customer/addresses/from-location`**
**Access:** Customer Bearer Token.

Automatically reverse-geocodes the coordinates and saves the address in a single request:

```json
{
  "latitude": 33.7215,
  "longitude": 73.0567,
  "kind": "Home",
  "phone": "+923001234567",
  "firstName": "Ali",
  "lastName": "Khan",
  "street": "Street 12, House 4B",
  "building": "Silver Heights",
  "apartment": "Flat 302",
  "directions": "Near post office"
}
```

#### Method B: Standard Customer Address Creation
**POST `/api/v1/customer/addresses`**
**Access:** Customer Bearer Token.

Supply the resolved fields alongside `latitude` and `longitude`:

```json
{
  "kind": "Home",
  "firstName": "Ali",
  "lastName": "Khan",
  "phone": "+923001234567",
  "city": "Islamabad",
  "zone": "F-7",
  "street": "Street 12, House 4B",
  "building": "Silver Heights",
  "apartment": "Flat 302",
  "directions": "Ring bell on gate",
  "latitude": 33.7215,
  "longitude": 73.0567
}
```

## Multi-Category Vendor Support and Per-Category Commissions

Vendors can serve multiple categories simultaneously, and administrators can define customized commission rates on a per-category basis for each vendor.

### 1. Vendor Creation: POST `/api/v1/admin/vendors`
- `categoryIds`: Array of 1–50 category UUIDs. The first category in the array serves as the primary category (`categoryId`).
- `categoryCommissions`: Object mapping category UUID to commission rate in basis points (`1000` = 10%). Any selected category omitted from this object inherits that category's global platform rate (`commissionBps`).
- `businessType`: Optional (defaults to the primary category name or `"Retail"`).

Example request payload:
```json
{
  "email": "vendor@example.com",
  "password": "VendorPassword123!",
  "phone": "+923001234568",
  "firstName": "Sara",
  "name": "Gulberg Market",
  "slug": "gulberg-market",
  "city": "Lahore",
  "zone": "Gulberg",
  "address": "Main Boulevard",
  "categoryIds": ["cat-uuid-1", "cat-uuid-2"],
  "categoryCommissions": {
    "cat-uuid-1": 800,
    "cat-uuid-2": 1200
  },
  "bankDetails": {
    "method": "BANK_TRANSFER",
    "accountTitle": "Vendor Business",
    "accountNumber": "00123456789",
    "bankName": "Example Bank"
  }
}
```

### 2. Vendor Update: PATCH `/api/v1/admin/vendors/:id`
All fields optional. Accepts `categoryIds` to replace the vendor's assigned categories and `categoryCommissions` to update or override individual category rates:
```json
{
  "categoryIds": ["cat-uuid-1", "cat-uuid-2"],
  "categoryCommissions": {
    "cat-uuid-1": 750,
    "cat-uuid-2": 1500
  }
}
```

### 3. Order Commission Calculation
During checkout (`POST /api/v1/customer/orders/checkout`), order items are grouped per vendor. For each vendor child order:
1. Item nets are allocated proportionally from the vendor order net total (`subtotal - discount`).
2. Each item's commission is calculated using the vendor's rate for that product's category (`vendor.categoryCommissions[product.categoryId]`), falling back to `vendor.commissionBps`.
3. Total `commissionMinor` is the exact sum of individual product commissions, and `payableMinor = net - commissionMinor`.

## Product page promo banners (2026-11-08)

The banners under the gallery on the product details page (`/product/:id`) are no longer hard-coded in the storefront. They are read from `content.productPromos` in the homepage document and published through the existing homepage endpoints.

| Method / path | Result |
| --- | --- |
| GET `/api/v1/catalog/homepage` | Public; returns `content.productPromos` |
| GET `/api/v1/admin/homepage` | ADMIN; same shape for the editor |
| PUT `/api/v1/admin/homepage` | ADMIN; accepts `content.productPromos` with the current `version` |

Example `productPromos` inside the published `content`:

```json
{
  "productPromos": {
    "enabled": true,
    "items": [
      {"image": "/product/cashback.webp", "alt": "Cashback promotion", "href": "/category/deals"},
      {"image": "https://cdn.example.com/grocery-banner.webp", "alt": "Fresh groceries", "href": "/category/grocery"}
    ]
  }
}
```

- `enabled: false` hides the banner block on every product page; the rest of the homepage is unaffected.
- `items` accepts up to 4 banners, rendered in order and each wrapped in a link to `href`. `href` uses the normal homepage link rules (an internal path starting `/`), so it can target a category (`/category/deals`), a product (`/product/<uuid>`), a search (`/?q=rice`) or any internal page.
- `image` is an uploaded `/uploads/...` path, another internal path such as `/product/cashback.webp`, or an HTTPS URL. Protocol-relative images (`//host/image.webp`) are rejected on publish.
- `alt` is the image description (1–160 characters) and is also used as the link's accessible label.
- Admin UI: Homepage → section dropdown → **Product page promo banners** → Add item → upload the image, set the description and link → Publish homepage.

No migration is required. A homepage document published before this release is returned with two defaults (`/product/cashback.webp` → `/category/deals` and `/product/grocery-banner.webp` → `/category/grocery`), and the storefront falls back to those same static images if the field is absent. The section is persisted the first time an admin publishes the homepage.

## Product brands (2026-11-25)

Brands are first-class records (Apple, Samsung, Xiaomi, etc.) used by vendor products and the customer storefront. This requires the `20261125203300_add_brand_model` migration. `Product.brandId` is nullable: deleting a brand detaches it from its products without deleting or unpublishing them. The admin console manages brands under **Brands**, vendors choose one in the product editor, and the storefront shows a brand strip above popular searches. Seeded starter brands and their logos can be published with `npm run db:seed:brands`.

### GET /api/v1/admin/brands

**Access:** ADMIN.

**Query:** page, limit (default 20, max 100); optional search (name, case-insensitive).

**Body:** None.

**Success:** 200; `data: {items, total, page, limit}`, sorted by name. Each item includes the brand fields and `_count: {products}` with the number of products currently linked to the brand.

### POST /api/v1/admin/brands

**Access:** ADMIN.

**Example JSON body:**

```json
{
  "name": "Samsung",
  "slug": "samsung",
  "image": "/uploads/11111111-1111-4111-8111-111111111111.png",
  "description": "Phones, tablets, TVs and appliances."
}
```

**Success:** 201; `data: Brand`.

Required: name (trimmed 1–200 characters) and slug (lowercase letters, digits and hyphens, 1–180 characters, globally unique). Optional: image (null, empty, HTTPS URL or single-leading-slash path, max 2,000 characters) and description (max 5,000 characters, default empty). Logo images are uploaded through `POST /uploads` with kind IMAGE; the returned `/uploads/...` URL can be stored directly. Audit action: `BRAND_CREATED`.

### PATCH /api/v1/admin/brands/:id

**Access:** ADMIN.

```json
{"name":"Samsung Electronics","image":"https://cdn.example.com/samsung.png"}
```

Any nonempty subset of name, slug, image and description, with the same validation as creation. `image: null` removes the logo. Success: 200 Brand; missing brands return 404. Audit action: `BRAND_UPDATED`.

### DELETE /api/v1/admin/brands/:id

**Access:** ADMIN. Success: 204. Products linked to the brand keep their listings and are detached (`brandId` becomes null). Missing brands return 404. Audit action: `BRAND_DELETED`.

Vendor product create and update accept an optional nullable `brandId` (UUID of an existing brand); send `null` to clear it. Product responses from `/catalog/products`, `/catalog/products/:id` and `/vendor/products` include `brandId` and the related `brand` object. `/admin/products` includes the `brandId` scalar but not the joined brand object. Changing `brandId` follows the same moderation reset rules as other listing content.



## Online payment gateways: Easypaisa and JazzCash (2026-12-23)

A customer can pay the whole order total on the provider's own secure page. Barwaqt never sees or stores card or wallet PIN data. The provider sends the result back to this API, the API checks the amount and the reference, and the order is released to the vendors automatically. Staff do not verify these payments by hand.

Each wallet has two possible modes, and one mode wins:

1. **Online gateway** – the gateway is switched on in Admin → Payments and all of its keys are saved (in the admin site, or in `server/.env` as the fallback). The order is created with `AWAITING_ONLINE`; the customer is sent to the provider page.
2. **Manual transfer** – the gateway is off or not configured. The order is created with `AWAITING_TRANSFER`; the customer transfers money and submits a reference, as described in Central platform payments.

### Keys: admin site first, server/.env as fallback

The keys are saved from Admin → Payments → JazzCash / Easypaisa tab and stored in `PaymentGateway.credentials`. A key saved in the admin site wins over `server/.env`; an empty admin value falls back to the env name. The API never returns a key value, only whether it is set and where the value came from (`ADMIN` or `ENV`). Only `MODE`, the callback URL and the env fallback names stay in `server/.env`.

| Variable | Used for |
| --- | --- |
| `JAZZCASH_MODE` | `SANDBOX` or `LIVE` (default `SANDBOX`) |
| `JAZZCASH_MERCHANT_ID` | Merchant id from JazzCash |
| `JAZZCASH_PASSWORD` | Merchant password from JazzCash |
| `JAZZCASH_INTEGRITY_SALT` | Integrity salt used to sign each request |
| `EASYPAISA_MODE` | `SANDBOX` or `LIVE` (default `SANDBOX`) |
| `EASYPAISA_STORE_ID` | Store id from Easypaisa |
| `EASYPAISA_EMAIL` | Email address sent on the Easypaisa page |
| `EASYPAISA_HASH_KEY` | Hash key from Easypaisa (16, 24 or 32 characters) |
| `PUBLIC_API_URL` | Used to build the callback URL (`https://api.example.com/api/v1`) |
| `PAYMENT_CALLBACK_URL` | Optional full override of the callback URL |

Keys typed in the admin site take effect at once, with no restart. Only a change to `.env` needs `pm2 restart barwaqt-api --update-env`. Admin → Payments has one tab per method (Bank transfer, JazzCash, Easypaisa). A wallet tab shows its mode, the callback URL to register with the provider, one input per key with `Saved (from admin panel)`, `Saved (from server/.env)` or `Not set`, a Save keys button and a Turn on / Turn off button. An empty input keeps the saved value. A gateway with a missing or invalid key cannot be turned on (422). Key values are never written to the audit log.

Provider endpoints used (chosen by `*_MODE`):

- JazzCash sandbox `https://sandbox.jazzcash.com.pk/ApplicationAPI/API/Payment/DoTransaction`, live `https://payments.jazzcash.com.pk/ApplicationAPI/API/Payment/DoTransaction`.
- Easypaisa sandbox `https://easypaystg.easypaisa.com.pk/easypay/Index.jsf`, live `https://easypay.easypaisa.com.pk/easypay/Index.jsf`.

### GET /api/v1/payments/gateways

**Access:** ADMIN, FINANCE. **Body:** None.
**Success:** 200; array of `{gateway,label,enabled,configured,mode,callbackUrl,callbackReady,fields}`. `fields` is a list of `{key,label,envName,secret,required,set,source}` and never contains key values. `source` is `ADMIN`, `ENV` or empty.

### PUT /api/v1/payments/gateways/:gateway

**Access:** ADMIN. **gateway:** `JAZZCASH` or `EASYPAISA`.

```json
{"enabled":true,"credentials":{"merchantId":"MC12345","password":"…","integritySalt":"…"}}
```

Saves the keys, the on/off switch, or both. `enabled` optional boolean; `credentials` optional object of non-empty strings, with `merchantId`, `password`, `integritySalt` for JazzCash and `storeId`, `email`, `hashKey` for Easypaisa. An absent or empty key keeps the stored value, so a secret never has to be retyped. `hashKey` must be 16, 24 or 32 characters (422). Enabling a gateway whose keys are still incomplete returns 422. Audited as PAYMENT_GATEWAY_UPDATED with the key names only. Success: 200 `{gateway,enabled,keysSaved}`.

### POST /api/v1/payments/orders/:id/gateway

**Access:** CUSTOMER. **id:** parent order number (`barwaqt-######`).

```json
{"method":"JAZZCASH"}
```

Starts or retries an online payment for an owned order. `method` is `JAZZCASH` or `EASYPAISA` and must equal the order's payment method. Allowed only while the payment is `AWAITING_ONLINE` or `FAILED`. Creates one GatewayAttempt with a unique `txnRef` (max 20 characters) and leaves the payment at `AWAITING_ONLINE`. Success: 200 `{gateway,mode,txnRef,amountMinor,formMethod,url,fields}`. The browser must build a form with `fields` and post it to `url` (the customer web app does this automatically after checkout). Repeated calls create a new attempt, so a failed payment can be retried.

### POST /api/v1/payments/gateway/callback/:gateway

**Access:** public, form encoded or query string, no auth. This is the `postBackURL` given to the provider.

JazzCash sends its `pp_*` fields back with `pp_ResponseCode` and `pp_SecureHash`. The API recomputes the HMAC-SHA256 signature from `JAZZCASH_INTEGRITY_SALT` and rejects a mismatch. Easypaisa sends `orderRefNum`, `amount` and `status`; the amount and the stored attempt are checked. The amount is compared with `GatewayAttempt.amountMinor` (JazzCash reports paisa, Easypaisa reports PKR with decimals).

Results:

- Code `000` and the amount matches: attempt `PAID`, payment `PAID`, `verifiedAt` set, `cashReceived` set for the child orders, vendors are told the order is ready for acceptance, the customer gets a notification. Repeated callbacks are idempotent.
- Code `000` but a different amount: attempt `MISMATCH`, payment `UNDER_REVIEW`. Staff must check the provider portal and settle or refund manually.
- Any other code: attempt `FAILED`, payment `FAILED`, customer is told to try again.

The API always answers with a 303 redirect to `<WEB_URL>/profile?payment=<status>&order=<orderId>`; unknown references log `[gateway] callback ... unknown reference` and redirect with `payment=UNKNOWN`.

### Statuses and reporting

Payment status adds `AWAITING_ONLINE` and `FAILED` to the existing list, and `GET /api/v1/payments` accepts both in `status`. Online rows have `gateway` set and an `accountSnapshot` of `{gateway,mode,reference}` instead of an account title and number; they have no manual submissions, so `POST /payments/orders/:id/submissions` returns 409 for them. `attempts` (id, status, responseCode, responseNote, createdAt) is included for staff diagnosis.

Auto-paid online orders follow the same fulfilment rules as verified transfers: vendor accept needs the paid state, prepaid delivery needs `cashCollectedMinor` 0, and a cancelled or returned shipment still needs a finance refund.

### Test steps

1. Set sandbox keys, keep both `*_MODE=SANDBOX`, restart the API, and turn the gateway on in the admin site.
2. `GET /api/v1/payments/gateways` must show `configured:true` and a `callbackUrl` that the provider can reach from the internet.
3. Register that callback URL in the provider merchant portal (JazzCash: Return URL; Easypaisa: post back URL, or use the value the admin page shows).
4. Place a customer order with that method. The order must be `AWAITING_ONLINE` and the browser must land on the provider page.
5. Pay with the sandbox test wallet. The provider posts back, `pm2 logs barwaqt-api` shows `[gateway] callback ... status=PAID`, and the order appears as PAID in Admin → Payments and in the customer's Account → Payments.

### Troubleshooting

| Symptom | Cause |
| --- | --- |
| Gateway cannot be turned on (422) | A required key is not set in the admin tab or `server/.env`, or the Easypaisa hash key is not 16/24/32 characters, or no callback URL can be built |
| Checkout shows the method as unavailable | Gateway is off, not configured, or restart was skipped after the `.env` edit |
| Provider page shows an error page | Store id, merchant id, password or hash key does not match the mode (sandbox vs live) |
| Payment stays AWAITING_ONLINE | The provider cannot reach the callback URL, or the result went to another host; check `[gateway] callback` logs |
| Attempt MISMATCH | The amount charged does not equal the order total |
