import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  randomUUID,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";

const ALGO = "aes-256-gcm";

let cachedKey: Buffer | null = null;

export async function vaultKey(): Promise<Buffer> {
  if (cachedKey) return cachedKey;
  const fromEnv = process.env.VAULT_MASTER_KEY;
  if (fromEnv && fromEnv.length >= 16) {
    cachedKey = createHash("sha256").update(fromEnv).digest();
    return cachedKey;
  }
  const dir = process.env.PGLITE_DIR ?? path.join(process.cwd(), ".data");
  const file = path.join(dir, "vault.key");
  try {
    const raw = await fs.readFile(file, "utf8");
    cachedKey = Buffer.from(raw.trim(), "hex");
    if (cachedKey.length === 32) return cachedKey;
  } catch {
    // fall through and create a local development key
  }
  await fs.mkdir(dir, { recursive: true });
  const fresh = randomBytes(32);
  await fs.writeFile(file, fresh.toString("hex"), { mode: 0o600 });
  cachedKey = fresh;
  return cachedKey;
}

export interface SealedKey {
  ciphertext: string;
  iv: string;
  tag: string;
  last4: string;
  fingerprint: string;
}

export async function sealSecret(plaintext: string): Promise<SealedKey> {
  const key = await vaultKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGO, key, iv);
  const enc = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return {
    ciphertext: enc.toString("base64"),
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    last4: plaintext.slice(-4),
    fingerprint: createHash("sha256").update(plaintext).digest("hex").slice(0, 16),
  };
}

export async function openSecret(sealed: { ciphertext: string; iv: string; tag: string }): Promise<string> {
  const key = await vaultKey();
  const decipher = createDecipheriv(ALGO, key, Buffer.from(sealed.iv, "base64"));
  decipher.setAuthTag(Buffer.from(sealed.tag, "base64"));
  const dec = Buffer.concat([decipher.update(Buffer.from(sealed.ciphertext, "base64")), decipher.final()]);
  return dec.toString("utf8");
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const derived = scryptSync(password, salt, 64).toString("hex");
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [scheme, salt, digest] = stored.split("$");
  if (scheme !== "scrypt" || !salt || !digest) return false;
  const derived = scryptSync(password, salt, 64);
  const expected = Buffer.from(digest, "hex");
  if (expected.length !== derived.length) return false;
  return timingSafeEqual(derived, expected);
}

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

export function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function newId(): string {
  return randomUUID();
}