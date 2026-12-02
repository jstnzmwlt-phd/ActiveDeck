import express from "express";
import path from "path";
import crypto from "crypto";
import { fileURLToPath } from "url";
import dotenv from "dotenv";
import helmet from "helmet";
import rateLimit from "express-rate-limit";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();

// Use Helmet to secure HTTP headers (e.g. disabling X-Powered-By) and disable frameguard to allow PowerPoint embedding
app.use(helmet({ contentSecurityPolicy: false, frameguard: false }));

app.use(express.json());

const fileLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100, // limit each IP to 100 requests per windowMs
  standardHeaders: true,
  legacyHeaders: false,
  message: "Too many requests from this IP, please try again after 15 minutes."
});

const pinResetLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 15, // limit each IP to 15 PIN reset requests/verifications per 15 minutes
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many PIN reset attempts. Please try again in 15 minutes." }
});

const getPinResetSecret = (): string | null => {
  const raw = process.env.PIN_RESET_SECRET || process.env.RESEND_API_KEY;
  if (!raw) return null;
  return crypto.createHash('sha256').update(`activedeck-pin-reset:${raw}`).digest('hex');
};

const computeResetHmac = (secret: string, payload: string): string => {
  return crypto.createHmac('sha256', secret).update(payload).digest('hex');
};

const safeEqualHex = (a: string, b: string): boolean => {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
};

const resolveAppOrigin = (req: express.Request): string => {
  if (process.env.APP_URL) {
    return process.env.APP_URL.replace(/\/+$/, '');
  }
  const forwardedProto = (req.headers['x-forwarded-proto'] as string | undefined)?.split(',')[0]?.trim();
  const forwardedHost = (req.headers['x-forwarded-host'] as string | undefined)?.split(',')[0]?.trim();
  const proto = forwardedProto || req.protocol || 'https';
  const host = forwardedHost || req.get('host');
  if (host) {
    return `${proto}://${host}`;
  }
  return 'https://active-deck.app';
};

const escapeHtml = (str: string): string =>
  str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

// Serve a self-unregistering service worker to force client browser updates
app.get(['/service-worker.js', '/service_worker.js'], (req, res) => {
  res.setHeader('Content-Type', 'application/javascript');
  res.send(`
    self.addEventListener('install', function(e) {
      self.skipWaiting();
    });
    self.addEventListener('activate', function(e) {
      self.registration.unregister()
        .then(function() {
          return self.clients.matchAll();
        })
        .then(function(clients) {
          clients.forEach(client => client.navigate(client.url));
        });
    });
  `);
});

app.get('/api/shorten', async (req, res) => {
  const { url } = req.query;
  if (!url) {
    return res.status(400).send('URL is required');
  }
  try {
    const response = await fetch(`https://tinyurl.com/api-create.php?url=${encodeURIComponent(url as string)}`);
    if (response.ok) {
      const text = await response.text();
      // Validate that the output strictly matches a secure TinyURL format and enforce plain text content type
      const match = text.match(/^https:\/\/tinyurl\.com\/[a-zA-Z0-9\-]+$/);
      if (match) {
        res.type('text/plain').send(match[0]);
      } else {
        res.status(400).send('Invalid response from URL shortener');
      }
    } else {
      res.status(response.status).send('Failed to shorten URL');
    }
  } catch (error) {
    console.error('Shorten error:', error);
    res.status(500).send('Internal server error');
  }
});

app.get('/api/proxy-image', fileLimiter, async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  const { url } = req.query;
  if (!url || typeof url !== 'string') {
    return res.status(400).send('URL is required');
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(url);
  } catch {
    return res.status(400).send('Invalid URL format');
  }

  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    return res.status(400).send('Only HTTP and HTTPS protocols are supported');
  }

  // Block SSRF to loopback, link-local, private, and cloud metadata addresses
  const hostname = parsedUrl.hostname.toLowerCase();
  const isBlocked = 
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '::1' ||
    hostname === '169.254.169.254' ||
    hostname === 'metadata.google.internal' ||
    hostname.startsWith('10.') ||
    hostname.startsWith('192.168.') ||
    /^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(hostname) ||
    hostname.endsWith('.internal') ||
    hostname.endsWith('.local');

  if (isBlocked) {
    return res.status(403).send('Forbidden destination host');
  }

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);

    const response = await fetch(url, { signal: controller.signal });
    clearTimeout(timeout);

    if (!response.ok) {
      return res.status(response.status).send(`Failed to fetch image: ${response.statusText}`);
    }

    const contentType = response.headers.get('content-type') || '';
    if (!contentType.toLowerCase().startsWith('image/')) {
      return res.status(415).send('Target resource is not an image');
    }

    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    
    const arrayBuffer = await response.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    res.send(buffer);
  } catch (error: any) {
    if (error?.name === 'AbortError') {
      return res.status(504).send('Request timed out fetching image');
    }
    console.error('Proxy image error:', error);
    res.status(500).send('Internal server error');
  }
});

