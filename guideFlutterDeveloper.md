# Flutter push notification guide (customer app and rider app)

This guide tells the Flutter developer how to add push notifications to the **customer app** and the **rider app**.
The backend already sends the messages. The app gets the Firebase token, saves it to the API, and shows the notification.

Read the whole guide before you start. Steps come in order.

---

## 1. How it works

```
Admin or vendor changes an order
        │
        ▼
Node API (server/src/services/order.service.js)
        │  after the database commit
        ▼
sendPushToUser(userId, {title, body, data})      server/src/services/push.service.js
        │  reads all DeviceToken rows of that user
        ▼
Firebase Cloud Messaging (Admin SDK, service account in server/.env)
        │  data-only message, android priority high
        ▼
Phone: customer app or rider app
        │  background handler reads data
        ▼
Local notification (flutter_local_notifications)
        │  user taps
        ▼
App opens the order screen for data.orderId
```

Facts you must know:

1. The backend and both apps use **one Firebase project**. The server has the service account keys. The apps only have their own `google-services.json` / `GoogleService-Info.plist`.
2. The app **never sends** a push. The app only **registers its token** and **shows** what it receives.
3. The message has **no `notification` block**. It is a data-only message. The operating system shows nothing by itself. Your app must show the notification from the background handler.
4. One user can have many devices. The server sends one message to all of them.
5. The server sends push **after** the database commit. A failed push never cancels the order change.
6. The server sends the same push only once in 60 seconds for the same user, type, order and status. Do not add your own send logic.

---

## 2. What the backend already has

### 2.1 Server environment (backend owner, not you)

`server/.env`:

```
FIREBASE_PROJECT_ID=barwaqt
FIREBASE_CLIENT_EMAIL=firebase-adminsdk-...@barwaqt.iam.gserviceaccount.com
FIREBASE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n"
```

Ask the backend owner for the project id. It must be the same project as your `google-services.json`.
Never put these server keys in the mobile app.

### 2.2 The token table

Every token is a row in `DeviceToken` (PostgreSQL, Prisma model in `server/prisma/schema.prisma`):

| Column | Meaning |
|---|---|
| `id` | UUID |
| `userId` | The signed-in account that owns this phone |
| `token` | FCM registration token. It is **unique** in the table |
| `platform` | `WEB`, `ANDROID` or `IOS` |
| `createdAt` | When the token was first saved |

Saving a token is an **upsert on `token`**:

- New token → new row for the signed-in user.
- Known token → the row moves to the current user and the platform is updated.

So one phone has one row. If user A logs out and user B logs in on the same phone, B's registration takes over that row.
This is why you must **delete the token on logout** (section 7).

When FCM says a token is dead (`messaging/registration-token-not-registered` or `messaging/invalid-argument`), the backend deletes that row by itself. No app action is needed.

### 2.3 API endpoints you use

Base URL: `https://api.barwaqt.com/api/v1`

| Method | Path | Auth | Use |
|---|---|---|---|
| POST | `/auth/login` | Public | Get `accessToken`, `refreshToken`, `user` |
| POST | `/auth/refresh` | Public | New access token when the old one expires (15 minutes) |
| POST | `/notifications/devices` | Bearer | Save the FCM token |
| DELETE | `/notifications/devices` | Bearer | Remove the FCM token |
| GET | `/notifications` | Bearer | In-app notification list (bell icon) |
| PATCH | `/notifications/:id/read` | Bearer | Mark one notification as read |
| GET | `/notifications/badges` | Bearer | Unread count |
| GET | `/orders` | Bearer | Order list (customer: own orders; rider: own assignments) |
| PATCH | `/orders/:id/location` | Bearer, RIDER | Send the rider position while on a delivery |
| POST | `/rider/shifts` | Bearer, RIDER | Start, break, resume or end a shift |

