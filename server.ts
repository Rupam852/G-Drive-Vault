import express from 'express';
import crypto from 'crypto';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import { fileURLToPath } from 'url';
import { google } from 'googleapis';
import session from 'express-session';
import cors from 'cors';
import dotenv from 'dotenv';
import multer from 'multer';
import stream from 'stream';
import archiver from 'archiver';
import os from 'os';
import fs from 'fs';
import zlib from 'zlib';
import { Pool } from 'pg';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = parseInt(process.env.PORT || '3000', 10);

// Trust proxy is required for secure cookies in Cloud Run/AI Studio
app.set('trust proxy', 1);

// Middleware
app.use(cors({
  origin: (origin, callback) => {
    // Allow any origin for now to solve the Capacitor/Android issues, 
    // but log it for debugging
    console.log(`[CORS Request] Origin: ${origin || 'no-origin (direct/mobile)'}`);
    callback(null, true);
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'x-goog-tokens', 'Range']
}));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Lightweight built-in gzip compression for JSON API responses (>1 KB)
app.use('/api', (req, res, next) => {
  const acceptEncoding = String(req.headers['accept-encoding'] || '');
  if (!acceptEncoding.includes('gzip')) return next();

  const originalJson = res.json.bind(res);
  res.json = (body: any) => {
    const jsonStr = JSON.stringify(body);
    if (jsonStr.length < 1024) {
      return originalJson(body);
    }
    zlib.gzip(Buffer.from(jsonStr, 'utf8'), (err, compressed) => {
      if (err || res.headersSent) {
        return originalJson(body);
      }
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Vary', 'Accept-Encoding');
      res.send(compressed);
    });
    return res;
  };
  next();
});
app.use((req, res, next) => {
  console.log(`[HTTP ${req.method}] ${req.url} - x-goog-tokens:`, req.headers['x-goog-tokens'] ? 'present' : 'missing');
  next();
});
const isProduction = process.env.NODE_ENV === 'production' || !!process.env.APP_URL;

app.use(session({
  secret: process.env.SESSION_SECRET || 'drive-vault-secret',
  resave: false,
  saveUninitialized: false,
  proxy: true,
  cookie: {
    secure: isProduction,
    sameSite: isProduction ? 'none' : 'lax',
    maxAge: 24 * 60 * 60 * 1000, // 24 hours
  },
}));

function isAllowedRedirectUri(uri?: string): uri is string {
  if (!uri || typeof uri !== 'string') return false;
  try {
    const parsed = new URL(uri);
    const isHttps = parsed.protocol === 'https:';
    const isLocalhost = parsed.protocol === 'http:' && (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
    const isCallbackPath = parsed.pathname === '/auth/callback' || parsed.pathname === '/auth/callback/';
    return (isHttps || isLocalhost) && isCallbackPath;
  } catch {
    return false;
  }
}

// Helper to get OAuth client
function getOAuth2Client(req: express.Request, res?: express.Response, customRedirectUri?: string) {
  // Use APP_URL if available (injected by AI Studio), otherwise fallback to dynamic detection
  // The OAuth skill recommends using APP_URL as it's more reliable behind proxies
  let baseUrl = process.env.APP_URL;
  
  if (!baseUrl) {
    const protocol = req.protocol === 'http' && req.get('x-forwarded-proto') === 'https' ? 'https' : req.protocol;
    const host = req.get('host');
    baseUrl = `${protocol}://${host}`;
  }

  // Ensure no trailing slash on baseUrl for consistency
  baseUrl = baseUrl.replace(/\/$/, '');
  const redirectUri = isAllowedRedirectUri(customRedirectUri)
    ? customRedirectUri
    : `${baseUrl}/auth/callback`;
  
  console.log('Constructed Redirect URI:', redirectUri);
  
  const client = new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
    redirectUri
  );

  if (res) {
    client.on('tokens', (newTokens) => {
      console.log('[OAuth2] Tokens event fired! Refreshed access token successfully.');
      const headerTokens = req.headers['x-goog-tokens'] || req.query.tokens;
      let requestTokens: any = {};
      if (headerTokens) {
        try {
          requestTokens = JSON.parse(headerTokens as string);
        } catch (e) {}
      }
      const mergedTokens = { ...requestTokens, ...newTokens };
      res.setHeader('x-refreshed-tokens', JSON.stringify(mergedTokens));
      
      const email = (req as any).session?.user?.email;
      if (email) {
        upsertTokens(email, mergedTokens.refresh_token || null, mergedTokens.access_token, mergedTokens.expiry_date)
          .catch(e => console.error('[DB] Failed to update refreshed tokens:', e));
      }
    });
  }

  return client;
}

// Help to get or create folder path
const folderCreationLocks = new Map<string, Promise<string>>();

// Stateless Download Tickets (signed payloads) for serverless compatibility
const TICKET_SECRET = process.env.SESSION_SECRET || 'drive-vault-preview-secret';

// ════════════════════════════════════════════════════════════════════════════
// PostgreSQL Token Store
// One row per Google account (keyed by email). Automatically:
//   • Upserts refresh_token on first login/consent
//   • Merges stored refresh_token on re-login (no re-consent needed ever)
//   • Updates access_token + expiry whenever Google auto-refreshes it
// ════════════════════════════════════════════════════════════════════════════

const pgPool = process.env.DATABASE_URL
  ? new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: { rejectUnauthorized: false },
    })
  : null;

if (pgPool) {
  pgPool.on('error', (err) => {
    console.error('[DB] Unexpected error on idle client:', err);
  });
}

const memRefreshTokenStore = new Map<string, string>(); // fallback if no DB

async function initDb() {
  if (!pgPool) {
    console.warn('[DB] DATABASE_URL not set — using in-memory fallback (tokens lost on restart)');
    return;
  }
  try {
    await pgPool.query(`
      CREATE TABLE IF NOT EXISTS user_tokens (
        email           TEXT PRIMARY KEY,
        refresh_token   TEXT NOT NULL,
        access_token    TEXT,
        token_expiry    BIGINT,
        updated_at      TIMESTAMPTZ DEFAULT NOW()
      )
    `);
    console.log('[DB] user_tokens table ready');
  } catch (e) {
    console.error('[DB] Failed to init table:', e);
  }
}

async function upsertTokens(
  email: string,
  refreshToken: string | null,
  accessToken?: string | null,
  tokenExpiry?: number | null
) {
  if (pgPool) {
    if (refreshToken) {
      await pgPool.query(
        `INSERT INTO user_tokens (email, refresh_token, access_token, token_expiry, updated_at)
         VALUES ($1, $2, $3, $4, NOW())
         ON CONFLICT (email) DO UPDATE
           SET refresh_token = EXCLUDED.refresh_token,
               access_token  = COALESCE(EXCLUDED.access_token, user_tokens.access_token),
               token_expiry  = COALESCE(EXCLUDED.token_expiry, user_tokens.token_expiry),
               updated_at    = NOW()`,
        [email, refreshToken, accessToken ?? null, tokenExpiry ?? null]
      );
    } else {
      await pgPool.query(
        `UPDATE user_tokens
            SET access_token = COALESCE($2, access_token),
                token_expiry = COALESCE($3, token_expiry),
                updated_at   = NOW()
          WHERE email = $1`,
        [email, accessToken ?? null, tokenExpiry ?? null]
      );
    }
  } else {
    if (refreshToken) memRefreshTokenStore.set(email, refreshToken);
  }
}

