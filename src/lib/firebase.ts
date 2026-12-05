// Zero-Firebase compatibility shim — PK Chat runs exclusively on Supabase + localStorage.
// Zero Firebase SDK imports and zero Firebase network calls.

export const FIREBASE_RTDB_URL = '';
export const app = null;
export const firebaseProjectId = 'supabase-local';
export const db = null;
export const rtdb = null;
export const storage = null;

export interface LocalAuthUser {
  uid: string;
  email?: string | null;
  displayName?: string | null;
  phoneNumber: string | null;
  photoURL?: string | null;
  emailVerified?: boolean;
  isAnonymous?: boolean;
  tenantId?: string | null;
  providerData: Array<{ providerId?: string | null; email?: string | null }>;
  getIdToken: () => Promise<string>;
}

export type User = LocalAuthUser;

export interface ConfirmationResult {
  verificationId: string;
  confirm: (code: string) => Promise<{ user: { uid: string; phoneNumber: string } }>;
}

export const auth: { currentUser: LocalAuthUser | null } = {
  currentUser: null,
};

export const authPersistenceReady: Promise<void> = Promise.resolve();

export class GoogleAuthProvider {
  addScope(_scope: string): void {
    // no-op
  }
  setCustomParameters(_params: Record<string, string>): void {
    // no-op
  }
  static credentialFromResult(_result: unknown): { accessToken?: string } | null {
    return null;
  }
}

export class RecaptchaVerifier {
  constructor(_auth: unknown, _container: unknown, _params?: unknown) {
    // no-op
  }
  async render(): Promise<number> {
    return 0;
  }
  clear(): void {
    // no-op
  }
}

export const browserLocalPersistence = 'LOCAL';

export async function setPersistence(_auth: unknown, _persistence: unknown): Promise<void> {
  // no-op
}

export async function getRedirectResult(_auth: unknown): Promise<{ user: LocalAuthUser } | null> {
  return null;
}

export function onAuthStateChanged(
  _auth: unknown,
  callback: (user: LocalAuthUser | null) => void
): () => void {
  const timer = setTimeout(() => callback(null), 0);
  return () => clearTimeout(timer);
}

function createLocalStubUser(uid = 'pkchat_local_user', isAnonymous = true): LocalAuthUser {
  return {
    uid,
    phoneNumber: null,
    isAnonymous,
    providerData: [],
    getIdToken: async () => '',
  };
}

export async function signInAnonymously(_auth: unknown): Promise<{ user: LocalAuthUser }> {
  return { user: createLocalStubUser('pkchat_local_user', true) };
}

export async function signInWithPopup(_auth: unknown, _provider: unknown): Promise<{ user: LocalAuthUser }> {
  return { user: createLocalStubUser('pkchat_local_user', false) };
}

export async function signInWithRedirect(_auth: unknown, _provider: unknown): Promise<void> {
  // no-op
}

export async function signOut(_auth: unknown): Promise<void> {
  // no-op
}

export function createGoogleAuthProvider(_scopes: string[] = []): null {
  return null;
}

export const googleAuthProvider = null;

export class Timestamp {
  seconds: number;
  nanoseconds: number;

  constructor(seconds = Math.floor(Date.now() / 1000), nanoseconds = 0) {
    this.seconds = seconds;
    this.nanoseconds = nanoseconds;
  }

  toMillis(): number {
    return this.seconds * 1000 + Math.floor(this.nanoseconds / 1_000_000);
  }

  toDate(): Date {
    return new Date(this.toMillis());
  }

  static now(): Timestamp {
    const ms = Date.now();
    return new Timestamp(Math.floor(ms / 1000), (ms % 1000) * 1_000_000);
  }

  static fromMillis(ms: number): Timestamp {
    return new Timestamp(Math.floor(ms / 1000), (ms % 1000) * 1_000_000);
  }

  static fromDate(date: Date): Timestamp {
    return Timestamp.fromMillis(date.getTime());
  }
}

