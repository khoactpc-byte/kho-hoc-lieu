import { connectLambda, getStore } from '@netlify/blobs';

// Site-scoped server storage, never a public asset store. Strong reads ensure
// that a signed-out device cannot resume from an edge-cached active record.
export function rememberedDevices(event) {
  if (event?.blobs) connectLambda(event);
  const store = getStore({ name: 'remembered-logins-v1', consistency: 'strong' });
  return {
    read: key => store.get(key, { type: 'json', consistency: 'strong' }),
    write: (key, value) => store.setJSON(key, value),
    revoke: key => store.delete(key)
  };
}