app.post('/api/verify-admin-pin', fileLimiter, async (req, res) => {
  try {
    const { email, pin } = req.body || {};
    const configuredPin = process.env.ADMIN_PIN || "1286";
    const trimmedEmail = String(email || '').trim().toLowerCase();
    const trimmedPin = String(pin || '').trim();

    const allowedAdminEmails = [
      'justin.zumwalt@okstate.edu',
      'jstnzmwlt@gmail.com'
    ];

    if (!trimmedEmail || !allowedAdminEmails.includes(trimmedEmail)) {
      return res.status(403).json({ error: 'Unauthorized admin email address' });
    }

    if (trimmedPin !== configuredPin) {
      return res.status(401).json({ error: 'Invalid Admin PIN' });
    }

    return res.status(200).json({ success: true });
  } catch (err: any) {
    console.error('Error in /api/verify-admin-pin:', err);
    return res.status(500).json({ error: 'Internal server error' });
  }
});

app.post('/api/notify-pin-reset', fileLimiter, async (req, res) => {
  try {
    const webhookUrl = process.env.TEAMS_WEBHOOK_URL;
    const { email } = req.body || {};
    if (!email) {
      return res.status(400).json({ error: 'Email is required' });
    }

    const trimmedEmail = String(email).trim().toLowerCase();
    const now = new Date();
    const formattedTime = now.toLocaleString('en-US', {
      timeZone: 'America/Chicago',
      dateStyle: 'full',
      timeStyle: 'medium',
    });

    if (webhookUrl) {
      const cardPayload = {
        type: 'message',
        attachments: [
          {
            contentType: 'application/vnd.microsoft.card.adaptive',
            contentUrl: null,
            content: {
              $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
              type: 'AdaptiveCard',
              version: '1.4',
              body: [
                {
                  type: 'TextBlock',
                  text: '🔑 ActiveDeck — Faculty PIN Reset Request',
                  weight: 'Bolder',
                  size: 'Large',
                  color: 'Warning'
                },
                {
                  type: 'TextBlock',
                  text: 'A faculty presenter has requested a security PIN reset from the presentation login portal.',
                  wrap: true
                },
                {
                  type: 'FactSet',
                  facts: [
                    { title: 'Faculty Email:', value: trimmedEmail },
                    { title: 'Requested At:', value: `${formattedTime} (CT)` },
                    { title: 'Action:', value: 'Visit Admin Portal (#admin) to reset their PIN' }
                  ]
                }
              ]
            }
          }
        ]
      };

      await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(cardPayload)
      }).catch(err => console.error('Failed to notify Teams of PIN reset:', err));
    }

    return res.status(200).json({ success: true });
  } catch (err: any) {
    console.error('Error in /api/notify-pin-reset:', err);
    return res.status(500).json({ error: 'Internal server error' });
  }
});