async function getStoredRefreshToken(email: string): Promise<string | null> {
  if (pgPool) {
    const r = await pgPool.query('SELECT refresh_token FROM user_tokens WHERE email=$1', [email]);
    return r.rows[0]?.refresh_token ?? null;
  }
  return memRefreshTokenStore.get(email) ?? null;
}

initDb().catch(console.error);

function signTicket(payload: any) {
  const data = Buffer.from(JSON.stringify({
    ...payload,
    exp: Date.now() + 10 * 60000 // 10 minutes expiry
  })).toString('base64');
  const signature = crypto.createHmac('sha256', TICKET_SECRET).update(data).digest('hex');
  return `${data}.${signature}`;
}

function verifyTicket(ticket: string) {
  try {
    const [data, signature] = ticket.split('.');
    const expectedSignature = crypto.createHmac('sha256', TICKET_SECRET).update(data).digest('hex');
    if (signature !== expectedSignature) return null;
    
    const payload = JSON.parse(Buffer.from(data, 'base64').toString());
    if (Date.now() > payload.exp) return null;
    return payload.tokens;
  } catch (e) {
    return null;
  }
}

async function getOrCreateFolderPath(drive: any, pathParts: string[], parentId: string) {
  let currentParentId = parentId || 'root';
  let pathSoFar = currentParentId;
  
  for (const part of pathParts) {
    pathSoFar += '/' + part;
    
    if (folderCreationLocks.has(pathSoFar)) {
      currentParentId = await folderCreationLocks.get(pathSoFar)!;
      continue;
    }

    const folderTask = (async () => {
      const res = await drive.files.list({
        q: `name = '${part.replace(/'/g, "\\'")}' and mimeType = 'application/vnd.google-apps.folder' and '${currentParentId}' in parents and trashed = false`,
        fields: 'files(id)',
      });
      
      if (res.data.files && res.data.files.length > 0) {
        return res.data.files[0].id;
      } else {
        const folder = await drive.files.create({
          requestBody: {
            name: part,
            mimeType: 'application/vnd.google-apps.folder',
            parents: [currentParentId],
          },
          fields: 'id',
        });
        return folder.data.id;
      }
    })();
    
    folderCreationLocks.set(pathSoFar, folderTask);
    
    try {
      currentParentId = await folderTask;
    } catch (e) {
      folderCreationLocks.delete(pathSoFar);
      throw e;
    }
  }
  return currentParentId;
}

// Health Check Route for Cron Jobs
app.get('/api/auth/health', (req, res) => {
  res.status(200).json({ status: 'OK', timestamp: new Date().toISOString() });
});

// Auth Routes
app.get('/api/auth/url', (req, res) => {
  const customRedirectUri = typeof req.query.redirectUri === 'string' ? req.query.redirectUri : undefined;
  const client = getOAuth2Client(req, undefined, customRedirectUri);
  const url = client.generateAuthUrl({
    access_type: 'offline',
    scope: [
      'https://www.googleapis.com/auth/userinfo.profile',
      'https://www.googleapis.com/auth/userinfo.email',
      'https://www.googleapis.com/auth/drive',
      'https://www.googleapis.com/auth/drive.file',
    ],
    // select_account: let user pick account without forcing consent every time.
    // Google automatically shows consent only on the very first login.
    prompt: 'select_account'
  });
  res.json({ url });
});

// Native OAuth handler for Mobile Apps (and frontend-hosted Web callback)
app.post('/api/auth/native', async (req, res) => {
  const { code, redirectUri } = req.body;
  if (!code) return res.status(400).send('Missing code');

  try {
    const customRedirectUri = typeof redirectUri === 'string' ? redirectUri : undefined;
    const client = getOAuth2Client(req, undefined, customRedirectUri);
    const { tokens } = await client.getToken(code);

    // ── PostgreSQL Token Persistence ──────────────────────────────────────
    // Google only sends refresh_token on the very first consent.
    // On re-login (after signout / app reinstall), only access_token comes.
    // We store refresh_token in Postgres so it survives server restarts.
    if (tokens.refresh_token) {
      // Get email first to upsert properly
      client.setCredentials(tokens);
      const oauth2 = google.oauth2({ version: 'v2', auth: client });
      const userinfo = await oauth2.userinfo.get();
      const email = userinfo.data.email!;

      await upsertTokens(email, tokens.refresh_token, tokens.access_token, tokens.expiry_date as number);
      console.log('[Auth] Upserted full tokens in DB for', email);

      const authData = {
        user: {
          id: userinfo.data.id,
          email,
          name: userinfo.data.name,
          picture: userinfo.data.picture,
        },
        tokens,
      };
      (req as any).session.user = authData.user;
      (req as any).session.tokens = authData.tokens;
      return res.json(authData);
    }

    // No refresh_token — re-login after signout / reinstall
    // We MUST get the email before we can look up the stored refresh_token.
    client.setCredentials(tokens);
    const oauth2 = google.oauth2({ version: 'v2', auth: client });
    const userinfo = await oauth2.userinfo.get();
    const email = userinfo.data.email!;

    const storedRefresh = await getStoredRefreshToken(email);
    if (storedRefresh) {
      tokens.refresh_token = storedRefresh;
      client.setCredentials(tokens);
      await upsertTokens(email, null, tokens.access_token, tokens.expiry_date as number);
      console.log('[Auth] Re-login: merged DB refresh_token for', email);

      const authData = {
        user: {
          id: userinfo.data.id,
          email,
          name: userinfo.data.name,
          picture: userinfo.data.picture,
        },
        tokens,
      };
      (req as any).session.user = authData.user;
      (req as any).session.tokens = authData.tokens;
      return res.json(authData);
    }

    // No stored token anywhere — we must revoke the current access token to force Google's OAuth to show the consent prompt next time.
    console.log('[Auth] No refresh token in payload or DB. Revoking current access token to force consent on next login.');
    try {
      if (tokens.access_token) {
        await client.revokeToken(tokens.access_token);
      }
    } catch (revokeErr) {
      console.error('[Auth] Failed to revoke token:', revokeErr);
    }

    return res.status(400).json({
      error: 'missing_refresh_token',
      message: 'Please click "Sign in with Google" once more to grant Drive access. This is a one-time setup.',
    });
    // ─────────────────────────────────────────────────────────────────────
  } catch (err) {
    console.error('Native Auth Error:', err);
    res.status(500).send('Authentication failed');
  }
});