Login body: `{"identity":"<email or phone>","password":"<password>"}`.
Register device body: `{"token":"<fcm token>","platform":"ANDROID"|"IOS"}`. Extra keys are rejected (`422`).
Delete device body: `{"token":"<fcm token>"}`.
The `token` field takes 20 to 4096 characters.

### 2.4 What the server sends

Push for the rider on assignment (`order.service.js`, function `assign`):

```json
{
  "type": "ORDER_ASSIGNED",
  "orderId": "barwaqt-088544",
  "title": "New delivery assigned",
  "body": "You have been assigned delivery order barwaqt-088544. Collect it from <vendor name>.",
  "link": "/"
}
```

Push for the customer on every status change (`order.service.js`, function `transition`):

```json
{
  "type": "ORDER_STATUS",
  "orderId": "barwaqt-088544",
  "status": "PICKED_UP",
  "title": "Order picked up",
  "body": "Your rider picked up order barwaqt-088544 and is on the way.",
  "link": "/profile"
}
```

Customer status values: `PREPARING`, `READY`, `ASSIGNED`, `PICKED_UP`, `DELIVERED`, `CANCELLED`, `FAILED`, `RETURNED`.

Also sent to the customer, with `type: "ORDER_STATUS"` and `status: "ASSIGNED"`, when a rider is assigned.

| Key | Always present | Use in the app |
|---|---|---|
| `type` | yes | `ORDER_ASSIGNED` (rider) or `ORDER_STATUS` (customer). Treat as an open list; ignore unknown types |
| `orderId` | yes | Open the order screen |
| `title` | yes | Notification title |
| `body` | yes | Notification text |
| `link` | no | Web path only. A Flutter app can ignore it |
| `status` | customer messages only | New order status |

**Every value arrives as a String**, including numbers. Do not cast to int.

The server log lines you can use while testing (backend console):

```
[push] device registered { userId: '…', role: 'RIDER', platform: 'ANDROID', token: 'abc123…' }
[push] user=… type=ORDER_ASSIGNED order=barwaqt-088544 devices=1 title="New delivery assigned"
[push] user=… type=ORDER_ASSIGNED order=barwaqt-088544 sent: ok=1 fail=0 devices=1 platform=ANDROID
```

---

## 3. Firebase console work (once per app)

Do this with the backend owner. Use the **same project** as `FIREBASE_PROJECT_ID`.

1. Open Firebase console → the Barwaqt project → Project settings.
2. Add app → Android → package name of the customer app (for example `com.barwaqt.customer`).
3. Add app → Android → package name of the rider app (for example `com.barwaqt.rider`).
4. Add app → iOS → bundle id of each app, if you build for iOS.
5. Download `google-services.json` for each Android app and `GoogleService-Info.plist` for each iOS app.
6. iOS only: Project settings → Cloud Messaging → upload the **APNs authentication key** (`.p8`). Without it, iOS push never arrives.

Give the backend owner the two package names if they need to check the project.

---

## 4. Flutter project setup

### 4.1 Packages

`pubspec.yaml` (both apps):

```yaml
dependencies:
  firebase_core: ^3.6.0
  firebase_messaging: ^15.1.3
  flutter_local_notifications: ^18.0.1
```

Run `flutter pub get`.

### 4.2 Android

1. Put `google-services.json` in `android/app/`.
2. In `android/build.gradle.kts` (or `build.gradle`) add the Google services plugin classpath. In `android/app/build.gradle.kts` apply `com.google.gms.google-services`.
3. Android 13 and later need the runtime permission `POST_NOTIFICATIONS`. Ask for it from a button tap or after login, not at cold start. The permission request happens in `requestPermission()` (section 6).
4. If you use Google Maps or background location in the rider app, set the location permissions as you already do. They are separate from push.

### 4.3 iOS

1. Put `GoogleService-Info.plist` in `ios/Runner/` and add it to the Runner target in Xcode.
2. Xcode → Runner → Signing & Capabilities → add **Push Notifications**.
3. Add **Background Modes** → tick **Remote notifications**.
4. Ask for notification permission from a user action.

---

