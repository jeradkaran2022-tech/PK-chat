/**
 * Shared WebRTC ICE / TURN configuration, ICE gathering helper,
 * and trickle ICE candidate types used by both 1-to-1 PK Chat calls (CallsView)
 * and multi-peer PK Live Class rooms (PkLiveClassRoom).
 */

import { getRemoteTurnConfig } from './remoteAppConfig';

export interface CallIceCandidateRecord {
  candidateId: string;
  callId: string;
  senderId: string;
  candidate: string;
  createdAt?: unknown;
}

function readTurnEnv(
  overrideEnv?: Record<string, string | undefined>
): Record<string, string | undefined> {
  if (overrideEnv) return overrideEnv;
  const metaEnv =
    (import.meta as unknown as { env?: Record<string, string | undefined> }).env || {};
  const procEnv =
    typeof process !== 'undefined' && process?.env
      ? (process.env as Record<string, string | undefined>)
      : {};
  const remoteTurn = getRemoteTurnConfig();
  return {
    VITE_TURN_URL: metaEnv.VITE_TURN_URL || procEnv.VITE_TURN_URL || remoteTurn.turnUrl || undefined,
    VITE_TURN_USERNAME:
      metaEnv.VITE_TURN_USERNAME || procEnv.VITE_TURN_USERNAME || remoteTurn.turnUsername || undefined,
    VITE_TURN_CREDENTIAL:
      metaEnv.VITE_TURN_CREDENTIAL || procEnv.VITE_TURN_CREDENTIAL || remoteTurn.turnCredential || undefined,
  };
}

export function buildRtcIceServers(
  overrideEnv?: Record<string, string | undefined>
): RTCIceServer[] {
  const iceServers: RTCIceServer[] = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:stun3.l.google.com:19302' },
    { urls: 'stun:stun4.l.google.com:19302' },
  ];

  const env = readTurnEnv(overrideEnv);
  const turnUrl = env.VITE_TURN_URL?.trim();
  const turnUsername = env.VITE_TURN_USERNAME?.trim();
  const turnCredential = env.VITE_TURN_CREDENTIAL?.trim();

  if (turnUrl) {
    const urls = turnUrl
      .split(',')
      .map((u) => u.trim())
      .filter((u) => /^(turns?|stuns?):/i.test(u));
    if (urls.length > 0) {
      const turnEntry: RTCIceServer = {
        urls: urls.length === 1 ? urls[0] : urls,
      };
      if (turnUsername) {
        turnEntry.username = turnUsername;
      }
      if (turnCredential) {
        turnEntry.credential = turnCredential;
      }
      iceServers.push(turnEntry);
    }
  }

  return iceServers;
}

export function buildRtcPeerConfiguration(
  overrideEnv?: Record<string, string | undefined>
): RTCConfiguration {
  return {
    iceServers: buildRtcIceServers(overrideEnv),
    iceCandidatePoolSize: 4,
  };
}

export function hasConfiguredTurnRelay(
  overrideEnv?: Record<string, string | undefined>
): boolean {
  const servers = buildRtcIceServers(overrideEnv);
  return servers.some((s) => {
    const list = Array.isArray(s.urls) ? s.urls : [s.urls];
    return list.some((u) => /^turns?:/i.test(u));
  });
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
      globalThis.clearTimeout(timer);
      resolve();
    };
    const onState = () => {
      if (pc.iceGatheringState === 'complete') finish();
    };
    const timer = globalThis.setTimeout(finish, timeoutMs);
    pc.addEventListener('icegatheringstatechange', onState);
  });
}
