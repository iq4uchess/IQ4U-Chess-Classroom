# Playwright Authentication Setup

This project uses Firebase Authentication for the Admin page (`/#/admin`).

## Setup

1. Copy `.env.example` to `.env`:
   ```bash
   cp .env.example .env
   ```

2. Fill in your Firebase Authentication credentials in `.env`:
   ```
   PLAYWRIGHT_ADMIN_EMAIL=your-email@example.com
   PLAYWRIGHT_ADMIN_PASSWORD=your-password
   ```

3. Regenerate the stored authentication:
   ```bash
   npx playwright test tests/auth.setup.js --project setup
   ```

4. Run the full test suite:
   ```bash
   npx playwright test
   ```

## How It Works

- `tests/auth.setup.js` logs in via the existing dashboard login form and saves the browser context to `playwright/.auth/user.json`.
- `playwright.config.js` defines a `setup` project that runs first.
- All other test projects depend on `setup` and load the saved `storageState`.
- No credentials are hardcoded in test files.

## Troubleshooting

- If the auth state expires, re-run: `npx playwright test tests/auth.setup.js --project setup`
- If the Admin page returns null, ensure the user has the required Firebase role/permissions.
