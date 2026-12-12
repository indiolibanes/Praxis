import { generateKeyPairSync, sign } from 'node:crypto';

const encode = data => Buffer.from(JSON.stringify(data)).toString('base64url');

export function signedAccess({ issuer, audience }) {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'fixture', alg: 'RS256' };
  return {
    async fetchCerts(url) {
      if (url !== issuer + '/cdn-cgi/access/certs') throw new Error('External fetch disabled');
      return Response.json({ keys: [jwk] });
    },
    token(email, claims = {}) {
      const iat = Math.floor(Date.now() / 1000);
      const data = encode({ alg: 'RS256', kid: jwk.kid }) + '.' +
        encode({ iss: issuer, aud: [audience], iat, exp: iat + 120, sub: email, email, ...claims });
      return data + '.' + sign('sha256', Buffer.from(data), privateKey).toString('base64url');
    },
  };
}