app.get(['/auth/callback', '/auth/callback/'], async (req, res) => {
  const { code } = req.query;
  const client = getOAuth2Client(req);
  try {
    const { tokens } = await client.getToken(code as string);
    console.log('[Server] Received tokens from Google');

    // Get user email to persist or merge refresh token
    client.setCredentials(tokens);
    const oauth2 = google.oauth2({ version: 'v2', auth: client });
    const userinfo = await oauth2.userinfo.get();
    const email = userinfo.data.email;

    if (email) {
      if (tokens.refresh_token) {
        // First-time consent login: save refresh token in DB
        await upsertTokens(email, tokens.refresh_token, tokens.access_token, tokens.expiry_date as number);
        console.log('[Auth/Web] Saved first-time refresh token in DB for', email);
      } else {
        // Subsequent login: look up and merge stored refresh token from DB
        const storedRefresh = await getStoredRefreshToken(email);
        if (storedRefresh) {
          tokens.refresh_token = storedRefresh;
          client.setCredentials(tokens); // Re-apply merged tokens
          await upsertTokens(email, null, tokens.access_token, tokens.expiry_date as number);
          console.log('[Auth/Web] Re-login: merged DB refresh_token for', email);
        } else {
          console.warn('[Auth/Web] No refresh token found in DB for re-login');
        }
      }
    }

    // Still save to session as fallback
    (req as any).session.tokens = tokens;

    req.session.save((err) => {
      if (err) console.error('[Server] Session save error:', err);
      console.log('[Server] Sending tokens back to app via postMessage');
      res.send(`
        <html>
          <head><title>Authentication Successful</title></head>
          <body>
            <script>
              if (window.opener) {
                window.opener.postMessage({
                  type: 'OAUTH_AUTH_SUCCESS',
                  tokens: ${JSON.stringify(tokens)}
                }, '*');
                console.log('Tokens sent to opener');
                setTimeout(() => window.close(), 1000);
              } else {
                window.location.href = '/';
              }
            </script>
            <div style="font-family: sans-serif; text-align: center; padding-top: 50px;">
              <h2>Authentication Successful!</h2>
              <p>You can close this window now.</p>
            </div>
          </body>
        </html>
      `);
    });
  } catch (error) {
    console.error('Error exchanging code for tokens:', error);
    res.status(500).send('Authentication failed');
  }
});

// Helper to get tokens from session or header
const getTokensFromRequest = (req: express.Request) => {
  const sessionTokens = (req as any).session?.tokens;
  if (sessionTokens) return sessionTokens;

  const headerTokens = req.headers['x-goog-tokens'];
  const queryTokens = req.query.tokens;
  const ticketId = req.query.ticket as string;
  if (ticketId) {
    const tokensFromTicket = verifyTicket(ticketId);
    if (tokensFromTicket) return tokensFromTicket;
  }

  const tokenStr = (headerTokens || queryTokens) as string;

  if (tokenStr) {
    try {
      return JSON.parse(tokenStr);
    } catch (e) {
      console.error('Error parsing tokens:', e);
    }
  }
  return null;
};

// Memory cache for read operations (User-scoped and transient)
const filesCache = new Map<string, { data: any, timestamp: number }>();
const CACHE_TTL_MS = 8000; // 8 seconds cache lifetime

// Clear user cache when mutation occurs
function invalidateUserCache(accessToken?: string) {
  if (!accessToken) return;
  const prefix = accessToken.substring(0, 20);
  for (const key of filesCache.keys()) {
    if (key.startsWith(prefix)) {
      filesCache.delete(key);
    }
  }
}

// Central Cache Invalidation Middleware for Mutating Actions
app.use('/api/drive', (req, res, next) => {
  const method = req.method;
  if (['POST', 'PUT', 'DELETE', 'PATCH'].includes(method)) {
    const tokens = getTokensFromRequest(req);
    if (tokens && tokens.access_token) {
      invalidateUserCache(tokens.access_token);
    }
  }
  next();
});

app.get('/api/auth/me', async (req, res) => {
  const tokens = getTokensFromRequest(req);
  console.log('Checking auth in /api/auth/me, has tokens:', !!tokens);
  
  if (!tokens) {
    return res.status(401).json({ error: 'Not authenticated' });
  }

  try {
    const client = getOAuth2Client(req, res);
    client.setCredentials(tokens);
    
    // Trigger automatic refresh using refresh_token if the access_token is expired
    await client.getAccessToken();

    const oauth2 = google.oauth2({ version: 'v2', auth: client });
    const userInfo = await oauth2.userinfo.get();
    res.json(userInfo.data);
  } catch (error) {
    console.error('Error fetching user info:', error);
    res.status(401).json({ error: 'Session expired' });
  }
});

app.post('/api/auth/logout', async (req, res) => {
  console.log('[Server] Logging out user, destroying session (retaining Google Drive permissions in DB)');
  req.session.destroy((err) => {
    if (err) {
      console.error('Error destroying session:', err);
      return res.status(500).json({ error: 'Failed to logout' });
    }
    res.clearCookie('connect.sid'); // Default cookie name for express-session
    res.json({ success: true });
  });
});

app.get('/api/app/update-info', (req, res) => {
  // Set strict, aggressive cache-control headers to bypass local caching on all older client versions
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.setHeader('Surrogate-Control', 'no-store');

  try {
    const filePath = path.join(__dirname, 'app-update.json');
    if (fs.existsSync(filePath)) {
      const data = fs.readFileSync(filePath, 'utf8');
      return res.json(JSON.parse(data));
    }
  } catch (err) {
    console.error('Error reading app-update.json:', err);
  }
  res.json({
    latestVersion: '1.0.0',
    apkUrl: 'https://drive.google.com/file/d/1CAlz6VuVyVoDZfsiaHaF7HIRhoCurgaa/view?usp=sharing',
    releaseNotes: 'Initial stable release.'
  });
});

// Multer config for disk storage (prevents RAM crash on large files)
// 10GB limit - Render disk space supports this
const upload = multer({ 
  storage: multer.diskStorage({
    destination: os.tmpdir(),
    filename: (req, file, cb) => {
      // Use a clean filename to avoid parsing issues
      cb(null, `${Date.now()}-${file.originalname.replace(/[^a-zA-Z0-9.-]/g, '_')}`);
    }
  }),
  limits: { fileSize: 10 * 1024 * 1024 * 1024 } // 10GB
});

app.post('/api/drive/upload-init', async (req, res) => {
  const tokens = getTokensFromRequest(req);
  if (!tokens) return res.status(401).json({ error: 'Not authenticated' });

  try {
    const client = getOAuth2Client(req);
    client.setCredentials(tokens);
    const drive = google.drive({ version: 'v3', auth: client });
    
    const { parentId, relativePath, filename } = req.body;
    
    let targetParentId = parentId || 'root';
    if (relativePath) {
      const parts = relativePath.split('/').filter((p: string) => p && p !== filename);
      if (parts.length > 0) {
        targetParentId = await getOrCreateFolderPath(drive, parts, targetParentId);
      }
    }

    // getAccessToken will automatically use the refresh token if the current access token is expired
    const accessTokenResponse = await client.getAccessToken();

    res.json({
      targetFolderId: targetParentId,
      accessToken: accessTokenResponse.token
    });
  } catch (error) {
    console.error('Error in upload-init:', error);
    res.status(500).json({ error: 'Failed to initialize upload' });
  }
});

