import type { NativeConnection } from './client';
// Pairing lives only in this page's memory. Saved plans contain no connector credentials.
let paired: { connection: NativeConnection; documentId: string; levelId?: string; lastHash?: string } | null = null;
export function nativeSession() { return paired; }
export function rememberNativeSession(next: NonNullable<typeof paired>) { paired = next; }
export function disconnectNative() { paired = null; }
