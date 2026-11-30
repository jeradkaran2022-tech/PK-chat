/**
 * Shared WebRTC ICE / TURN configuration & ICE gathering helper
 * used by both 1-to-1 PK Chat calls (CallsView) and multi-peer PK Live Class rooms (PkLiveClassRoom).
 */

export function buildRtcIceServers(): RTCIceServer[] {
  const iceServers: RTCIceServer[] = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
  ];

  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env || {};
  const turnUrl = env.VITE_TURN_URL?.trim();
  if (turnUrl) {
    const urls = turnUrl
      .split(',')
      .map((u) => u.trim())
      .filter(Boolean);
    if (urls.length > 0) {
      iceServers.push({
        urls: urls.length === 1 ? urls[0] : urls,
        username: env.VITE_TURN_USERNAME?.trim() || undefined,
        credential: env.VITE_TURN_CREDENTIAL?.trim() || undefined,
      });
    }
  }

  return iceServers;
}

export function waitForIceGatheringComplete(
  pc: RTCPeerConnection,
  timeoutMs = 1200
): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      pc.removeEventListener('icegatheringstatechange', onState);
      window.clearTimeout(timer);
      resolve();
    };
    const onState = () => {
      if (pc.iceGatheringState === 'complete') finish();
    };
    const timer = window.setTimeout(finish, timeoutMs);
    pc.addEventListener('icegatheringstatechange', onState);
  });
}