## 5. Start Firebase in the app

`lib/main.dart`:

```dart
import 'package:firebase_core/firebase_core.dart';
import 'package:flutter/material.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await Firebase.initializeApp();
  runApp(const BarwaqtApp());
}
```

If the app already starts Firebase, keep your code. Only check the project id matches the server.

---

## 6. Get the token and save it

Run this **after the user is signed in**. The endpoint needs a Bearer access token.

```dart
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/foundation.dart';

class PushService {
  PushService(this._api); // your existing API client with the access token
  final ApiClient _api;

  Future<void> registerForUser() async {
    final messaging = FirebaseMessaging.instance;

    // 1. Ask for permission. iOS shows a dialog; Android 13+ needs it too.
    final settings = await messaging.requestPermission(
      alert: true,
      badge: true,
      sound: true,
    );
    if (settings.authorizationStatus == AuthorizationStatus.denied) {
      // The user said no. Keep the app usable; ask again later from a button.
      return;
    }

    // 2. iOS: let FCM use the APNs token.
    if (defaultTargetPlatform == TargetPlatform.iOS) {
      await messaging.setForegroundNotificationPresentationOptions(
        alert: false, badge: true, sound: false,
      );
    }

    // 3. Read the FCM registration token.
    final token = await messaging.getToken();
    if (token == null) return;

    // 4. Save it. Safe to call on every app start: the server upserts.
    await _api.post(
      '/notifications/devices',
      body: {
        'token': token,
        'platform': defaultTargetPlatform == TargetPlatform.iOS ? 'IOS' : 'ANDROID',
      },
    );

    // 5. Save the new token whenever FCM rotates it.
    messaging.onTokenRefresh.listen((next) {
      _api.post(
        '/notifications/devices',
        body: {
          'token': next,
          'platform': defaultTargetPlatform == TargetPlatform.iOS ? 'IOS' : 'ANDROID',
        },
      );
    });
  }
}
```

Rules for this call:

- Call `registerForUser()` after **login** and after **app start with a saved session**.
- Call it again when the user changes account. The upsert moves the token to the new user.
- Store the last registered token in your local storage, so logout can delete the same string.
- A `201` response means saved. `401` means the access token is missing or expired: refresh it and retry.
- Never send an empty or fake token. The server needs 20 or more characters.

---

## 7. Remove the token on logout

Do this **before** you clear the saved session. The call needs the access token.

```dart
Future<void> unregisterOnLogout() async {
  final token = await FirebaseMessaging.instance.getToken();
  if (token != null) {
    await _api.delete('/notifications/devices', body: {'token': token});
  }
  // Optional: stop this phone from receiving anything for the old account.
  await FirebaseMessaging.instance.deleteToken();
}
```

If you skip this step, the next rider or customer who logs in on the same phone can get the previous user's deliveries until the new user registers.

---

## 8. Show the notification

The message has no `notification` block, so the OS shows nothing. Two handlers are needed:
one for the background, one for the foreground.

### 8.1 Background handler (top level, outside any class)

`lib/push/background.dart`:

```dart
import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';

const channelId = 'barwaqt_orders';

@pragma('vm:entry-point') // keep this function when the app is stripped
Future<void> onBackgroundMessage(RemoteMessage message) async {
  await Firebase.initializeApp();
  await showOrderNotification(message.data);
}

Future<void> showOrderNotification(Map<String, dynamic> data) async {
  final plugin = FlutterLocalNotificationsPlugin();
  const android = AndroidInitializationSettings('@mipmap/ic_launcher');
  const ios = DarwinInitializationSettings();
  await plugin.initialize(
    const InitializationSettings(android: android, iOS: ios),
    onDidReceiveNotificationResponse: (reply) {
      // Route to the order screen here.
    },
  );

  // Android 8+ needs a channel. Creating it again is safe.
  await plugin
      .resolvePlatformSpecificImplementation<AndroidFlutterLocalNotificationsPlugin>()
      ?.createNotificationChannel(const AndroidNotificationChannel(
        channelId,
        'Order updates',
        description: 'Delivery and order status updates',
        importance: Importance.high,
      ));

  await plugin.show(
    DateTime.now().millisecondsSinceEpoch ~/ 1000,
    data['title'] ?? 'Barwaqt',
    data['body'] ?? '',
    NotificationDetails(
      android: AndroidNotificationDetails(
        channelId,
        'Order updates',
        importance: Importance.high,
        priority: Priority.high,
      ),
      iOS: const DarwinNotificationDetails(),
    ),
    payload: data['orderId'],
  );
}
```