app.post('/api/drive/upload', upload.single('file'), async (req, res) => {
  const tokens = getTokensFromRequest(req);
  if (!tokens) return res.status(401).json({ error: 'Not authenticated' });
  if (!req.file) return res.status(400).json({ error: 'No file uploaded' });

  try {
    const client = getOAuth2Client(req);
    client.setCredentials(tokens);
    const drive = google.drive({ version: 'v3', auth: client });
    
    const { parentId, relativePath } = req.body;
    
    let targetParentId = parentId || 'root';
    if (relativePath) {
      const parts = relativePath.split('/').filter(p => p && p !== req.file?.originalname);
      if (parts.length > 0) {
        targetParentId = await getOrCreateFolderPath(drive, parts, targetParentId);
      }
    }

    const response = await drive.files.create({
      requestBody: {
        name: req.file.originalname,
        parents: [targetParentId],
      },
      media: {
        mimeType: req.file.mimetype,
        body: fs.createReadStream(req.file.path),
      },
      fields: 'id, name, mimeType, size, createdTime, modifiedTime, thumbnailLink, webViewLink, parents, starred, shared',
    });

    // Clean up temporary file from disk
    fs.unlink(req.file.path, (err) => {
      if (err) console.error('Failed to delete temp file:', err);
    });

    res.json(response.data);
  } catch (error) {
    // Clean up temporary file from disk on error
    if (req.file && req.file.path) {
      fs.unlink(req.file.path, () => {});
    }
    console.error('Error uploading file:', error);
    res.status(500).json({ error: 'Failed to upload file' });
  }
});

// Drive API Routes
app.get('/api/drive/files', async (req, res) => {
  const tokens = getTokensFromRequest(req);
  if (!tokens) {
    return res.status(401).json({ error: 'Not authenticated' });
  }

  const folderId = req.query.folderId as string;
  const filter = req.query.filter as string;
  const cacheKey = `${tokens.access_token.substring(0, 20)}_${folderId || 'root'}_${filter || 'all'}`;

  // Serve from memory cache if fresh
  const cached = filesCache.get(cacheKey);
  if (cached && (Date.now() - cached.timestamp < CACHE_TTL_MS)) {
    return res.json(cached.data);
  }

  try {
    const client = getOAuth2Client(req, res);
    client.setCredentials(tokens);
    const drive = google.drive({ version: 'v3', auth: client });
    
    let q = "trashed = false";
    if (filter === 'starred') {
      q += " and starred = true";
    } else if (filter === 'shared') {
      q += " and sharedWithMe = true";
    } else if (filter === 'recent') {
      q = "trashed = false and mimeType != 'application/vnd.google-apps.folder'";
    } else if (filter === 'image') {
      q += " and mimeType contains 'image/' and mimeType != 'application/vnd.google-apps.folder'";
    } else if (filter === 'video') {
      q += " and mimeType contains 'video/' and mimeType != 'application/vnd.google-apps.folder'";
    } else if (filter === 'audio') {
      q += " and (mimeType contains 'audio/' or name contains '.opus' or name contains '.mp3' or name contains '.wav' or name contains '.m4a' or name contains '.aac' or name contains '.flac' or name contains '.ogg') and mimeType != 'application/vnd.google-apps.folder'";
    } else if (filter === 'document') {
      q += " and (mimeType contains 'pdf' or mimeType contains 'document' or mimeType contains 'spreadsheet' or mimeType contains 'presentation' or mimeType contains 'text/') and mimeType != 'application/vnd.google-apps.folder'";
    } else if (filter === 'apk') {
      q += " and (mimeType = 'application/vnd.android.package-archive' or name contains '.apk') and mimeType != 'application/vnd.google-apps.folder'";
    } else if (filter === 'archive') {
      q += " and (mimeType contains 'zip' or mimeType contains 'rar' or mimeType contains 'tar' or mimeType contains '7z') and mimeType != 'application/vnd.google-apps.folder'";
    } else if (filter === 'folder') {
      q += " and mimeType = 'application/vnd.google-apps.folder'";
    } else if (filter === 'other') {
      q += " and not mimeType contains 'image/' and not mimeType contains 'video/' and not mimeType contains 'audio/' and not (mimeType contains 'pdf' or mimeType contains 'document' or mimeType contains 'spreadsheet' or mimeType contains 'presentation' or mimeType contains 'text/') and not (mimeType = 'application/vnd.google-apps.folder') and not (mimeType contains 'zip' or mimeType contains 'rar' or mimeType contains 'tar' or mimeType contains '7z') and mimeType != 'application/vnd.google-apps.folder'";
    } else if (folderId) {
      q += ` and '${folderId}' in parents`;
    } else {
      q += " and 'root' in parents";
    }

    const isRootQuery = (!folderId || folderId === 'root') && !filter;
    const isRecent = filter === 'recent';

    let allFiles: any[] = [];
    let pageToken: string | undefined = undefined;
    let pagesFetched = 0;
    const MAX_PAGES = isRecent ? 1 : 10; // 1 page (50 files) for recent files to respond in <300ms
    const fetchPageSize = isRecent ? 50 : 1000;

    do {
      const response = await drive.files.list({
        pageSize: fetchPageSize,
        fields: 'nextPageToken, files(id, name, mimeType, size, createdTime, modifiedTime, thumbnailLink, webViewLink, parents, starred, shared, properties)',
        q: q,
        orderBy: filter === 'recent' ? 'modifiedTime desc' : undefined,
        pageToken: pageToken
      });
      
      if (response.data.files) {
        allFiles = allFiles.concat(response.data.files);
      }
      pageToken = response.data.nextPageToken || undefined;
      pagesFetched++;
    } while (pageToken && pagesFetched < MAX_PAGES);
    
    // If root query returns 0 files (e.g. user files are backed up without 'root' parent or in unorganized storage),
    // fallback to searching all non-trashed files so user's files are never hidden!
    if (isRootQuery && allFiles.length === 0) {
      console.log('[Drive] Root query returned 0 files, fetching all non-trashed files across drive as fallback');
      pageToken = undefined;
      pagesFetched = 0;
      do {
        const fallbackRes = await drive.files.list({
          pageSize: 1000,
          fields: 'nextPageToken, files(id, name, mimeType, size, createdTime, modifiedTime, thumbnailLink, webViewLink, parents, starred, shared, properties)',
          q: 'trashed = false',
          orderBy: 'modifiedTime desc',
          pageToken: pageToken
        });
        if (fallbackRes.data.files) {
          allFiles = allFiles.concat(fallbackRes.data.files);
        }
        pageToken = fallbackRes.data.nextPageToken || undefined;
        pagesFetched++;
      } while (pageToken && pagesFetched < MAX_PAGES);
    }

    // Filter out hidden files in memory (Google Drive API does not support negative 'not properties has' queries)
    const visibleFiles = allFiles.filter(f => !f.properties || f.properties.isHidden !== 'true');

    // Save to memory cache
    filesCache.set(cacheKey, { data: visibleFiles, timestamp: Date.now() });

    res.json(visibleFiles);
  } catch (error) {
    console.error('Error fetching drive files:', error);
    res.status(500).json({ error: 'Failed to fetch files' });
  }
});