export interface InertDocRef {
  id: string;
  path: string;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export interface InertDocSnapshot<T = any> {
  id: string;
  ref: InertDocRef;
  exists: () => boolean;
  data: () => T;
  metadata: { fromCache: boolean };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export interface InertQuerySnapshot<T = any> {
  docs: Array<InertDocSnapshot<T>>;
  empty: boolean;
  size: number;
  metadata: { fromCache: boolean };
  forEach: (cb: (docSnap: InertDocSnapshot<T>) => void) => void;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  docChanges: () => Array<{ type: 'added' | 'modified' | 'removed'; doc: InertDocSnapshot<T> }>;
}

export function collection(_db: unknown, ...segments: string[]): InertDocRef {
  const path = segments.filter(Boolean).join('/');
  return { id: segments[segments.length - 1] || 'local', path };
}

export function doc(_dbOrCol: unknown, ...segments: string[]): InertDocRef {
  const path = segments.filter(Boolean).join('/');
  const last = segments[segments.length - 1] || `local_${Date.now()}`;
  return { id: last, path };
}

export function query(ref: unknown, ..._constraints: unknown[]): unknown {
  return ref;
}

export function where(_field: string, _op: string, _value: unknown): Record<string, unknown> {
  return {};
}

export function orderBy(_field: string, _dir?: string): Record<string, unknown> {
  return {};
}

export function limit(_n: number): Record<string, unknown> {
  return {};
}

export function serverTimestamp(): string {
  return new Date().toISOString();
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function getDoc<T = any>(
  ref: InertDocRef | unknown
): Promise<InertDocSnapshot<T>> {
  const docRef: InertDocRef = (ref as InertDocRef) || { id: '', path: '' };
  return {
    id: docRef.id || '',
    ref: docRef,
    exists: () => false,
    data: () => undefined as unknown as T,
    metadata: { fromCache: true },
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function getDocs<T = any>(
  _q: unknown
): Promise<InertQuerySnapshot<T>> {
  return {
    docs: [],
    empty: true,
    size: 0,
    metadata: { fromCache: true },
    forEach: () => {},
    docChanges: () => [],
  };
}

export async function setDoc(_ref: unknown, _data: unknown, _options?: unknown): Promise<void> {
  // no-op (Supabase + localStorage handles persistence)
}

export async function updateDoc(_ref: unknown, _data: unknown): Promise<void> {
  // no-op (Supabase + localStorage handles persistence)
}

export async function deleteDoc(_ref: unknown): Promise<void> {
  // no-op
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export interface InertSnapshot<T = any> extends InertDocSnapshot<T>, InertQuerySnapshot<T> {}

export function onSnapshot(
  _ref: unknown,
  _onNextOrOptions?: ((snap: InertSnapshot) => void) | Record<string, unknown>,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  _onNextOrError?: ((arg: any) => void) | undefined,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  _onError?: ((err: any) => void) | undefined
): () => void {
  // Zero-Firebase no-op listener
  return () => {};
}

export function writeBatch(_db: unknown): {
  set: (_ref: unknown, _data: unknown, _options?: unknown) => void;
  update: (_ref: unknown, _data: unknown) => void;
  delete: (_ref: unknown) => void;
  commit: () => Promise<void>;
} {
  return {
    set: () => {},
    update: () => {},
    delete: () => {},
    commit: async () => {},
  };
}

export async function runTransaction<T>(
  _db: unknown,
  updateFunction: (tx: {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    get: <D = any>(ref: unknown) => Promise<InertDocSnapshot<D>>;
    set: (_ref: unknown, _data: unknown, _options?: unknown) => void;
    update: (_ref: unknown, _data: unknown) => void;
    delete: (_ref: unknown) => void;
  }) => Promise<T>
): Promise<T> {
  return updateFunction({
    get: async (ref) => getDoc(ref),
    set: () => {},
    update: () => {},
    delete: () => {},
  });
}

export {
  loginWithFirebasePhoneOrEmail,
  type FirebaseLoginRequest,
  type FirebaseLoginResult,
} from './pkExperienceController';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function buildFirestoreErrorInfo(
  error: unknown,
  operationType: OperationType,
  path: string | null
): FirestoreErrorInfo {
  return {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid || null,
      email: auth.currentUser?.email || null,
      emailVerified: auth.currentUser?.emailVerified ?? null,
      isAnonymous: auth.currentUser?.isAnonymous ?? null,
      tenantId: auth.currentUser?.tenantId ?? null,
      providerInfo: [],
    },
    operationType,
    path,
  };
}

export function isTransientFirestoreError(error: unknown): boolean {
  const code = (error as { code?: string })?.code || '';
  const msg = (error instanceof Error ? error.message : String(error)).toLowerCase();
  return (
    code === 'unavailable' ||
    code === 'deadline-exceeded' ||
    code === 'aborted' ||
    code === 'cancelled' ||
    msg.includes('offline') ||
    msg.includes('network') ||
    msg.includes('timed out')
  );
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo = buildFirestoreErrorInfo(error, operationType, path);
  throw new Error(JSON.stringify(errInfo));
}

export async function testFirestoreConnection(): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return false;
  }
  return true;
}
