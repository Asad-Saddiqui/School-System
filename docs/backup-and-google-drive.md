# Database backups and Google Drive

Open **Administration → Backup & Restore** as an administrator.

## Automatic and local backups

Each fresh application launch immediately creates a uniquely named snapshot of the complete database. This also runs when reopening after a forced close. Reloading a page or opening another window in the same running app does not create an extra startup snapshot.

The default destination is **Downloads/School System Backups**. Use **Choose folder** to change it, **Back up now** for another snapshot, or **Export database** to choose a filename and destination. **Open folder** opens the configured destination in File Explorer.

If the selected destination is unavailable, the app attempts a fallback copy in its own `userData/backups` folder and displays the destination error. The status panel shows the actual latest file path. Files are kept until you remove them; there is no automatic pruning.

The active database file is saved atomically, and only one application instance can own it. Normal application close flushes pending saves. A forced termination cannot run a final close handler; startup backs up the last saved database when the app is reopened.

## Connect a Google account in the app

The app uses a direct Google OAuth connection; Google Drive for desktop is not required. Google sign-in opens in your normal browser and returns to a temporary loopback listener on this computer. The app never asks for your Google password.

One-time setup requires a Google Cloud **Desktop app** OAuth client for the school deployment:

1. Open the [Google Cloud console](https://console.cloud.google.com/) and create or select the school's project.
2. Enable **Google Drive API** in **APIs & Services → Library**.
3. Configure the application's name and audience in **Google Auth Platform**. If its audience is external and its publishing status is Testing, add the Google account that will connect as a test user.
4. In **Google Auth Platform → Clients**, create an OAuth client with application type **Desktop app**, then download its JSON configuration file.
5. In **Administration → Backup & Restore**, click **Import Google setup file** and select that JSON file.
6. Click **Connect Google account**, choose the account in the browser, and allow the requested access.
7. Return to the app and click **Back up now**. Check for **Uploaded to Google Drive** and an upload timestamp.

See Google's [OAuth for desktop applications](https://developers.google.com/identity/protocols/oauth2/native-app) and [Drive authorization scopes](https://developers.google.com/workspace/drive/api/guides/api-specific-auth) for the account/project requirements. Google's testing mode can issue refresh tokens with a limited lifetime; for ongoing school use, configure the project's publishing/audience appropriately.

The app requests email/profile identification and `drive.file` access. It creates a **School System Backups** folder and uploads new private `.db` files there. It does not request access to every existing file in the account and does not make backups public. A connected account is necessary before any real cloud upload can occur.

Refresh tokens and client configuration are encrypted using Electron's operating-system secure storage and kept on this device, outside the database. They are not included in database exports and are never sent to the renderer. If secure storage is unavailable, cloud setup reports an error and local backups continue.

Every startup or manual backup attempts a cloud upload when connected. Network uploads do not block opening the interface. If Google is offline, permissions expire, or storage is full, the local copy remains available and the UI reports the cloud failure. Use **Back up now** after resolving it. The app does not claim a cloud upload succeeded until Google confirms it.

**Disconnect account** removes the saved tokens and attempts to revoke the Google grant. Importing a school database preserves the device's backup destinations and Google connection.

## Import a database

1. Choose **Import database** and select a School System `.db` file.
2. The app validates SQLite integrity, required tables/columns, linked records, and administrator availability before replacing any live data.
3. Review the record counts in the native confirmation dialog. Confirm **Replace Database** to continue.
4. The app saves a timestamped **before-import** safety copy, replaces the complete database, and applies compatible schema migrations.
5. Sign in using an account from the imported backup. All previous students, fees, payments, users and settings are replaced by the imported records.

If replacement or migrations fail, the app restores the previous database. Import cancellation or validation failure leaves current data untouched. An intentionally empty imported school stays empty; sample records are not recreated on restart.

## Backup contents

The `.db` includes students, guardians, enrollments, sessions, classes, fee structures, discounts, vouchers, payments, expenses, ledger entries, user accounts, institute settings and audit records. Uploaded challan receipt **image files** are stored separately in `userData/challan-receipts`; copy that folder as well when moving to another computer. The database contains their references, not the image bytes.

The **Remove test data** action is separate from importing and remains behind its own confirmation. It is not needed to restore a backup.