app.get('/api/drive/breakdown', async (req, res) => {
  const tokens = getTokensFromRequest(req);
  if (!tokens) return res.status(401).json({ error: 'Not authenticated' });

  const cacheKey = `breakdown_${tokens.access_token.substring(0, 20)}`;
  const cached = filesCache.get(cacheKey);
  if (cached && (Date.now() - cached.timestamp < 300000)) { // 5 minutes cache
    return res.json(cached.data);
  }

  try {
    const client = getOAuth2Client(req);
    client.setCredentials(tokens);
    const drive = google.drive({ version: 'v3', auth: client });
    
    const breakdown: any = {
      image: { size: 0, count: 0 },
      video: { size: 0, count: 0 },
      audio: { size: 0, count: 0 },
      document: { size: 0, count: 0 },
      apk: { size: 0, count: 0 },
      archive: { size: 0, count: 0 },
      folder: { size: 0, count: 0 },
      other: { size: 0, count: 0 }
    };

    let pageToken: string | undefined = undefined;
    
    do {
      const response: any = await drive.files.list({
        q: "trashed = false",
        pageSize: 1000,
        fields: 'nextPageToken, files(mimeType, size, name)',
        pageToken: pageToken
      });

      const files = response.data.files || [];
      files.forEach((f: any) => {
        if (f.mimeType === 'application/vnd.google-apps.folder') {
          breakdown.folder.count += 1;
          return;
        }
        
        let type = 'other';
        const mime = f.mimeType;
        const name = (f.name || '').toLowerCase();

        if (mime.includes('image')) type = 'image';
        else if (mime.includes('video')) type = 'video';
        else if (mime.includes('audio') || name.endsWith('.opus') || name.endsWith('.mp3') || name.endsWith('.wav') || name.endsWith('.m4a') || name.endsWith('.aac') || name.endsWith('.flac') || name.endsWith('.ogg')) type = 'audio';
        else if (mime.includes('pdf') || mime.includes('document') || mime.includes('spreadsheet') || mime.includes('presentation') || mime.includes('text/')) type = 'document';
        else if (mime === 'application/vnd.android.package-archive' || name.endsWith('.apk')) type = 'apk';
        else if (mime.includes('zip') || mime.includes('rar') || mime.includes('tar') || mime.includes('7z')) type = 'archive';

        const size = parseInt(f.size || '0');
        breakdown[type].size += size;
        breakdown[type].count += 1;
      });

      pageToken = response.data.nextPageToken;
    } while (pageToken);

    filesCache.set(cacheKey, { data: breakdown, timestamp: Date.now() });
    res.json(breakdown);
  } catch (error) {
    console.error('Error calculating breakdown:', error);
    res.status(500).json({ error: 'Failed to calculate breakdown' });
  }
});

app.delete('/api/drive/files/:id', async (req, res) => {
  const tokens = getTokensFromRequest(req);
  if (!tokens) return res.status(401).json({ error: 'Not authenticated' });
  try {
    const client = getOAuth2Client(req);
    client.setCredentials(tokens);
    const drive = google.drive({ version: 'v3', auth: client });
    // Move to trash instead of permanent delete
    await drive.files.update({ 
      fileId: req.params.id,
      requestBody: { trashed: true }
    });
    res.json({ success: true });
  } catch (error) {
    console.error('Error moving file to trash:', error);
    res.status(500).json({ error: 'Failed to move file to trash' });
  }
});

app.delete('/api/drive/files/:id/permanent', async (req, res) => {
  const tokens = getTokensFromRequest(req);
  if (!tokens) return res.status(401).json({ error: 'Not authenticated' });
  try {
    const client = getOAuth2Client(req);
    client.setCredentials(tokens);
    const drive = google.drive({ version: 'v3', auth: client });
    
    // Actually delete the file permanently from Google Drive
    await drive.files.delete({ 
      fileId: req.params.id 
    });
    res.json({ success: true });
  } catch (error) {
    console.error('Error permanently deleting file:', error);
    res.status(500).json({ error: 'Failed to permanently delete file' });
  }
});

app.get('/api/drive/trash', async (req, res) => {
  const tokens = getTokensFromRequest(req);
  if (!tokens) return res.status(401).json({ error: 'Not authenticated' });
  try {
    const client = getOAuth2Client(req);
    client.setCredentials(tokens);
    const drive = google.drive({ version: 'v3', auth: client });
    let allFiles: any[] = [];
    let pageToken: string | undefined = undefined;

    do {
      const response = await drive.files.list({
        pageSize: 100,
        q: "trashed = true",
        fields: 'nextPageToken, files(id, name, mimeType, size, createdTime, thumbnailLink, webViewLink)',
        pageToken: pageToken
      });
      
      if (response.data.files) {
        allFiles = allFiles.concat(response.data.files);
      }
      pageToken = response.data.nextPageToken || undefined;
    } while (pageToken);

    res.json(allFiles);
  } catch (error) {
    console.error('Error fetching trash:', error);
    res.status(500).json({ error: 'Failed to fetch trash' });
  }
});

app.post('/api/drive/files/:id/restore', async (req, res) => {
  const tokens = getTokensFromRequest(req);
  if (!tokens) return res.status(401).json({ error: 'Not authenticated' });
  try {
    const client = getOAuth2Client(req);
    client.setCredentials(tokens);
    const drive = google.drive({ version: 'v3', auth: client });
    await drive.files.update({ 
      fileId: req.params.id,
      requestBody: { trashed: false }
    });
    res.json({ success: true });
  } catch (error) {
    console.error('Error restoring file:', error);
    res.status(500).json({ error: 'Failed to restore file' });
  }
});

app.post('/api/drive/files/:id/star', async (req, res) => {
  const tokens = getTokensFromRequest(req);
  if (!tokens) return res.status(401).json({ error: 'Not authenticated' });
  try {
    const client = getOAuth2Client(req);
    client.setCredentials(tokens);
    const drive = google.drive({ version: 'v3', auth: client });
    const { starred } = req.body;
    await drive.files.update({
      fileId: req.params.id,
      requestBody: { starred }
    });
    res.json({ success: true });
  } catch (error) {
    console.error('Error starring file:', error);
    res.status(500).json({ error: 'Failed to star file' });
  }
});