Register the handler **before** `runApp`:

```dart
FirebaseMessaging.onBackgroundMessage(onBackgroundMessage);
```

### 8.2 Foreground and tap handling

```dart
void listenToMessages() {
  // App is open: show your own banner or a local notification.
  FirebaseMessaging.onMessage.listen((message) {
    showOrderNotification(message.data);
  });

  // App was in the background, the user tapped the notification.
  FirebaseMessaging.onMessageOpenedApp.listen((message) {
    _openOrder(message.data['orderId']);
  });

  // App was closed and started by a tap on the notification.
  FirebaseMessaging.instance.getInitialMessage().then((message) {
    if (message != null) _openOrder(message.data['orderId']);
  });
}

void _openOrder(String? orderId) {
  if (orderId == null) return;
  // Customer app: push the order details screen for this order.
  // Rider app: push the delivery screen for this order.
}
```

### 8.3 In-app notification list

Push and the inbox are two different lists. The bell icon should read `GET /notifications` (newest 100) and use `GET /notifications/badges` for the unread count. Push is short-lived; the inbox keeps the history.

The backend creates an inbox row for these events:

- Rider assigned → rider, customer and vendor.
- Order status change → customer and vendor, plus a copy to all admins on `DELIVERED`, `FAILED` and `RETURNED`.

Only the rider and the customer also get a push. Vendor and admin inbox rows have no push yet.

---

## 9. What each app should do

### 9.1 Customer app

| When | Action |
|---|---|
| Login and app start with session | `registerForUser()` |
| Logout | `unregisterOnLogout()` |
| `onMessage` | Show a small in-app banner: `title` and `body` |
| Tap on a notification or `onMessageOpenedApp` | Open `/orders/:orderId` screen, refreshed from `GET /orders/:orderId` |
| Unknown `type` | Ignore it, or only refresh the order screen |

Use `status` to pick the screen or the hint text. Example: `PICKED_UP` shows "Your rider is on the way".

### 9.2 Rider app

| When | Action |
|---|---|
| Login and app start with session | `registerForUser()` |
| Logout or end of shift | `unregisterOnLogout()` only on logout, not on shift end |
| `type == ORDER_ASSIGNED` | Show the notification, refresh `GET /orders`, open the delivery screen |
| Notification tap with `orderId` | Open the delivery screen for that order |
| While on the way | Send position with `PATCH /orders/:orderId/location` `{latitude, longitude}` |
| Shift control | `POST /rider/shifts` `{"action":"start" \| "break" \| "resume" \| "end"}` |

The rider gets a push **only on assignment**. Later order status pushes go to the customer. The rider app must refresh `GET /orders` after each action and when it comes to the foreground. Do not wait for a push for every step.

The rider account must be the account that the admin or dispatcher picks in the admin site (`POST /orders/:id/assign`). Push goes to the devices of that user id. A shared "rider" login for many phones will send the same delivery to every phone on that login. Use one account per rider.

---

## 10. Test plan

Do these steps with the backend owner. Keep the server console open.

1. **Server keys present.** The server console shows no `server FCM keys are not set` warning.
2. **Login in the app.** Confirm you get a session, then check that the app called `POST /notifications/devices`.
3. **Token saved.** The server log shows:
   `[push] device registered { userId: '…', role: 'RIDER', platform: 'ANDROID', … }`
   Also check the row exists: `DeviceToken` with your `userId` and token.
