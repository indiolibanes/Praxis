// R2 stand-in for the synthetic middleware and browser tests.
export function resumeBucket() {
  const files = new Map();
  return {
    async head(key) { return files.get(key); },
    async get(key) { return files.get(key); },
    async put(key, bytes, metadata) {
      const file = { ...metadata, body: bytes.slice(), size: bytes.byteLength };
      files.set(key, file);
      return file;
    },
    async delete(key) { files.delete(key); },
  };
}
