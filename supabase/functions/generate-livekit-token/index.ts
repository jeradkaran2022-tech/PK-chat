// Supabase Edge Function: generate-livekit-token
// Project: pkchat calls (https://qhyicdzlwtfhpacglxfs.supabase.co)
// Generates a short-lived LiveKit AccessToken JWT using server-side secrets only.
//
// Required Supabase secrets:
//   supabase secrets set LIVEKIT_API_KEY=... LIVEKIT_API_SECRET=... LIVEKIT_URL=wss://your-project.livekit.cloud --project-ref qhyicdzlwtfhpacglxfs
// Deploy command:
//   supabase functions deploy generate-livekit-token --project-ref qhyicdzlwtfhpacglxfs

declare const Deno: {
  env: {
    get(key: string): string | undefined;
  };
  serve(handler: (req: Request) => Response | Promise<Response>): void;
};

const corsHeaders: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function base64UrlEncodeBytes(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlEncodeJson(obj: unknown): string {
  const json = JSON.stringify(obj);
  return base64UrlEncodeBytes(new TextEncoder().encode(json));
}

async function signHs256Jwt(
  payload: Record<string, unknown>,
  secret: string
): Promise<string> {
  const headerSegment = base64UrlEncodeJson({ alg: 'HS256', typ: 'JWT' });
  const payloadSegment = base64UrlEncodeJson(payload);
  const signingInput = `${headerSegment}.${payloadSegment}`;

  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const signatureBuffer = await crypto.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(signingInput)
  );
  const signatureSegment = base64UrlEncodeBytes(new Uint8Array(signatureBuffer));
  return `${signingInput}.${signatureSegment}`;
}

function sanitizeRoomName(raw: unknown): string {
  const cleaned = String(raw ?? '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80);
  return cleaned || 'pkc-global-class';
}

function sanitizeIdentity(raw: unknown): string {
  const cleaned = String(raw ?? '')
    .trim()
    .replace(/[^a-zA-Z0-9_:@.-]/g, '_')
    .slice(0, 128);
  return cleaned || `pk_${Date.now()}`;
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { status: 200, headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return new Response(
      JSON.stringify({ error: 'Method not allowed. Use POST.' }),
      { status: 405, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  try {
    const apiKey = (Deno.env.get('LIVEKIT_API_KEY') || '').trim();
    const apiSecret = (Deno.env.get('LIVEKIT_API_SECRET') || '').trim();
    const livekitUrl = (Deno.env.get('LIVEKIT_URL') || '').trim();

    if (!apiKey || !apiSecret || !livekitUrl) {
      return new Response(
        JSON.stringify({
          error:
            'LiveKit server secrets (LIVEKIT_API_KEY, LIVEKIT_API_SECRET, LIVEKIT_URL) are not configured on this Supabase project yet.',
        }),
        { status: 503, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const roomName = sanitizeRoomName(body.roomName ?? body.roomId ?? body.room);
    const identity = sanitizeIdentity(body.participantIdentity ?? body.identity);
    const participantName =
      String(body.participantName ?? body.name ?? 'PK Class Member')
        .trim()
        .slice(0, 100) || 'PK Class Member';
    const isHost = Boolean(body.isHost === true || body.role === 'host');

    const nowSec = Math.floor(Date.now() / 1000);
    const expSec = nowSec + 60 * 60 * 2; // 2-hour class token

    const token = await signHs256Jwt(
      {
        iss: apiKey,
        sub: identity,
        jti: crypto.randomUUID(),
        nbf: nowSec - 10,
        iat: nowSec,
        exp: expSec,
        name: participantName,
        metadata: JSON.stringify({
          isHost,
          role: isHost ? 'host' : 'participant',
        }),
        video: {
          roomJoin: true,
          room: roomName,
          canPublish: true,
          canSubscribe: true,
          canPublishData: true,
          roomAdmin: isHost,
          roomCreate: isHost,
        },
      },
      apiSecret
    );

    return new Response(
      JSON.stringify({
        token,
        url: livekitUrl,
        serverUrl: livekitUrl,
        roomName,
        identity,
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to generate LiveKit token.';
    return new Response(
      JSON.stringify({ error: message }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