app.post('/api/request-pin-reset', pinResetLimiter, async (req, res) => {
  try {
    const { email, pinHash } = req.body || {};
    const trimmedEmail = String(email || '').trim().toLowerCase();

    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      return res.status(400).json({ error: 'Please provide a valid presenter email address.' });
    }

    const resendApiKey = process.env.RESEND_API_KEY;
    const secret = getPinResetSecret();
    if (!resendApiKey || !secret) {
      console.warn('RESEND_API_KEY is not configured; cannot send PIN reset email.');
      return res.status(503).json({
        error: 'Automated PIN reset email is not configured on the server yet (missing RESEND_API_KEY).',
        emailNotConfigured: true
      });
    }

    const code = String(crypto.randomInt(100000, 999999));
    const expiresInMinutes = 15;
    const expiresAt = Date.now() + expiresInMinutes * 60 * 1000;
    const pinState = pinHash ? String(pinHash) : 'none';

    const codeSig = computeResetHmac(secret, `code|${trimmedEmail}|${code}|${expiresAt}|${pinState}`);
    const challenge = `${expiresAt}.${codeSig}`;

    const linkSig = computeResetHmac(secret, `link|${trimmedEmail}|${expiresAt}|${pinState}`);
    const linkToken = Buffer.from(
      JSON.stringify({ e: trimmedEmail, x: expiresAt, s: linkSig }),
      'utf8'
    ).toString('base64url');

    const appOrigin = resolveAppOrigin(req);
    const resetUrl = `${appOrigin}/?reset_pin=${encodeURIComponent(linkToken)}`;
    const formattedCode = `${code.slice(0, 3)} ${code.slice(3)}`;
    const fromEmail = process.env.RESEND_FROM_EMAIL || 'ActiveDeck <noreply@active-deck.app>';

    const htmlBody = `
      <!DOCTYPE html>
      <html>
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        </head>
        <body style="margin:0;padding:0;background-color:#020617;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#f8fafc;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#020617;padding:32px 16px;">
            <tr>
              <td align="center">
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:480px;background-color:#0f172a;border:1px solid #1e293b;border-radius:20px;padding:32px;">
                  <tr>
                    <td align="center" style="padding-bottom:20px;">
                      <div style="display:inline-block;background-color:rgba(254,92,0,0.12);border:1px solid rgba(254,92,0,0.3);border-radius:14px;padding:10px 18px;color:#FE5C00;font-weight:900;font-size:14px;letter-spacing:0.12em;text-transform:uppercase;">
                        ActiveDeck
                      </div>
                    </td>
                  </tr>
                  <tr>
                    <td align="center" style="padding-bottom:12px;">
                      <h1 style="margin:0;font-size:22px;font-weight:800;color:#ffffff;letter-spacing:-0.01em;">
                        Reset Your Security PIN
                      </h1>
                    </td>
                  </tr>
                  <tr>
                    <td align="center" style="padding-bottom:24px;color:#94a3b8;font-size:14px;line-height:1.6;">
                      We received a request to reset the presenter security PIN for <strong style="color:#e2e8f0;">${escapeHtml(trimmedEmail)}</strong>.
                      Enter the 6-digit verification code below on the ActiveDeck login page, or click the button to reset directly.
                    </td>
                  </tr>
                  <tr>
                    <td align="center" style="padding-bottom:24px;">
                      <div style="background-color:#020617;border:1px solid #1e293b;border-radius:14px;padding:18px 24px;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-size:32px;font-weight:900;letter-spacing:0.25em;color:#ffffff;">
                        ${formattedCode}
                      </div>
                    </td>
                  </tr>
                  <tr>
                    <td align="center" style="padding-bottom:24px;">
                      <a href="${escapeHtml(resetUrl)}" style="display:inline-block;background-color:#FE5C00;color:#ffffff;text-decoration:none;font-weight:800;font-size:13px;letter-spacing:0.08em;text-transform:uppercase;padding:14px 28px;border-radius:12px;">
                        Reset Security PIN
                      </a>
                    </td>
                  </tr>
                  <tr>
                    <td align="center" style="border-top:1px solid #1e293b;padding-top:20px;color:#64748b;font-size:12px;line-height:1.6;">
                      This code and link expire in ${expiresInMinutes} minutes and can only be used once.<br />
                      If you did not request a PIN reset, you can safely ignore this email.
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
          </table>
        </body>
      </html>
    `;

    const textBody = [
      'ActiveDeck — Reset Your Security PIN',
      '',
      `We received a request to reset the presenter security PIN for ${trimmedEmail}.`,
      '',
      `Your 6-digit verification code: ${formattedCode}`,
      '',
      `Or open this link directly to set a new PIN: ${resetUrl}`,
      '',
      `This code and link expire in ${expiresInMinutes} minutes and can only be used once.`,
      'If you did not request a PIN reset, you can safely ignore this email.'
    ].join('\n');

    const resendResponse = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${resendApiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [trimmedEmail],
        subject: 'ActiveDeck — Reset Your Presenter Security PIN',
        html: htmlBody,
        text: textBody
      })
    });

    if (!resendResponse.ok) {
      const errorData = await resendResponse.json().catch(() => ({}));
      console.error('Resend API error sending PIN reset email:', resendResponse.status, errorData);
      return res.status(502).json({
        error: errorData?.message || 'Failed to send PIN reset email. Please verify your Resend sender configuration.'
      });
    }

    return res.status(200).json({
      success: true,
      challenge,
      expiresInMinutes
    });
  } catch (err: any) {
    console.error('Error in /api/request-pin-reset:', err);
    return res.status(500).json({ error: 'Internal server error while sending reset email.' });
  }
});