app.post('/api/drive/files/:id/move', async (req, res) => {
  const tokens = getTokensFromRequest(req);
  if (!tokens) return res.status(401).json({ error: 'Not authenticated' });
  try {
    const client = getOAuth2Client(req);
    client.setCredentials(tokens);
    const drive = google.drive({ version: 'v3', auth: client });
    const { newParentId } = req.body;
    
    const file = await drive.files.get({
      fileId: req.params.id,
      fields: 'parents'
    });
    const previousParents = file.data.parents?.join(',');
    
    const updateParams: any = {
      fileId: req.params.id,
      addParents: newParentId,
      fields: 'id, parents'
    };
    if (previousParents) updateParams.removeParents = previousParents;

    await drive.files.update(updateParams);
    res.json({ success: true });
  } catch (error) {
    console.error('Error moving file:', error);
    res.status(500).json({ error: 'Failed to move file' });
  }
});

app.delete('/api/drive/files/:id/permanent', async (req, res) => {
  const tokens = getTokensFromRequest(req);
  if (!tokens) return res.status(401).json({ error: 'Not authenticated' });
  try {
    const client = getOAuth2Client(req);
    client.setCredentials(tokens);
    const drive = google.drive({ version: 'v3', auth: client });
    await drive.files.delete({ fileId: req.params.id });
    res.json({ success: true });
  } catch (error) {
    console.error('Error permanently deleting file:', error);
    res.status(500).json({ error: 'Failed to permanently delete file' });
  }
});

app.get('/api/drive/files/:id/permissions', async (req, res) => {
  const tokens = getTokensFromRequest(req);
  if (!tokens) return res.status(401).json({ error: 'Not authenticated' });
  try {
    const client = getOAuth2Client(req);
    client.setCredentials(tokens);
    const drive = google.drive({ version: 'v3', auth: client });
    
    const response = await drive.permissions.list({
      fileId: req.params.id,
      fields: 'permissions(id, emailAddress, role, type, displayName, photoLink)'
    });
    
    res.json(response.data.permissions || []);
  } catch (error: any) {
    console.error('Error fetching permissions:', error);
    res.status(500).json({ error: 'Failed to fetch permissions' });
  }
});

app.post('/api/drive/files/:id/permissions', async (req, res) => {
  const tokens = getTokensFromRequest(req);
  if (!tokens) return res.status(401).json({ error: 'Not authenticated' });
  try {
    const { emailAddress, role } = req.body;
    const client = getOAuth2Client(req);
    client.setCredentials(tokens);
    const drive = google.drive({ version: 'v3', auth: client });
    
    const response = await drive.permissions.create({
      fileId: req.params.id,
      requestBody: {
        type: 'user',
        role: role || 'reader',
        emailAddress
      },
      fields: 'id, emailAddress, role, type, displayName, photoLink'
    });
    
    res.json(response.data);
  } catch (error: any) {
    console.error('Error adding permission:', error);
    res.status(500).json({ error: 'Failed to add permission' });
  }
});

app.put('/api/drive/files/:id/permissions/:permissionId', async (req, res) => {
  const tokens = getTokensFromRequest(req);
  if (!tokens) return res.status(401).json({ error: 'Not authenticated' });
  try {
    const { role } = req.body;
    const client = getOAuth2Client(req);
    client.setCredentials(tokens);
    const drive = google.drive({ version: 'v3', auth: client });
    
    const response = await drive.permissions.update({
      fileId: req.params.id,
      permissionId: req.params.permissionId,
      requestBody: {
        role
      },
      fields: 'id, emailAddress, role, type, displayName, photoLink'
    });
    
    res.json(response.data);
  } catch (error: any) {
    console.error('Error updating permission:', error);
    res.status(500).json({ error: 'Failed to update permission' });
  }
});

app.delete('/api/drive/files/:id/permissions/:permissionId', async (req, res) => {
  const tokens = getTokensFromRequest(req);
  if (!tokens) return res.status(401).json({ error: 'Not authenticated' });
  try {
    const client = getOAuth2Client(req);
    client.setCredentials(tokens);
    const drive = google.drive({ version: 'v3', auth: client });
    
    await drive.permissions.delete({
      fileId: req.params.id,
      permissionId: req.params.permissionId
    });
    
    res.json({ success: true });
  } catch (error: any) {
    console.error('Error removing permission:', error);
    res.status(500).json({ error: 'Failed to remove permission' });
  }
});

app.post('/api/drive/files/:id/permissions-anyone', async (req, res) => {
  const tokens = getTokensFromRequest(req);
  if (!tokens) return res.status(401).json({ error: 'Not authenticated' });
  try {
    const { role } = req.body; // 'reader', 'writer', or null/restricted
    const client = getOAuth2Client(req, res);
    client.setCredentials(tokens);
    const drive = google.drive({ version: 'v3', auth: client });
    
    // First, let's find if any 'anyone' permissions exist on the file
    let listPermissions: any[] = [];
    try {
      const listResponse = await drive.permissions.list({
        fileId: req.params.id,
        fields: 'permissions(id, type, role)',
        supportsAllDrives: true
      });
      listPermissions = listResponse.data.permissions || [];
    } catch (listErr: any) {
      console.warn('[Permissions] permissions.list warning:', listErr.message);
    }
    
    const anyonePermissions = listPermissions.filter(p => p.type === 'anyone');
    
    if (!role || role === 'null' || role === 'restricted') {
      // Restricted: delete all 'anyone' permissions
      if (anyonePermissions.length > 0) {
        for (const p of anyonePermissions) {
          if (p.id) {
            try {
              await drive.permissions.delete({
                fileId: req.params.id,
                permissionId: p.id,
                supportsAllDrives: true
              });
            } catch (delErr: any) {
              // 404 means already removed, ignore
              if (delErr.code !== 404 && delErr.status !== 404) {
                console.warn(`[Permissions] Delete failed for ID ${p.id}:`, delErr.message);
              }
            }
          }
        }
      } else {
        // Also try 'anyoneWithLink' directly
        try {
          await drive.permissions.delete({
            fileId: req.params.id,
            permissionId: 'anyoneWithLink',
            supportsAllDrives: true
          });
        } catch (_: any) {}
      }
      return res.json({ success: true, restricted: true });
    } else {
      // Anyone with the link: create or update
      const existingAnyone = anyonePermissions[0];
      if (existingAnyone?.id) {
        try {
          const updateRes = await drive.permissions.update({
            fileId: req.params.id,
            permissionId: existingAnyone.id,
            requestBody: { role },
            fields: 'id, role, type',
            supportsAllDrives: true
          });
          return res.json(updateRes.data);
        } catch (updateErr: any) {
          console.warn('[Permissions] Update failed, falling back to create:', updateErr.message);
        }
      }
      
      const createRes = await drive.permissions.create({
        fileId: req.params.id,
        requestBody: {
          type: 'anyone',
          role: role
        },
        fields: 'id, role, type',
        supportsAllDrives: true
      });
      return res.json(createRes.data);
    }
  } catch (error: any) {
    console.error('Error modifying anyone permission:', error?.response?.data || error.message);
    res.status(500).json({ error: error?.message || 'Failed to modify general access permission' });
  }
});


