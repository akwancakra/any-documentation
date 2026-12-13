import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

export function serverKeys(create = false): {active:string;keys:Keyring} {
  const envKeyring = process.env.AI_CREDENTIALS_KEYRING?.trim();
  if (envKeyring) {
    const parsed = JSON.parse(envKeyring) as { active?: string; keys?: Keyring };
    if (!parsed?.active || !parsed?.keys || typeof parsed.keys !== "object") {
      throw new Error("Invalid AI_CREDENTIALS_KEYRING format");
    }
    return { active: parsed.active, keys: parsed.keys };
  }
  const envKey = process.env.AI_CREDENTIALS_KEY?.trim();
  if (envKey) {
    return { active: "v1", keys: { v1: envKey } };
  }
  const dir = path.join(process.cwd(), ".local", "keys");
  const file = path.join(dir, "credentials.json");
  if (create) {
    mkdirSync(dir, {recursive:true,mode:0o700});
    try {
      writeFileSync(file, JSON.stringify({active:"v1",keys:{v1:randomBytes(32).toString("base64")}}),
        {flag:"wx",mode:0o600});
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  }
  return JSON.parse(readFileSync(file,"utf8"));
}

type Target = { provider: string; endpoint: string };
type Keyring = Readonly<Record<string, string>>;

function material(target: Target, version: string, keys: Keyring) {
  if (!/^[\w-]{1,64}$/.test(version) || !Object.hasOwn(keys, version)) {
    throw new Error("Unknown AI encryption key version");
  }
  const key = Buffer.from(keys[version], "base64");
  if (key.length !== 32 || key.toString("base64") !== keys[version]) {
    throw new Error("Invalid AI encryption key");
  }
  const aad = Buffer.from(JSON.stringify(["ai-key", version, target.provider, target.endpoint]));
  return { key, aad };
}

export function sealKey(secret: string, target: Target, version: string, keys: Keyring) {
  const { key, aad } = material(target, version, keys);
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, nonce);
  cipher.setAAD(aad);
  const payload = Buffer.concat([nonce, cipher.update(secret, "utf8"), cipher.final(), cipher.getAuthTag()]);
  return `${version}.${payload.toString("base64")}`;
}

export function openKey(envelope: string, target: Target, keys: Keyring) {
  const [version, encoded] = envelope.split(".");
  const { key, aad } = material(target, version, keys);
  const payload = Buffer.from(encoded, "base64");
  if (payload.length < 28 || `${version}.${payload.toString("base64")}` !== envelope) {
    throw new Error("Invalid AI credential");
  }
  const decipher = createDecipheriv("aes-256-gcm", key, payload.subarray(0, 12));
  decipher.setAAD(aad);
  decipher.setAuthTag(payload.subarray(-16));
  return Buffer.concat([decipher.update(payload.subarray(12, -16)), decipher.final()]).toString("utf8");
}