app.post('/api/verify-pin-reset', pinResetLimiter, async (req, res) => {
  try {
    const secret = getPinResetSecret();
    if (!secret) {
      return res.status(503).json({ error: 'PIN reset verification is not configured on the server.' });
    }

    const { email, code, challenge, token, pinHash } = req.body || {};
    const pinState = pinHash ? String(pinHash) : 'none';

    if (token && typeof token === 'string') {
      let parsed: { e?: string; x?: number; s?: string };
      try {
        const decoded = Buffer.from(token, 'base64url').toString('utf8');
        parsed = JSON.parse(decoded);
      } catch {
        return res.status(400).json({ error: 'Invalid PIN reset link.' });
      }

      const tokenEmail = typeof parsed.e === 'string' ? parsed.e.trim().toLowerCase() : '';
      const expiresAt = typeof parsed.x === 'number' ? parsed.x : 0;
      const sig = typeof parsed.s === 'string' ? parsed.s : '';

      if (!tokenEmail || !expiresAt || !sig) {
        return res.status(400).json({ error: 'Malformed PIN reset link.' });
      }

      if (email && String(email).trim().toLowerCase() !== tokenEmail) {
        return res.status(401).json({ error: 'PIN reset link does not match this presenter email.' });
      }

      if (Date.now() > expiresAt) {
        return res.status(400).json({ error: 'This PIN reset link has expired. Please request a new reset email.' });
      }

      const expectedSig = computeResetHmac(secret, `link|${tokenEmail}|${expiresAt}|${pinState}`);
      if (!safeEqualHex(sig, expectedSig)) {
        return res.status(401).json({ error: 'This PIN reset link is invalid or has already been used.' });
      }

      return res.status(200).json({ valid: true, email: tokenEmail });
    }

    // 6-digit verification code + challenge flow
    const trimmedEmail = String(email || '').trim().toLowerCase();
    const cleanCode = String(code || '').replace(/\D/g, '');
    const challengeStr = String(challenge || '');

    if (!trimmedEmail || !cleanCode || !challengeStr) {
      return res.status(400).json({ error: 'Email, verification code, and reset session are required.' });
    }

    const parts = challengeStr.split('.');
    if (parts.length !== 2) {
      return res.status(400).json({ error: 'Invalid reset session. Please request a new reset email.' });
    }

    const expiresAt = Number(parts[0]);
    const sig = parts[1];
    if (!expiresAt || isNaN(expiresAt) || Date.now() > expiresAt) {
      return res.status(400).json({ error: 'This verification code has expired. Please request a new reset email.' });
    }

    const expectedSig = computeResetHmac(secret, `code|${trimmedEmail}|${cleanCode}|${expiresAt}|${pinState}`);
    if (!safeEqualHex(sig, expectedSig)) {
      return res.status(401).json({ error: 'Invalid verification code. Please check your email and try again.' });
    }

    return res.status(200).json({ valid: true, email: trimmedEmail });
  } catch (err: any) {
    console.error('Error in /api/verify-pin-reset:', err);
    return res.status(500).json({ error: 'Internal server error while verifying reset request.' });
  }
});

