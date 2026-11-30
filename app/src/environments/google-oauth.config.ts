// Public Google OAuth 2.0 Client ID (safe for client bundles; never put Client Secret here).
export const GOOGLE_OAUTH_CLIENT_ID = '297470118158-v4isa23b551qrrjqdfj3srrkmphdj550.apps.googleusercontent.com';

// After deploying PillPal.Api to Railway (e.g. 'https://pillpal-api-production.up.railway.app'),
// set this URL so Web, Android APK, and iOS IPA connect to your shared centralized PostgreSQL backend.
// Leave empty ('') to use localhost:4200 dev proxy locally or Standalone Offline Phone Mode on mobile.
export const DEFAULT_API_BASE_URL = 'https://api-production-233d4d61.up.railway.app';
