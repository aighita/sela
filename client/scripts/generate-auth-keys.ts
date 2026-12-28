import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

// Create keys once. Exclusive creation prevents accidental key rotation.
const destination = fileURLToPath(new URL("../.env.auth.generated", import.meta.url));
const pair = await crypto.subtle.generateKey({
  name: "RSASSA-PKCS1-v1_5", modulusLength: 2048,
  publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256",
}, true, ["sign", "verify"]);
const pkcs8 = await crypto.subtle.exportKey("pkcs8", pair.privateKey);
const encoded = Buffer.from(pkcs8).toString("base64");
const lines = encoded.match(/.{1,64}/g)!.join(" ");
const privateKey = `-----BEGIN PRIVATE KEY----- ${lines} -----END PRIVATE KEY-----`;
const publicKey = await crypto.subtle.exportKey("jwk", pair.publicKey);
const jwks = JSON.stringify({ keys: [{ ...publicKey, use: "sig", alg: "RS256" }] });
await writeFile(destination, `JWT_PRIVATE_KEY="${privateKey}"\nJWKS='${jwks}'\n`, { mode: 0o600, flag: "wx" });
console.log(`Auth keys written to ${destination}. Set JWT_PRIVATE_KEY and JWKS in the Convex dashboard.`);