4. **Rider assignment.** In the admin site, assign an order to your rider account.
   Expected server log: `devices=1` and `sent: ok=1 fail=0`.
   Expected phone: "New delivery assigned" notification, even with the app in the background and the screen locked.
5. **Tap the notification.** The rider delivery screen opens for that `orderId`.
6. **Customer status.** Move the order to `PICKED_UP` from the admin site or rider app.
   Expected: the customer phone shows "Order picked up".
7. **Two devices.** Log the same rider in on a second phone. Assign another order. Both phones get one notification.
8. **Logout.** Log out on one phone, assign an order, and confirm that phone no longer gets a push.
9. **Closed app.** Force close the app, assign an order, then tap the notification. The app opens on the order screen.
10. **Android 13+.** With notifications denied, no notification shows. Allow them and repeat step 4.

Manual API test for the token endpoint (replace the values):

```bash
TOKEN="<accessToken from login>"
FCM="<fcm token from the app>"

curl -i -X POST https://api.barwaqt.com/api/v1/notifications/devices \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"token\":\"$FCM\",\"platform\":\"ANDROID\"}"
```

Expected `201` with `data.token`.

To remove it:

```bash
curl -i -X DELETE https://api.barwaqt.com/api/v1/notifications/devices \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"token\":\"$FCM\"}"
```

---

## 11. Common problems

| Symptom | Cause | Fix |
|---|---|---|
| `sent: ok=1` but no notification on the phone | No background handler, or no local notification code | Add `FirebaseMessaging.onBackgroundMessage` and `@pragma('vm:entry-point')`; show a local notification |
| `skipped: no device token for this user` | The app never registered, or registered another account | Register after login; check the `DeviceToken` row's `userId` |
| `skipped: no recipient user id` | Order has no rider yet, or no customer id | Assign a rider first |
| `skipped: server FCM keys are not set` | Backend `.env` is missing a key | Backend owner sets `FIREBASE_*` |
| `FAILED … messaging/registration-token-not-registered` | Old token from a reinstall | App registers a fresh token on next start; backend deletes the dead row |
| `401` on the device endpoint | Access token missing or older than 15 minutes | Refresh with `/auth/refresh`, then retry |
| `422` on the device endpoint | Extra fields, or a token shorter than 20 characters | Send exactly `token` and `platform` |
| iOS: no push at all | APNs key not uploaded, or Push capability missing | Upload the `.p8` key, enable Push Notifications |
| Android 13+: nothing shows | `POST_NOTIFICATIONS` denied | Ask from a button tap, then repeat the test |
| Notification arrives late | Doze or battery saver | Use a high-priority channel; keep the app out of battery optimisation for testing |
| Same notification appears on two phones with one rider | Two phones on one rider account | This is expected: one account, all its devices |

---

## 12. Rules to follow

- Do not send push from the app. The server sends it.
- Do not put `FIREBASE_PRIVATE_KEY` or the service-account JSON in the app.
- Do not hard-code an FCM token. Read it from `FirebaseMessaging.instance`.
- Do not skip the logout delete. One phone, one user.
- Use the same Firebase project as the server: `FIREBASE_PROJECT_ID`.
- Keep `platform` correct: `ANDROID` or `IOS`.
- Handle any `type` you do not know by doing nothing.

---

## 13. Backend files to read when something is unclear

| File | What it does |
|---|---|
| `server/src/services/push.service.js` | Sends the FCM message, logs, duplicate window, dead-token cleanup |
| `server/src/services/notification.service.js` | Saves, removes and lists devices; inbox; badges; web config |
| `server/src/routes/notification.routes.js` | Endpoint paths and body validation |
| `server/src/services/order.service.js` | Where push is triggered (`assign`, `transition`) |
| `server/prisma/schema.prisma` | `DeviceToken` and `Notification` models |
| `server/complete_api.md` | Full API reference; see "Mobile app integration" |
