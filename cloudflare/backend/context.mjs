import { createGoogleClient } from './google.mjs';
import { createRestFirestore } from './firestore.mjs';
import { createDocumentStore } from '../document-store.mjs';
import { CORE_ROOT, CORE_COLLECTIONS } from '../core-domain.mjs';
import { serverError } from './bridge.mjs';
const clients = new WeakMap();
export function serverContext(env) {
  let google = clients.get(env);
  if (!google) { google = createGoogleClient(env); clients.set(env, google); }
  const legacy = createRestFirestore(google);
  const core = createDocumentStore(env.PROFILE_INTAKE, { root: CORE_ROOT, collections: CORE_COLLECTIONS });
  const corePath = path => path.startsWith(`${CORE_ROOT}/`) && CORE_COLLECTIONS.includes(path.slice(CORE_ROOT.length + 1).split('/')[0]);
  const denied = () => { throw serverError(423, 'Danh mục này đã chuyển sang Cloudflare. Dùng API core để cập nhật.'); };
  const store = {
    ...legacy,
    doc(path) {
      if (!corePath(path)) return legacy.doc(path);
      const ref = core.doc(path);
      return { ...ref, _core: true, set: denied, update: denied, create: denied, delete: denied };
    },
    collection(path) {
      if (!corePath(path)) return legacy.collection(path);
      const wrap = original => ({ ...original, _core: true,
        doc: id => store.doc(`${path}/${id}`),
        where: (...args) => wrap(original.where(...args)), orderBy: (...args) => wrap(original.orderBy(...args)),
        limit: (...args) => wrap(original.limit(...args)), startAfter: (...args) => wrap(original.startAfter(...args)), add: denied
      });
      return wrap(core.collection(path));
    },
    async runTransaction(callback) {
      return legacy.runTransaction(async transaction => {
        let coreRevision, written = false;
        const tx = { ...transaction,
          async get(ref) {
            if (written) throw serverError(400, 'Giao dịch phải đọc trước khi ghi.');
            if (!ref._core) return transaction.get(ref);
            const state = await env.PROFILE_INTAKE.prepare('SELECT revision,status FROM core_state WHERE id=1').first();
            if (state?.status !== 'ready') throw serverError(423, 'Hồ sơ Cloudflare đang khóa ghi.');
            if (coreRevision !== undefined && coreRevision !== state.revision) throw serverError(409, 'Hồ sơ vừa thay đổi. Tải lại để đối chiếu.');
            coreRevision = state.revision;
            return ref.get();
          }
        };
        for (const method of ['set', 'update', 'create', 'delete']) tx[method] = (ref, ...args) => { if (ref._core) return denied(); transaction[method](ref, ...args); written = true; return tx; };
        transaction.beforeCommit(async () => {
          if (coreRevision === undefined) return;
          const state = await env.PROFILE_INTAKE.prepare('SELECT revision,status FROM core_state WHERE id=1').first();
          if (state?.status !== 'ready' || state.revision !== coreRevision) throw serverError(409, 'Hồ sơ hoặc cài đặt vừa thay đổi. Chưa ghi kết quả.');
        });
        return callback(tx);
      });
    }
  };
  return { store, auth: google.auth, appId: env.KHL_APP_ID || 'kho-hoc-lieu-chinh', env };
}