app.post('/api/drive/files/:id/share', async (req, res) => {
  const tokens = getTokensFromRequest(req);
  if (!tokens) return res.status(401).json({ error: 'Not authenticated' });
  try {
    const client = getOAuth2Client(req);
    client.setCredentials(tokens);
    const drive = google.drive({ version: 'v3', auth: client });
    
    // Make file readable by anyone with the link
    await drive.permissions.create({
      fileId: req.params.id,
      requestBody: {
        role: 'reader',
        type: 'anyone',
      },
    });

    const file = await drive.files.get({
      fileId: req.params.id,
      fields: 'webViewLink',
    });

    res.json({ webViewLink: file.data.webViewLink });
  } catch (error) {
    console.error('Error sharing file:', error);
    res.status(500).json({ error: 'Failed to share file' });
  }
});

app.post('/api/drive/folders', async (req, res) => {
  const tokens = getTokensFromRequest(req);
  if (!tokens) return res.status(401).json({ error: 'Not authenticated' });
  try {
    const { name, parentId } = req.body;
    const client = getOAuth2Client(req);
    client.setCredentials(tokens);
    const drive = google.drive({ version: 'v3', auth: client });
    
    const response = await drive.files.create({
      requestBody: {
        name,
        mimeType: 'application/vnd.google-apps.folder',
        parents: parentId ? [parentId] : ['root'],
      },
      fields: 'id, name, mimeType, parents, createdTime, modifiedTime',
    });
    
    res.json(response.data);
  } catch (error) {
    console.error('Error creating folder:', error);
    res.status(500).json({ error: 'Failed to create folder' });
  }
});

app.patch('/api/drive/files/:id', async (req, res) => {
  const tokens = getTokensFromRequest(req);
  if (!tokens) return res.status(401).json({ error: 'Not authenticated' });
  try {
    const { id } = req.params;
    const { name } = req.body;
    const client = getOAuth2Client(req);
    client.setCredentials(tokens);
    const drive = google.drive({ version: 'v3', auth: client });
    
    const response = await drive.files.update({
      fileId: id,
      requestBody: { name },
      fields: 'id, name, mimeType, size, createdTime, modifiedTime',
    });
    
    res.json(response.data);
  } catch (error) {
    console.error('Error renaming file:', error);
    res.status(500).json({ error: 'Failed to rename file' });
  }
});

app.get('/api/drive/about', async (req, res) => {
  const tokens = getTokensFromRequest(req);
  if (!tokens) {
    return res.status(401).json({ error: 'Not authenticated' });
  }

  try {
    const client = getOAuth2Client(req);
    client.setCredentials(tokens);
    const drive = google.drive({ version: 'v3', auth: client });
    const response = await drive.about.get({
      fields: 'storageQuota, user',
    });
    res.json(response.data);
  } catch (error) {
    console.error('Error fetching drive about info:', error);
    res.status(500).json({ error: 'Failed to fetch storage info' });
  }
});

// Hidden Files Routes
app.post('/api/drive/files/:id/hide', async (req, res) => {
  const tokens = getTokensFromRequest(req);
  if (!tokens) return res.status(401).json({ error: 'Not authenticated' });
  try {
    const client = getOAuth2Client(req);
    client.setCredentials(tokens);
    const drive = google.drive({ version: 'v3', auth: client });
    
    await drive.files.update({
      fileId: req.params.id,
      requestBody: {
        properties: {
          isHidden: 'true'
        }
      }
    });
    res.json({ success: true });
  } catch (error: any) {
    console.error('Error hiding file:', error);
    res.status(500).json({ error: 'Failed to hide file: ' + (error.message || String(error)) });
  }
});

app.get('/api/drive/files/:id/permissions', async (req, res) => {
  const tokens = getTokensFromRequest(req);
  if (!tokens) return res.status(401).json({ error: 'Not authenticated' });
  try {
    const client = getOAuth2Client(req);
    client.setCredentials(tokens);
    const drive = google.drive({ version: 'v3', auth: client });
    
    const response = await drive.permissions.list({
      fileId: req.params.id,
      fields: 'permissions(id, emailAddress, role, type, displayName, photoLink)'
    });
    
    res.json(response.data.permissions || []);
  } catch (error: any) {
    console.error('Error fetching permissions:', error);
    res.status(500).json({ error: 'Failed to fetch permissions' });
  }
});

app.post('/api/drive/files/:id/permissions', async (req, res) => {
  const tokens = getTokensFromRequest(req);
  if (!tokens) return res.status(401).json({ error: 'Not authenticated' });
  try {
    const { emailAddress, role } = req.body;
    const client = getOAuth2Client(req);
    client.setCredentials(tokens);
    const drive = google.drive({ version: 'v3', auth: client });
    
    const response = await drive.permissions.create({
      fileId: req.params.id,
      requestBody: {
        type: 'user',
        role: role || 'reader',
        emailAddress
      },
      fields: 'id, emailAddress, role, type, displayName, photoLink'
    });
    
    res.json(response.data);
  } catch (error: any) {
    console.error('Error adding permission:', error);
    res.status(500).json({ error: 'Failed to add permission' });
  }
});

app.delete('/api/drive/files/:id/permissions/:permissionId', async (req, res) => {
  const tokens = getTokensFromRequest(req);
  if (!tokens) return res.status(401).json({ error: 'Not authenticated' });
  try {
    const client = getOAuth2Client(req);
    client.setCredentials(tokens);
    const drive = google.drive({ version: 'v3', auth: client });
    
    await drive.permissions.delete({
      fileId: req.params.id,
      permissionId: req.params.permissionId
    });
    
    res.json({ success: true });
  } catch (error: any) {
    console.error('Error removing permission:', error);
    res.status(500).json({ error: 'Failed to remove permission' });
  }
});

app.post('/api/drive/files/:id/unhide', async (req, res) => {
  const tokens = getTokensFromRequest(req);
  if (!tokens) return res.status(401).json({ error: 'Not authenticated' });
  try {
    const client = getOAuth2Client(req);
    client.setCredentials(tokens);
    const drive = google.drive({ version: 'v3', auth: client });
    
    await drive.files.update({
      fileId: req.params.id,
      requestBody: {
        properties: {
          // Setting properties to null deletes them
          isHidden: null as any
        }
      }
    });
    res.json({ success: true });
  } catch (error: any) {
    console.error('Error unhiding file:', error);
    res.status(500).json({ error: 'Failed to unhide file: ' + (error.message || String(error)) });
  }
});

