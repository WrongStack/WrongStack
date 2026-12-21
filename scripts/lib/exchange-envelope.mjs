// An administrator authorizes a fixed membership epoch out of band. Local
// scheduling consent and the canonical checkout are NOT supplied by Git.
import {
  createCipheriv,
  createDecipheriv,
  createPrivateKey,
  createPublicKey,
  hkdfSync,
  randomBytes,
  sign,
  verify,
} from 'node:crypto';
import * as fs from 'node:fs';
import path from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { domains, limit, requireSafe } from './exchange-data.mjs';
import { oid } from './exchange-github.mjs';
import { digest } from './project-snapshot.mjs';

const positive = (n) => Number.isSafeInteger(n) && n > 0;
const id = (s) => typeof s === 'string' && /^[a-f0-9]{32}$/.test(s);
const encoded = (value) => Buffer.from(JSON.stringify(value));
function publicKey(value) {
  const key = createPublicKey({ format: 'der', type: 'spki', key: Buffer.from(value, 'base64') });
  requireSafe(
    key.asymmetricKeyType === 'ed25519' &&
      key.export({ type: 'spki', format: 'der' }).toString('base64') === value,
    'Invalid device public key',
  );
  return key;
}
function privateKey(value) {
  requireSafe(value, 'Missing signing key from vault');
  const key = createPrivateKey({ format: 'der', type: 'pkcs8', key: Buffer.from(value, 'base64') });
  requireSafe(key.asymmetricKeyType === 'ed25519', 'Expected an Ed25519 signing key');
  return key;
}
export function bindingFor(root, authorize = false) {
  const file = process.env.WRONGSTACK_EXCHANGE;
  requireSafe(
    file && path.isAbsolute(file),
    'Set WRONGSTACK_EXCHANGE to an absolute, trusted binding outside the project',
  );
  const stat = fs.lstatSync(file);
  const relative = path.relative(fs.realpathSync.native(root), fs.realpathSync.native(file));
  requireSafe(
    stat.isFile() &&
      stat.nlink === 1 &&
      stat.size <= 65536 &&
      (path.isAbsolute(relative) || relative.startsWith(`..${path.sep}`)) &&
      (process.platform === 'win32' || (stat.uid === process.getuid() && !(stat.mode & 0o077))),
    'Unsafe exchange binding',
  );
  const binding = JSON.parse(fs.readFileSync(file, 'utf8'));
  const { policy: p, admin, signature, replicaId, accountId } = binding;
  requireSafe(
    p.version === 1 &&
      /^proj_[0-7][0-9A-HJKMNP-TV-Z]{25}$/.test(p.projectId) &&
      id(p.channel) &&
      positive(p.epoch) &&
      oid(p.base) &&
      positive(p.repositoryId) &&
      /^[a-z0-9-]+\/[a-z0-9_-][a-z0-9_.-]*$/i.test(p.repository) &&
      /^[a-f0-9]{64}$/.test(p.keyHash),
    'Invalid project exchange policy',
  );
  requireSafe(
    Array.isArray(p.domains) &&
      p.domains.length > 0 &&
      new Set(p.domains).size === p.domains.length &&
      p.domains.every((d) => domains.includes(d)),
    'Invalid exchange domains',
  );
  const members = Object.entries(p.devices);
  requireSafe(
    members.length > 0 &&
      members.length <= 32 &&
      new Set(members.map(([, d]) => d.publicKey)).size === members.length,
    'Invalid membership',
  );
  const keys = new Map();
  for (const [device, d] of members) {
    requireSafe(
      id(device) && positive(d.accountId) && d.publicKey !== admin,
      'Invalid or repeated device',
    );
    keys.set(device, publicKey(d.publicKey));
  }
  const message = encoded(['wrongstack-exchange-policy-v1', p]);
  const authority = publicKey(admin);
  const proof = authorize
    ? sign(null, message, privateKey(process.env.WRONGSTACK_EXCHANGE_ADMIN)).toString('base64')
    : signature;
  requireSafe(
    proof && verify(null, message, authority, Buffer.from(proof, 'base64')),
    'Unverified exchange membership',
  );
  if (authorize) return { signature: proof };
  requireSafe(
    binding.enabled === true &&
      binding.root === root &&
      keys.has(replicaId) &&
      p.devices[replicaId].accountId === accountId &&
      oid(binding.trustedHead),
    'Binding not enabled for this root, replica and account',
  );
  const channel = digest(message);
  return {
    ...binding,
    file,
    keys,
    channel,
    scope: digest(encoded([channel, admin, root, replicaId, accountId, binding.trustedHead])),
  };
}

export function envelope(binding) {
  const { WRONGSTACK_EXCHANGE_KEY: hex, WRONGSTACK_EXCHANGE_SIGNING: device } = process.env;
  requireSafe(hex && /^[a-f0-9]{64}$/i.test(hex), 'Missing exchange key from vault');
  const master = Buffer.from(hex, 'hex');
  requireSafe(digest(master) === binding.policy.keyHash, 'Exchange key mismatch');
  const signing = privateKey(device);
  const own = binding.keys.get(binding.replicaId);
  requireSafe(createPublicKey(signing).equals(own), 'Device key mismatch');
  // Distinct HKDF contexts for local state and each signed Git packet. The
  // parent and random Git object name are authenticated, not trusted fields.
  function seal(label, data) {
    const salt = randomBytes(32);
    const aad = encoded(label);
    const key = hkdfSync('sha256', master, salt, aad, 32);
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(aad);
    const plain = encoded(data);
    requireSafe(plain.length <= limit + 65536, 'Payload exceeds exchange limit');
    const bytes = Buffer.concat([
      salt,
      iv,
      cipher.update(gzipSync(plain)),
      cipher.final(),
      cipher.getAuthTag(),
    ]);
    return Buffer.concat([sign(null, Buffer.concat([aad, bytes]), signing), bytes]);
  }
  function open(label, bytes, keys) {
    const aad = encoded(label);
    const body = bytes.subarray(64);
    const signed = Buffer.concat([aad, body]);
    const signer = [...keys].find(([, key]) => verify(null, signed, key, bytes.subarray(0, 64)));
    requireSafe(signer, 'Untrusted signature or history');
    const key = hkdfSync('sha256', master, body.subarray(0, 32), aad, 32);
    const cipher = createDecipheriv('aes-256-gcm', key, body.subarray(32, 44));
    cipher.setAAD(aad);
    cipher.setAuthTag(body.subarray(-16));
    const compressed = Buffer.concat([cipher.update(body.subarray(44, -16)), cipher.final()]);
    const data = JSON.parse(
      gunzipSync(compressed, { maxOutputLength: limit + 65536 }).toString('utf8'),
    );
    requireSafe(
      data.version === 1 && data.replicaId === signer[0],
      'Invalid exchange version or signer',
    );
    return data;
  }
  const self = new Map([[binding.replicaId, own]]);
  const local = ['local-v1', binding.scope];
  const label = (parent, name) => ['exchange-v1', binding.channel, parent, name];
  return {
    save: (data) => seal(local, data),
    load: (bytes) => open(local, bytes, self),
    pack: (parent, name, data) => seal(label(parent, name), data),
    unpack: (parent, name, bytes) => open(label(parent, name), bytes, binding.keys),
  };
}
