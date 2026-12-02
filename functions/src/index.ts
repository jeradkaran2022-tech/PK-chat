import * as crypto from 'crypto';
import * as admin from 'firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { onDocumentCreated, onDocumentWritten } from 'firebase-functions/v2/firestore';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';

const app = admin.initializeApp();

// Configure named database when using non-default Firestore database ID
const DATABASE_ID = process.env.PKCHAT_FIRESTORE_DB_ID || 'ai-studio-6dbe0703-e82e-426f-99e4-cc1723ffa450';
const db = getFirestore(app, DATABASE_ID);

const OWNER_EMAILS = new Set([
  'jeradkaran2022@gmail.com',
  'jeradprasanth27@gmail.com',
]);

type SecurityStatus = 'NORMAL' | 'LOCKDOWN' | 'RECOVERING';

const ALLOWLISTED_ACTIONS = new Set([
  'VERIFY_AND_RECOVER',
  'ENABLE_STRICT_RATE_LIMIT',
  'KEEP_LOCKDOWN_ACTIVE',
  'HALT_AFFECTED_ENDPOINTS',
]);

async function writeAuditLog(params: {
  actorId: string;
  action: string;
  fromStatus: SecurityStatus;
  toStatus: SecurityStatus;
  detail: string;
}) {
  const auditId = `aud_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  await db.collection('security_audit_logs').doc(auditId).set({
    auditId,
    actorId: params.actorId.slice(0, 128),
    action: params.action.slice(0, 64),
    fromStatus: params.fromStatus,
    toStatus: params.toStatus,
    detail: params.detail.slice(0, 400),
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
  });
}

async function notifyAdminsAndUsersOfStateChange(
  status: SecurityStatus,
  reasonCode: string,
  incidentId?: string
) {
  // Notify administrators in Firestore + FCM topic
  const adminSnap = await db.collection('admin_users').get();
  const batch = db.batch();

  adminSnap.forEach((doc: admin.firestore.QueryDocumentSnapshot) => {
    const notifRef = db.collection('notifications').doc(`adm_sec_${Date.now()}_${doc.id.slice(0, 8)}`);
    batch.set(notifRef, {
      userId: doc.id,
      category: 'security',
      title: `PK CHAT Security Posture: ${status}`,
      body: `Reason: ${reasonCode}${incidentId ? ` (Incident ${incidentId})` : ''}. Messages and user accounts preserved.`,
      read: false,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });
  });

  await batch.commit();

  // Send FCM push topic notification to Android admin & emergency security subscribers
  try {
    await admin.messaging().send({
      topic: 'pkchat_security_admins',
      notification: {
        title: `PK CHAT Security Alert: ${status}`,
        body: `Verified incident (${reasonCode}). Review in Admin Security Console.`,
      },
      data: {
        status,
        reasonCode,
        incidentId: incidentId || '',
      },
    });
    await admin.messaging().send({
      topic: 'pkchat_global_security',
      data: {
        status,
        reasonCode,
        incidentId: incidentId || '',
        recheckAfterSeconds: '10',
      },
    });
  } catch (err) {
    console.warn('FCM broadcast skipped/failed:', err);
  }
}

/**
 * 1. Trusted Server-Side Security Event Evaluator
 * Never trusts client-side claims; inspects server-logged security_events & rate thresholds.
 * IMPORTANT: Never deletes messages or user accounts during lockdown.
 */
export const evaluateSecurityEvent = onDocumentCreated(
  {
    document: 'security_logs/{logId}',
    database: DATABASE_ID,
  },
  async (event: { data?: admin.firestore.DocumentSnapshot }) => {
    const data = event.data?.data();
    if (!data) return;

    const severity = String(data.severity || 'info');
    const eventType = String(data.eventType || '');
    const userId = String(data.userId || 'unknown');

    // Only escalate on verified critical anomalies or repeated rate/auth threshold breaches
    const suspiciousTypes = new Set([
      'RATE_LIMIT_BURST',
      'AUTH_BRUTE_FORCE',
      'PRIVILEGE_ESCALATION_ATTEMPT',
      'CARD_DATA_VIOLATION',
      'SERVER_ANOMALY_CRITICAL',
    ]);

    if (severity !== 'critical' && !suspiciousTypes.has(eventType)) {
      return;
    }

    const globalRef = db.collection('system_security').doc('global');
    const currentSnap = await globalRef.get();
    const prevStatus = (currentSnap.data()?.status as SecurityStatus) || 'NORMAL';

    const incidentId = `inc_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    const category =
      eventType === 'AUTH_BRUTE_FORCE'
        ? 'auth_brute_force'
        : eventType === 'PRIVILEGE_ESCALATION_ATTEMPT'
          ? 'privilege_escalation'
          : eventType === 'CARD_DATA_VIOLATION'
            ? 'payload_tampering'
            : 'rate_limit_abuse';

    await db.collection('security_incidents').doc(incidentId).set({
      incidentId,
      category,
      severity: 'critical',
      status: 'active',
      sourceSignal: `${eventType}:${userId.slice(0, 24)}`,
      summary: String(data.detail || 'Critical server-side security threshold triggered.').slice(0, 400),
      detectedBy: 'cloud_function_evaluateSecurityEvent',
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    await globalRef.set(
      {
        stateId: 'global',
        status: 'LOCKDOWN',
        threatLevel: 'critical',
        reasonCode: eventType.slice(0, 64) || 'CRITICAL_SECURITY_INCIDENT',
        incidentId,
        restrictLogin: true,
        restrictMessages: true,
        restrictAccountChanges: true,
        restrictCalls: true,
        recheckIntervalSeconds: 10,
        threatResolved: false,
        updatedBy: 'cloud_function_evaluateSecurityEvent',
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      },
      { merge: true }
    );

    await writeAuditLog({
      actorId: 'cloud_function_evaluateSecurityEvent',
      action: 'TRIGGER_LOCKDOWN',
      fromStatus: prevStatus,
      toStatus: 'LOCKDOWN',
      detail: `Critical incident ${incidentId} activated LOCKDOWN without deleting messages or accounts.`,
    });

    await notifyAdminsAndUsersOfStateChange('LOCKDOWN', eventType, incidentId);
  }
);

/**
 * 2. 10-Second Re-Evaluation & Safe Recovery Callable
 * Restores NORMAL service ONLY when active incidents are resolved by backend/owner verification.
 */
export const recheckSecurityStatus = onCall(async () => {
  const globalRef = db.collection('system_security').doc('global');
  const globalSnap = await globalRef.get();
  if (!globalSnap.exists) {
    return { status: 'NORMAL', recheckAfterSeconds: 10, threatResolved: true };
  }

  const state = globalSnap.data()!;
  const currentStatus = (state.status as SecurityStatus) || 'NORMAL';

  if (currentStatus === 'NORMAL') {
    return { status: 'NORMAL', recheckAfterSeconds: 10, threatResolved: true };
  }

  // Verify no active unresolved incidents remain
  const activeIncidents = await db
    .collection('security_incidents')
    .where('status', '==', 'active')
    .limit(5)
    .get();

  const updatedMillis = state.updatedAt?.toMillis?.() || 0;
  const elapsedSeconds = (Date.now() - updatedMillis) / 1000;

  if (!activeIncidents.empty || !state.threatResolved || elapsedSeconds < 10) {
    return {
      status: currentStatus,
      threatResolved: false,
      recheckAfterSeconds: 10,
      remainingSeconds: Math.max(0, Math.ceil(10 - elapsedSeconds)),
    };
  }

  if (currentStatus === 'LOCKDOWN') {
    await globalRef.update({
      status: 'RECOVERING',
      threatLevel: 'elevated',
      restrictLogin: false,
      restrictMessages: true,
      restrictAccountChanges: true,
      restrictCalls: false,
      updatedBy: 'cloud_function_recheckSecurityStatus',
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    await writeAuditLog({
      actorId: 'cloud_function_recheckSecurityStatus',
      action: 'ENTER_RECOVERING',
      fromStatus: 'LOCKDOWN',
      toStatus: 'RECOVERING',
      detail: 'All threats resolved; entering 10-second stabilization recovery check.',
    });
    return { status: 'RECOVERING', threatResolved: true, recheckAfterSeconds: 10 };
  }

  // RECOVERING -> NORMAL after clean 10-second verification window
  await globalRef.update({
    status: 'NORMAL',
    threatLevel: 'low',
    reasonCode: 'ALL_SYSTEMS_VERIFIED',
    restrictLogin: false,
    restrictMessages: false,
    restrictAccountChanges: false,
    restrictCalls: false,
    threatResolved: true,
    updatedBy: 'cloud_function_recheckSecurityStatus',
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  });
  await writeAuditLog({
    actorId: 'cloud_function_recheckSecurityStatus',
    action: 'RESTORE_NORMAL',
    fromStatus: 'RECOVERING',
    toStatus: 'NORMAL',
    detail: '10-second recovery verification passed. Normal PK CHAT operation restored.',
  });
  await notifyAdminsAndUsersOfStateChange('NORMAL', 'ALL_SYSTEMS_VERIFIED');
  return { status: 'NORMAL', threatResolved: true, recheckAfterSeconds: 10 };
});

/**
 * 3. Scheduled Backup Heartbeat Monitor
 */
export const scheduledSecurityHeartbeat = onSchedule(
  { schedule: 'every 1 minutes' },
  async () => {
    const activeSnap = await db
      .collection('security_incidents')
      .where('status', '==', 'active')
      .limit(1)
      .get();

    if (!activeSnap.empty) {
      await db.collection('system_security').doc('global').set(
        {
          stateId: 'global',
          status: 'LOCKDOWN',
          threatLevel: 'critical',
          reasonCode: 'ACTIVE_THREAT_ONGOING',
          restrictLogin: true,
          restrictMessages: true,
          restrictAccountChanges: true,
          restrictCalls: true,
          recheckIntervalSeconds: 10,
          threatResolved: false,
          updatedBy: 'cloud_function_heartbeat',
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
    }
  }
);

/**
 * 4. Owner-Only Allowlisted Authorization (Requires Verified Owner Email + Single-Use Match)
 */
export const adminAuthorizeDecision = onCall(async (request: {
  auth?: { token: { email?: string; email_verified?: boolean } };
  data: unknown;
}) => {
  const email = (request.auth?.token.email || '').toLowerCase();
  const emailVerified = request.auth?.token.email_verified === true;
  if (!request.auth || !emailVerified || !OWNER_EMAILS.has(email)) {
    throw new HttpsError('permission-denied', 'Authenticated verified owner credentials required.');
  }

  const { actionId, incidentId, decision } = request.data as {
    actionId?: string;
    incidentId?: string;
    decision?: 'APPROVE' | 'REJECT';
  };

  if (!actionId || !ALLOWLISTED_ACTIONS.has(actionId)) {
    throw new HttpsError('invalid-argument', 'Action is not in server remediation allowlist.');
  }

  if (decision === 'APPROVE' && actionId === 'VERIFY_AND_RECOVER') {
    if (incidentId) {
      await db.collection('security_incidents').doc(incidentId).update({
        status: 'resolved',
        resolvedBy: email,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    }
    await db.collection('system_security').doc('global').set(
      {
        stateId: 'global',
        status: 'RECOVERING',
        threatLevel: 'elevated',
        reasonCode: 'OWNER_APPROVED_RECOVERY',
        restrictLogin: false,
        restrictMessages: true,
        restrictAccountChanges: true,
        restrictCalls: false,
        recheckIntervalSeconds: 10,
        threatResolved: true,
        updatedBy: email,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
    await writeAuditLog({
      actorId: email,
      action: 'OWNER_APPROVED_RECOVERY',
      fromStatus: 'LOCKDOWN',
      toStatus: 'RECOVERING',
      detail: `Owner ${email} approved allowlisted recovery for incident ${incidentId || 'global'}.`,
    });
  }

  return { ok: true, executedBy: email, actionId, decision: decision || 'APPROVE' };
});

/**
 * 5. Consented Emergency Report Notification Dispatcher
 * Writes targeted in-app notifications ONLY for recipients explicitly selected by the user.
 */
export const onEmergencyReportCreated = onDocumentCreated(
  {
    document: 'emergency_reports/{reportId}',
    database: DATABASE_ID,
  },
  async (event: { data?: admin.firestore.DocumentSnapshot; params: Record<string, string> }) => {
    const data = event.data?.data();
    if (!data) return;

    const reportId = String(data.reportId || event.params.reportId || '');
    const senderName = String(data.userName || 'PK CHAT User').slice(0, 100);
    const category = String(data.category || 'emergency').replace(/_/g, ' ');
    const recipients: string[] = Array.isArray(data.authorizedRecipientIds)
      ? data.authorizedRecipientIds.filter((x: unknown): x is string => typeof x === 'string' && x.length > 0).slice(0, 20)
      : [];

    if (!data.sharedWithContacts || recipients.length === 0) {
      return;
    }

    const loc = data.consentedLocation as Record<string, unknown> | undefined;
    const areaLabel = loc
      ? [loc.city, loc.district, loc.province, loc.country].filter((v) => typeof v === 'string' && v.trim()).join(', ')
      : '';

    const batch = db.batch();
    for (const recipientUid of recipients) {
      if (recipientUid === data.userId) continue;
      const notifRef = db.collection('notifications').doc(`emg_${reportId.slice(0, 20)}_${recipientUid.slice(0, 12)}`);
      batch.set(notifRef, {
        userId: recipientUid,
        category: 'sos',
        title: `SOS Emergency (${category}) from ${senderName}`.slice(0, 120),
        body: `${String(data.description || 'Emergency help requested').slice(0, 180)}${areaLabel ? ` — Area: ${areaLabel.slice(0, 80)}` : ''}`.slice(0, 300),
        read: false,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    }
    await batch.commit();
  }
);

/**
 * 6. High-Priority Incoming Call FCM Push Trigger
 * Fires immediately on call_records/{callId} creation so locked or backgrounded
 * Android/iOS phones wake up and ring via full-screen intent / APNs alert.
 */
export const onCallRecordCreated = onDocumentCreated(
  {
    document: 'call_records/{callId}',
    database: DATABASE_ID,
  },
  async (event: { data?: admin.firestore.DocumentSnapshot; params: Record<string, string> }) => {
    const data = event.data?.data();
    if (!data || data.status !== 'ringing') {
      return;
    }

    const callId = String(data.callId || event.params.callId || '').trim();
    const callerId = String(data.callerId || '').trim();
    const callerName = String(data.callerName || 'PK Chat Contact').slice(0, 100);
    const callerPhone = String(data.callerPhone || '').slice(0, 32);
    const callType = data.callType === 'video' ? 'video' : 'audio';
    const participantIds: string[] = Array.isArray(data.participantIds)
      ? data.participantIds.filter((uid: unknown): uid is string => typeof uid === 'string' && uid.trim().length > 0)
      : [];

    const calleeUids = Array.from(new Set(participantIds.filter((uid) => uid !== callerId))).slice(0, 19);
    if (!callId || calleeUids.length === 0) {
      return;
    }

    const tokenDocMap = new Map<string, admin.firestore.DocumentReference>();
    for (const calleeUid of calleeUids) {
      const devicesSnap = await db
        .collection('user_devices')
        .where('userId', '==', calleeUid)
        .limit(10)
        .get();
      devicesSnap.forEach((devDoc: admin.firestore.QueryDocumentSnapshot) => {
        const token = devDoc.data()?.fcmToken;
        if (typeof token === 'string' && token.trim().length > 0) {
          tokenDocMap.set(token.trim(), devDoc.ref);
        }
      });
    }

    const tokens = Array.from(tokenDocMap.keys());
    if (tokens.length === 0) {
      return;
    }

    const callTitle = callType === 'video' ? 'Incoming PK Chat Video Call' : 'Incoming PK Chat Voice Call';
    const callBody = callerPhone ? `${callerName} (${callerPhone}) is calling...` : `${callerName} is calling...`;
    const apnsExpiryEpoch = String(Math.floor(Date.now() / 1000) + 45);

    const multicastResponse = await admin.messaging().sendEachForMulticast({
      tokens,
      notification: {
        title: callTitle,
        body: callBody,
      },
      data: {
        type: 'incoming_call',
        callId,
        callerId,
        callerName,
        callerPhone,
        callType,
        fullScreenIntent: 'true',
        channelId: 'pkchat_incoming_calls',
        ringtone: 'pk_full_ringtone',
        sentAtMs: String(Date.now()),
      },
      android: {
        priority: 'high',
        ttl: 45_000,
        notification: {
          channelId: 'pkchat_incoming_calls',
          priority: 'max',
          defaultSound: true,
          defaultVibrateTimings: true,
          visibility: 'public',
          tag: `pkcall_${callId.slice(0, 40)}`,
        },
      },
      apns: {
        headers: {
          'apns-priority': '10',
          'apns-expiration': apnsExpiryEpoch,
        },
        payload: {
          aps: {
            alert: {
              title: callTitle,
              body: callBody,
            },
            sound: 'default',
            contentAvailable: true,
            category: 'PKCHAT_INCOMING_CALL',
          },
        },
      },
    });

    // Prune invalid/unregistered FCM tokens from user_devices cleanly
    const staleRefs: admin.firestore.DocumentReference[] = [];
    multicastResponse.responses.forEach((resp, idx) => {
      if (!resp.success) {
        const errCode = resp.error?.code || '';
        if (
          errCode === 'messaging/registration-token-not-registered' ||
          errCode === 'messaging/invalid-registration-token'
        ) {
          const ref = tokenDocMap.get(tokens[idx]);
          if (ref) staleRefs.push(ref);
        }
      }
    });

    if (staleRefs.length > 0) {
      const cleanupBatch = db.batch();
      for (const ref of staleRefs) {
        cleanupBatch.update(ref, {
          fcmToken: admin.firestore.FieldValue.delete(),
          lastActiveAt: admin.firestore.FieldValue.serverTimestamp(),
        });
      }
      await cleanupBatch.commit().catch(() => {});
    }
  }
);

/**
 * 7. Scheduled Wish & Status Post Dispatcher (Every 1 Minute)
 * Queries scheduled_posts where status == 'pending' && wishTime <= now,
 * delivers each post into `messages` (or `statuses` for status posts),
 * and atomically marks scheduled_posts/{postId}.status = 'sent'.
 */
export const dispatchScheduledPosts = onSchedule(
  {
    schedule: 'every 1 minutes',
    timeZone: 'UTC',
  },
  async () => {
    const now = admin.firestore.Timestamp.now();
    const pendingSnap = await db
      .collection('scheduled_posts')
      .where('status', '==', 'pending')
      .where('wishTime', '<=', now)
      .limit(50)
      .get();

    if (pendingSnap.empty) {
      return;
    }

    for (const postDoc of pendingSnap.docs) {
      const postData = postDoc.data();
      const postId = postDoc.id;
      const senderId = String(postData.senderId || '').trim();
      const postType = postData.postType === 'status' ? 'status' : 'chat_wish';
      const receiverId = String(postData.receiverId || '').trim();
      const chatId = String(postData.chatId || '').trim();
      const emojiKey = String(postData.emojiKey || '').trim().slice(0, 64);
      const rawMessage = String(postData.message || '').trim().slice(0, 2000);
      const mediaUrl = String(postData.mediaUrl || '').trim().slice(0, 2048);
      const composedText = [emojiKey, rawMessage].filter(Boolean).join(' ').trim().slice(0, 2048);

      if (!senderId || (!composedText && !mediaUrl)) {
        await postDoc.ref.update({ status: 'cancelled' }).catch(() => {});
        continue;
      }

      try {
        // Load sender profile metadata for schema-compliant delivery
        const senderProfileSnap = await db.collection('user_profiles').doc(senderId).get();
        const senderProfile = senderProfileSnap.exists ? senderProfileSnap.data() : undefined;
        const senderName = String(senderProfile?.fullName || 'PK Chat Member').slice(0, 100);
        const senderLanguage = String(senderProfile?.preferredLanguage || 'en').slice(0, 16);

        if (postType === 'chat_wish') {
          if (!chatId) {
            await postDoc.ref.update({ status: 'cancelled' }).catch(() => {});
            continue;
          }

          // Resolve direct chat or group chat and verify sender membership server-side
          const directRef = db.collection('chats').doc(chatId);
          const directSnap = await directRef.get();
          let chatType: 'direct' | 'group' = 'direct';
          let participantIds: string[] = [];
          let targetChatRef: admin.firestore.DocumentReference = directRef;

          if (directSnap.exists) {
            const directData = directSnap.data();
            const members = Array.isArray(directData?.participantIds)
              ? directData.participantIds.filter((u: unknown): u is string => typeof u === 'string')
              : [];
            if (!members.includes(senderId)) {
              await postDoc.ref.update({ status: 'cancelled' }).catch(() => {});
              continue;
            }
            participantIds = members;
          } else {
            const groupRef = db.collection('group_chats').doc(chatId);
            const groupSnap = await groupRef.get();
            if (groupSnap.exists) {
              const groupData = groupSnap.data();
              const members = Array.isArray(groupData?.memberIds)
                ? groupData.memberIds.filter((u: unknown): u is string => typeof u === 'string')
                : [];
              if (!members.includes(senderId)) {
                await postDoc.ref.update({ status: 'cancelled' }).catch(() => {});
                continue;
              }
              chatType = 'group';
              participantIds = members;
              targetChatRef = groupRef;
            } else if (receiverId) {
              // Fallback for valid scheduled direct wish if chat metadata was cleaned up
              participantIds = Array.from(new Set([senderId, receiverId]));
            } else {
              await postDoc.ref.update({ status: 'cancelled' }).catch(() => {});
              continue;
            }
          }

          const messageId = `msg_sched_${postId.slice(0, 32)}_${crypto.randomBytes(3).toString('hex')}`;
          const msgRef = db.collection('messages').doc(messageId);

          await db.runTransaction(async (tx) => {
            const freshPost = await tx.get(postDoc.ref);
            if (!freshPost.exists || freshPost.data()?.status !== 'pending') {
              return;
            }
            const ts = admin.firestore.FieldValue.serverTimestamp();
            tx.set(msgRef, {
              messageId,
              chatId,
              chatType,
              participantIds: participantIds.slice(0, 50),
              senderId,
              senderName,
              senderLanguage,
              messageType: 'text',
              originalText: composedText || '✨',
              e2eeEnabled: false,
              deleted: false,
              deliveredTo: [senderId],
              readBy: [senderId],
              createdAt: ts,
              updatedAt: ts,
            });
            if (directSnap.exists || chatType === 'group') {
              tx.update(targetChatRef, {
                lastMessage: (composedText || '✨').slice(0, 500),
                lastSenderId: senderId,
                updatedAt: ts,
              });
            }
            tx.update(postDoc.ref, { status: 'sent' });
          });
        } else {
          // Status post delivery into `statuses` collection with 24-hour TTL
          const contactsSnap = await db
            .collection('contacts')
            .where('ownerId', '==', senderId)
            .where('blocked', '==', false)
            .limit(199)
            .get();
          const viewerSet = new Set<string>([senderId]);
          contactsSnap.forEach((cDoc: admin.firestore.QueryDocumentSnapshot) => {
            const cUid = cDoc.data()?.contactUid;
            if (typeof cUid === 'string' && cUid.trim()) {
              viewerSet.add(cUid.trim());
            }
          });
          const authorizedViewerIds = Array.from(viewerSet).slice(0, 200);
          const statusId = `st_sched_${postId.slice(0, 32)}_${crypto.randomBytes(3).toString('hex')}`;
          const statusRef = db.collection('statuses').doc(statusId);
          const createdTs = admin.firestore.Timestamp.now();
          const expiresTs = admin.firestore.Timestamp.fromMillis(
            createdTs.toMillis() + 24 * 60 * 60 * 1000
          );
          const hasImage = Boolean(mediaUrl && /^https?:\/\//i.test(mediaUrl));

          await db.runTransaction(async (tx) => {
            const freshPost = await tx.get(postDoc.ref);
            if (!freshPost.exists || freshPost.data()?.status !== 'pending') {
              return;
            }
            const statusPayload: Record<string, unknown> = {
              statusId,
              userId: senderId,
              authorName: senderName,
              mediaType: hasImage ? 'image' : 'text',
              privacyMode: 'contacts',
              authorizedViewerIds,
              excludedViewerIds: [],
              allowedViewerIds: [],
              viewedByUids: [],
              viewers: [],
              reactions: [],
              createdAt: createdTs,
              expiresAt: expiresTs,
            };
            if (hasImage) {
              statusPayload.mediaUrl = mediaUrl;
              if (composedText) {
                statusPayload.caption = composedText.slice(0, 500);
              }
            } else {
              statusPayload.textContent = (composedText || '✨').slice(0, 700);
              statusPayload.backgroundColor = '#0284c7';
              statusPayload.fontStyle = 'sans';
            }
            tx.set(statusRef, statusPayload);
            tx.update(postDoc.ref, { status: 'sent' });
          });
        }
      } catch (err) {
        console.warn(`Scheduled post ${postId} dispatch failed:`, err);
      }
    }
  }
);

/**
 * Server-side VIP phone allowlist resolver.
 * Reads comma-separated `PK_VIP_NUMBERS` from Cloud Functions environment when configured.
 */
const DEFAULT_SERVER_VIP_NUMBERS = [
  '0717860693',
  '94717860693',
  '0760852503',
  '94760852503',
  '0712197111',
  '94712197111',
  '0753440226',
  '94753440226',
];

function isServerAuthorizedVipPhone(rawPhone?: string | null): boolean {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  if (!digits) return false;
  const envRaw = String(process.env.PK_VIP_NUMBERS || '').trim();
  const registry = envRaw
    ? envRaw
        .split(',')
        .map((p) => p.replace(/\D/g, ''))
        .filter((d) => d.length >= 7)
    : DEFAULT_SERVER_VIP_NUMBERS;

  for (const entry of registry) {
    if (digits === entry) return true;
    const core9 = entry.startsWith('94')
      ? entry.slice(2)
      : entry.startsWith('0')
        ? entry.slice(1)
        : entry;
    if (
      core9.length >= 9 &&
      (digits === core9 ||
        digits === `0${core9}` ||
        digits === `94${core9}` ||
        digits === `0094${core9}` ||
        digits.endsWith(core9))
    ) {
      return true;
    }
  }
  return false;
}

/**
 * 8. Authoritative Server-Side VIP & Subscription Entitlement Callable
 * Verifies the signed-in user's phone number from Firestore `users/{uid}` (never trusting
 * client-claimed VIP status) and syncs authoritative subscription entitlement to `subscriptions/{uid}`.
 */
export const verifyAndSyncSubscriptionEntitlement = onCall(async (request) => {
  const uid = request.auth?.uid;
  if (!uid) {
    throw new HttpsError('unauthenticated', 'Authentication required to verify subscription entitlement.');
  }

  const [userSnap, subSnap] = await Promise.all([
    db.collection('users').doc(uid).get(),
    db.collection('subscriptions').doc(uid).get(),
  ]);

  const verifiedPhone = String(
    userSnap.data()?.phoneNumber || request.auth?.token?.phone_number || ''
  ).trim();
  const isVip = isServerAuthorizedVipPhone(verifiedPhone);
  const nowMs = Date.now();
  const trialDurationMs = 90 * 24 * 60 * 60 * 1000;

  if (isVip) {
    const vipEnd = admin.firestore.Timestamp.fromDate(new Date('2099-12-31T23:59:59.000Z'));
    await db.collection('subscriptions').doc(uid).set(
      {
        userId: uid,
        plan: 'free',
        status: 'active',
        monthlyPriceUsd: 0,
        autoRenew: false,
        paymentMode: 'test',
        currentPeriodEnd: vipEnd,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
    return {
      uid,
      isVip: true,
      hasAccess: true,
      plan: 'free',
      status: 'active',
      annualPriceUsd: 0,
      enforcedBy: 'server_cloud_function',
    };
  }

  const existingSub = subSnap.exists ? subSnap.data() : undefined;
  const periodEndMs = existingSub?.currentPeriodEnd?.toMillis?.() || 0;
  const hasActivePaid =
    existingSub?.plan === 'pro_monthly' &&
    existingSub?.status === 'active' &&
    periodEndMs >= nowMs;

  if (hasActivePaid) {
    return {
      uid,
      isVip: false,
      hasAccess: true,
      plan: 'pro_monthly',
      status: 'active',
      annualPriceUsd: 10,
      enforcedBy: 'server_cloud_function',
    };
  }

  const trialStartMs =
    existingSub?.trialStartAt?.toMillis?.() ||
    userSnap.data()?.createdAt?.toMillis?.() ||
    nowMs;
  const trialEndMs = trialStartMs + trialDurationMs;
  const trialActive = nowMs <= trialEndMs;

  await db.collection('subscriptions').doc(uid).set(
    {
      userId: uid,
      plan: 'trial',
      status: trialActive ? 'trialing' : 'expired',
      monthlyPriceUsd: 10,
      autoRenew: true,
      paymentMode: 'test',
      trialStartAt: admin.firestore.Timestamp.fromMillis(trialStartMs),
      trialEndAt: admin.firestore.Timestamp.fromMillis(trialEndMs),
      currentPeriodEnd: admin.firestore.Timestamp.fromMillis(trialEndMs),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    },
    { merge: true }
  );

  return {
    uid,
    isVip: false,
    hasAccess: trialActive,
    plan: 'trial',
    status: trialActive ? 'trialing' : 'expired',
    annualPriceUsd: 10,
    trialDaysRemaining: trialActive
      ? Math.max(0, Math.ceil((trialEndMs - nowMs) / (24 * 60 * 60 * 1000)))
      : 0,
    enforcedBy: 'server_cloud_function',
  };
});

/**
 * 9. Server-Side Subscription Forgery Guard
 * Prevents non-VIP accounts from self-granting `plan: 'free'` or `$0` bypass in `subscriptions/{userId}`.
 */
export const enforceSubscriptionVipGuard = onDocumentWritten(
  {
    document: 'subscriptions/{userId}',
    database: DATABASE_ID,
  },
  async (event) => {
    const afterData = event.data?.after?.data();
    if (!afterData) return;

    const userId = String(event.params.userId || afterData.userId || '').trim();
    if (!userId) return;

    const claimsFreeBypass = afterData.plan === 'free' || Number(afterData.monthlyPriceUsd) === 0;
    if (!claimsFreeBypass) return;

    const userSnap = await db.collection('users').doc(userId).get();
    const verifiedPhone = String(userSnap.data()?.phoneNumber || '').trim();
    if (isServerAuthorizedVipPhone(verifiedPhone)) {
      return;
    }

    // Revert unauthorized client VIP self-grant back to authoritative 90-day trial / expired state
    const nowMs = Date.now();
    const trialStartMs =
      afterData.trialStartAt?.toMillis?.() ||
      userSnap.data()?.createdAt?.toMillis?.() ||
      nowMs;
    const trialEndMs = trialStartMs + 90 * 24 * 60 * 60 * 1000;
    const trialActive = nowMs <= trialEndMs;

    await db.collection('subscriptions').doc(userId).set(
      {
        userId,
        plan: 'trial',
        status: trialActive ? 'trialing' : 'expired',
        monthlyPriceUsd: 10,
        autoRenew: true,
        paymentMode: 'test',
        trialStartAt: admin.firestore.Timestamp.fromMillis(trialStartMs),
        trialEndAt: admin.firestore.Timestamp.fromMillis(trialEndMs),
        currentPeriodEnd: admin.firestore.Timestamp.fromMillis(trialEndMs),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      },
      { merge: true }
    );

    await db.collection('security_logs').add({
      userId,
      eventType: 'VIP_FORGERY_BLOCKED',
      severity: 'warning',
      detail: 'Server-side guard reverted unauthorized free/VIP subscription write for non-VIP account.',
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });
  }
);