app.get('/api/drive/hidden', async (req, res) => {
  const tokens = getTokensFromRequest(req);
  if (!tokens) return res.status(401).json({ error: 'Not authenticated' });
  try {
    const client = getOAuth2Client(req);
    client.setCredentials(tokens);
    const drive = google.drive({ version: 'v3', auth: client });
    
    let allFiles: any[] = [];
    let pageToken: string | undefined = undefined;

    do {
      const response = await drive.files.list({
        pageSize: 100,
        fields: 'nextPageToken, files(id, name, mimeType, size, createdTime, thumbnailLink, webViewLink, parents, starred, shared, properties)',
        q: "properties has { key='isHidden' and value='true' } and trashed = false",
        pageToken: pageToken
      });
      
      if (response.data.files) {
        allFiles = allFiles.concat(response.data.files);
      }
      pageToken = response.data.nextPageToken || undefined;
    } while (pageToken);

    res.json(allFiles);
  } catch (error: any) {
    console.error('Error fetching hidden files:', error);
    res.status(500).json({ error: 'Failed to fetch hidden files: ' + (error.message || String(error)) });
  }
});

app.post('/api/drive/download/ticket', (req, res) => {
  const tokens = req.body.tokens || getTokensFromRequest(req);
  if (!tokens) return res.status(401).json({ error: 'Not authenticated' });
  
  const ticketId = signTicket({ tokens });
  res.json({ ticketId });
});

app.get('/api/drive/download/:id', async (req, res) => {
  const tokens = getTokensFromRequest(req);
  if (!tokens) return res.status(401).json({ error: 'Not authenticated' });

  try {
    const client = getOAuth2Client(req);
    client.setCredentials(tokens);
    const drive = google.drive({ version: 'v3', auth: client });
    const fileId = req.params.id;

    // 1. Get file metadata
    const file = await drive.files.get({
      fileId,
      fields: 'id, name, mimeType, size',
    });

    const isFolder = file.data.mimeType === 'application/vnd.google-apps.folder';
    const isGoogleDoc = file.data.mimeType.startsWith('application/vnd.google-apps.') && !isFolder;

    if (isFolder) {
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="${file.data.name}.zip"`);

      const archive = archiver('zip', { zlib: { level: 6 } });
      archive.on('error', (err) => {
        console.error('ZIP archive stream error:', err);
        if (!res.headersSent) res.status(500).end();
      });
      archive.pipe(res);

      async function addFolderToZip(folderId: string, currentPath: string) {
        const listRes = await drive.files.list({
          q: `'${folderId}' in parents and trashed = false`,
          pageSize: 1000,
          supportsAllDrives: true,
          includeItemsFromAllDrives: true,
          fields: 'files(id, name, mimeType)',
        });

        for (const item of listRes.data.files || []) {
          const itemPath = path.join(currentPath, item.name);
          if (item.mimeType === 'application/vnd.google-apps.folder') {
            await addFolderToZip(item.id, itemPath);
          } else if (item.mimeType.startsWith('application/vnd.google-apps.')) {
            try {
              const exportRes = await drive.files.export({
                fileId: item.id,
                mimeType: 'application/pdf',
              }, { responseType: 'stream' });
              archive.append(exportRes.data, { name: itemPath + '.pdf' });
            } catch (e) {
              console.error(`Error exporting ${item.name}:`, e);
            }
          } else {
            const mediaRes = await drive.files.get({
              fileId: item.id,
              alt: 'media',
            }, { responseType: 'stream' });
            archive.append(mediaRes.data, { name: itemPath });
          }
        }
      }

      await addFolderToZip(fileId, '');
      await archive.finalize();
    } else if (isGoogleDoc) {
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `inline; filename="${file.data.name}.pdf"`);
      
      const exportRes = await drive.files.export({
        fileId,
        mimeType: 'application/pdf',
      }, { responseType: 'stream' });
      
      exportRes.data.pipe(res);
    } else {
      const isInline = req.query.inline === 'true';
      const range = req.headers.range;
      
      const fileSize = file.data.size ? parseInt(file.data.size, 10) : 0;
      const mimeType = file.data.mimeType || 'application/octet-stream';
      
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Content-Type', mimeType);
      res.setHeader('Content-Disposition', `${isInline ? 'inline' : 'attachment'}; filename="${file.data.name}"`);
      
      const requestOptions: any = {
        fileId,
        alt: 'media'
      };
      
      const fetchOptions: any = { responseType: 'stream' };
      
      // Render.com has no response size limit — stream large files freely.
      // 50MB chunks keep memory stable on the free-tier 512MB instance.
      const MAX_CHUNK = 50 * 1024 * 1024; // 50MB chunks
      
      if (range) {
        const parts = range.replace(/bytes=/, "").split("-");
        const start = parseInt(parts[0], 10);
        let end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
        
        // Cap only if excessively large
        if (end - start + 1 > MAX_CHUNK) {
          end = start + MAX_CHUNK - 1;
        }
        
        if (fileSize > 0 && end >= fileSize) end = fileSize - 1;
        
        console.log(`[Preview] Serving Range: bytes=${start}-${end}/${fileSize || '*'}`);
        fetchOptions.headers = { range: `bytes=${start}-${end}` };
        
        res.status(206);
        res.setHeader('Content-Range', `bytes ${start}-${end}/${fileSize || '*'}`);
        res.setHeader('Content-Length', (end - start + 1).toString());
      } else {
        if (fileSize > 0) {
          res.setHeader('Content-Length', fileSize.toString());
        }
      }
      
      const mediaRes = await drive.files.get(requestOptions, fetchOptions);
      
      if (!res.headersSent) {
        if (mediaRes.status === 206) res.status(206);
        if (mediaRes.headers['content-range']) res.setHeader('Content-Range', mediaRes.headers['content-range']);
        if (mediaRes.headers['content-length']) res.setHeader('Content-Length', mediaRes.headers['content-length']);
      }
      
      mediaRes.data.pipe(res);
    }
  } catch (error) {
    console.error('Error downloading file:', error);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Failed to download file' });
    }
  }
});

// App Version & Update metadata endpoint
app.get('/api/app/version', (_req, res) => {
  res.json({
    status: 'success',
    version: '1.0.2',
    description: '• Fixed link access revocation (Restricted switch)\n• Real-time update notifications on phone\n• Granular notification settings control\n• Fast download & streaming improvements',
    file_name: 'drive-vault-release.apk',
    download_url: 'https://github.com/Rupam852/G-Drive-Vault/raw/main/drive-vault-release.apk',
    web_url: 'https://github.com/Rupam852/G-Drive-Vault'
  });
});

// Vite Middleware
async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (process.env.SERVE_FRONTEND === 'true' && fs.existsSync(path.join(process.cwd(), 'dist', 'index.html'))) {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    // Pure Backend API Mode: Render only serves APIs; Cloudflare Pages serves the Frontend
    app.get('/', (_req, res) => {
      res.json({
        status: 'online',
        service: 'DriveVault Backend API',
        uptime: Math.floor(process.uptime()),
        timestamp: new Date().toISOString()
      });
    });

    app.get('*', (req, res) => {
      res.status(404).json({
        error: 'Not Found',
        message: 'DriveVault Backend API. Please access the web application via Cloudflare Pages.'
      });
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