app.post('/api/notify-login', async (req, res) => {
  try {
    const webhookUrl = process.env.TEAMS_WEBHOOK_URL || req.body?.webhookUrl;
    if (!webhookUrl) {
      console.warn('TEAMS_WEBHOOK_URL is not set; skipping Teams notification.');
      return res.status(200).json({ skipped: true, message: 'No webhook URL configured' });
    }

    const { email, institution, institutionDomain, sessionPin, isViewingAs } = req.body || {};
    if (!email) {
      return res.status(400).json({ error: 'Email is required' });
    }

    const trimmedEmail = String(email).trim().toLowerCase();
    if (isViewingAs || trimmedEmail === 'justin.zumwalt@okstate.edu') {
      console.log(`Skipping Teams login alert for ${trimmedEmail} (isViewingAs=${isViewingAs})`);
      return res.status(200).json({ skipped: true, message: 'Superuser / view-as alert suppressed' });
    }

    const now = new Date();
    const formattedTime = now.toLocaleString('en-US', {
      timeZone: 'America/Chicago',
      dateStyle: 'full',
      timeStyle: 'medium',
    });

    const facts: Array<{ title: string; value: string }> = [
      { title: 'Faculty Email:', value: String(email) },
      { title: 'Timestamp:', value: `${formattedTime} (CT)` },
    ];

    if (institution) {
      facts.push({ title: 'Institution:', value: String(institution) });
    }
    if (institutionDomain) {
      facts.push({ title: 'Domain:', value: `@${String(institutionDomain)}` });
    }
    if (sessionPin) {
      facts.push({ title: 'Session PIN:', value: String(sessionPin) });
    }

    const cardPayload = {
      type: 'message',
      attachments: [
        {
          contentType: 'application/vnd.microsoft.card.adaptive',
          contentUrl: null,
          content: {
            $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
            type: 'AdaptiveCard',
            version: '1.4',
            body: [
              {
                type: 'TextBlock',
                text: '🎓 ActiveDeck — Faculty Login',
                weight: 'Bolder',
                size: 'Large',
                color: 'Accent'
              },
              {
                type: 'TextBlock',
                text: 'A verified faculty presenter has logged into the ActiveDeck presentation portal.',
                isSubtle: true,
                wrap: true
              },
              {
                type: 'FactSet',
                facts: facts
              }
            ]
          }
        }
      ]
    };

    const webhookResponse = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cardPayload)
    });

    if (!webhookResponse.ok) {
      const errorText = await webhookResponse.text();
      console.error(`Teams webhook responded with status ${webhookResponse.status}:`, errorText);
      return res.status(502).json({ error: 'Failed to notify Teams channel', details: errorText });
    }

    return res.status(200).json({ success: true });
  } catch (err: any) {
    console.error('Error in /api/notify-login:', err);
    return res.status(500).json({ error: 'Internal server error', message: err?.message });
  }
});

// Vite middleware for development
if (process.env.NODE_ENV !== "production") {
  const { createServer } = await import("vite");
  const vite = await createServer({
    server: { middlewareMode: true },
    appType: "spa",
  });
  app.use(vite.middlewares);
} else {
  const distPath = path.join(process.cwd(), 'dist');
  // Disable default serving of index.html from static middleware
  app.use(express.static(distPath, { index: false }));
  
  // Catch-all route to serve dynamically hydrated index.html
  app.get('/{*splat}', fileLimiter, async (req, res) => {
    try {
      const fs = await import('fs/promises');
      let html = await fs.readFile(path.join(distPath, 'index.html'), 'utf-8');
      
      // Dynamically inject active environment variables directly into index.html
      const configScript = `
  <script id="firebase-env-config">
    window.VITE_FIREBASE_PROJECT_ID = ${JSON.stringify(process.env.VITE_FIREBASE_PROJECT_ID)};
    window.VITE_FIREBASE_APP_ID = ${JSON.stringify(process.env.VITE_FIREBASE_APP_ID)};
    window.VITE_FIREBASE_API_KEY = ${JSON.stringify(process.env.VITE_FIREBASE_API_KEY)};
    window.VITE_FIREBASE_AUTH_DOMAIN = ${JSON.stringify(process.env.VITE_FIREBASE_AUTH_DOMAIN)};
    window.VITE_FIREBASE_STORAGE_BUCKET = ${JSON.stringify(process.env.VITE_FIREBASE_STORAGE_BUCKET)};
    window.VITE_FIREBASE_MESSAGING_SENDER_ID = ${JSON.stringify(process.env.VITE_FIREBASE_MESSAGING_SENDER_ID)};
  </script>
      `;
      
      html = html.replace('</head>', `${configScript}\n</head>`);
      res.send(html);
    } catch (err) {
      console.error('Error serving index.html:', err);
      res.status(500).send('Internal Server Error');
    }
  });
}

// Ensure that the server runs app.listen() everywhere EXCEPT inside Vercel's serverless environment
if (!process.env.VERCEL) {
  const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

export default app;
