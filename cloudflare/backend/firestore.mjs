// Firestore REST transport: no gRPC, filesystem or Firebase Admin runtime.
import { randomUUID } from 'node:crypto';
import { serverError } from './bridge.mjs';
export class Timestamp {
  constructor(seconds, nanoseconds) {
    if (!Number.isInteger(seconds) || seconds < -62135596800 || seconds > 253402300799 || !Number.isInteger(nanoseconds) || nanoseconds < 0 || nanoseconds >= 1e9) throw serverError(400, 'Mốc thời gian không hợp lệ.');
    this.seconds = seconds; this.nanoseconds = nanoseconds;
  }
  toMillis() { return this.seconds * 1000 + this.nanoseconds / 1e6; }
  toDate() { return new Date(this.toMillis()); }
  static fromMillis(value) { const seconds = Math.floor(value / 1000); return new Timestamp(seconds, Math.round((value - seconds * 1000) * 1e6)); }
}
export class GeoPoint { constructor(latitude, longitude) { if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) throw serverError(400, 'Tọa độ không hợp lệ.'); this.latitude = latitude; this.longitude = longitude; } }
export class FieldPath { constructor(...segments) { this.segments = segments; } static documentId() { return '__name__'; } }
export class FieldValue { static delete() { return new FieldValue(); } }
const quote = key => '`' + String(key).replaceAll('\\', '\\\\').replaceAll('`', '\\`') + '`';
const field = key => key === '__name__' ? key : (key instanceof FieldPath ? key.segments : String(key).split('.')).map(quote).join('.');
const pathParts = path => {
  if (typeof path !== 'string' || !path || path.split('/').some(item => !item || item === '.' || item === '..' || [...item].some(character => character.charCodeAt(0) < 32))) throw serverError(400, 'Đường dẫn dữ liệu không hợp lệ.');
  return path.split('/');
};
export class DocumentReference {
  constructor(store, path) { pathParts(path); this.store = store; this.path = path; this.id = path.split('/').at(-1); }
  get parent() { return this.store.collection(this.path.split('/').slice(0, -1).join('/')); }
  collection(name) { return this.store.collection(`${this.path}/${name}`); }
  get() { return this.store._get(this); }
  set(value, options) { return this.store._commit([this.store._write(this, value, options)]); }
  create(value) { return this.store._commit([this.store._write(this, value, undefined, 'create')]); }
  update(...args) { return this.store._commit([this.store._update(this, args)]); }
  delete() { return this.store._commit([{ delete: this.store._name(this.path) }]); }
}
export function encodeValue(value, store) {
  if (value === null) return { nullValue: null };
  if (typeof value === 'string') return { stringValue: value };
  if (typeof value === 'boolean') return { booleanValue: value };
  if (typeof value === 'number') return Number.isSafeInteger(value) ? { integerValue: String(value) } : { doubleValue: Number.isFinite(value) ? value : String(value) };
  if (value instanceof Date) return { timestampValue: value.toISOString() };
  if (value instanceof Timestamp) return { timestampValue: new Date(value.seconds * 1000).toISOString().replace(/\.\d{3}Z$/, `.${String(value.nanoseconds).padStart(9, '0')}Z`) };
  if (value instanceof GeoPoint) return { geoPointValue: { latitude: value.latitude, longitude: value.longitude } };
  if (value instanceof DocumentReference) return { referenceValue: store._name(value.path) };
  if (value instanceof Uint8Array) return { bytesValue: Buffer.from(value).toString('base64') };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(item => encodeValue(item === undefined ? null : item, store)) } };
  if (value && typeof value === 'object' && [Object.prototype, null].includes(Object.getPrototypeOf(value))) return { mapValue: { fields: Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined).map(([key, item]) => [key, encodeValue(item, store)])) } };
  throw serverError(400, 'Kiểu dữ liệu Firestore không được hỗ trợ.');
}
export function decodeValue(value, store) {
  if ('nullValue' in value) return null;
  if ('stringValue' in value) return value.stringValue;
  if ('booleanValue' in value) return value.booleanValue;
  if ('integerValue' in value) { const number = Number(value.integerValue); if (!Number.isSafeInteger(number)) throw serverError(413, 'Số nguyên dữ liệu vượt độ chính xác hỗ trợ.'); return number; }
  if ('doubleValue' in value) return Number(value.doubleValue);
  if ('timestampValue' in value) { const date = Date.parse(value.timestampValue); const nanos = Number((value.timestampValue.match(/\.(\d+)/)?.[1] || '').padEnd(9, '0')); return new Timestamp(Math.floor(date / 1000), nanos); }
  if ('geoPointValue' in value) return new GeoPoint(value.geoPointValue.latitude, value.geoPointValue.longitude);
  if ('bytesValue' in value) return Buffer.from(value.bytesValue, 'base64');
  if ('referenceValue' in value) { const prefix = store._name(''); if (!value.referenceValue.startsWith(prefix)) throw serverError(400, 'Tham chiếu sang ứng dụng khác không được hỗ trợ.'); return store.doc(value.referenceValue.slice(prefix.length)); }
  if ('arrayValue' in value) return (value.arrayValue.values || []).map(item => decodeValue(item, store));
  if ('mapValue' in value) return Object.fromEntries(Object.entries(value.mapValue.fields || {}).map(([key, item]) => [key, decodeValue(item, store)]));
  throw serverError(400, 'Giá trị Firestore không được hỗ trợ.');
}
const leaves = (value, prefix = []) => Object.entries(value).flatMap(([key, item]) => {
  const parts = [...prefix, key];
  return item && Object.getPrototypeOf(item) === Object.prototype && Object.keys(item).length ? leaves(item, parts) : [parts.map(quote).join('.')];
});
const stripDeleted = value => value instanceof FieldValue ? undefined
  : value && Object.getPrototypeOf(value) === Object.prototype ? Object.fromEntries(Object.entries(value).filter(([, item]) => !(item instanceof FieldValue)).map(([key, item]) => [key, stripDeleted(item)])) : value;
export function createRestFirestore(google) {
  const project = google.credentials().project_id;
  const root = `projects/${project}/databases/(default)/documents`;
  const url = name => `https://firestore.googleapis.com/v1/${name}`;
  const snapshot = (ref, row) => ({ id: ref.id, ref, exists: Boolean(row), updateTime: row?.updateTime, data: () => row ? Object.fromEntries(Object.entries(row.fields || {}).map(([key, item]) => [key, decodeValue(item, store)])) : undefined });
  const request = (name, body) => google.request(url(name), { method: 'POST', body: JSON.stringify(body) });
  const store = {
    _name: path => `${root}/${path}`,
    doc(path) { if (pathParts(path).length % 2) throw serverError(400, 'Cần đường dẫn tài liệu.'); return new DocumentReference(store, path); },
    collection(path, filters = [], orders = [], maximum, cursor) {
      const parts = pathParts(path); if (parts.length % 2 !== 1) throw serverError(400, 'Cần đường dẫn danh mục.');
      const ref = { path, _query: true, filters, orders, maximum, cursor,
        doc: id => store.doc(`${path}/${id || randomUUID().replaceAll('-', '')}`),
        where: (key, op, value) => store.collection(path, [...filters, { key, op, value }], orders, maximum, cursor),
        orderBy: (key, direction = 'asc') => store.collection(path, filters, [...orders, { key, direction }], maximum, cursor),
        limit: value => { if (!Number.isSafeInteger(value) || value < 1 || value > 20001) throw serverError(400, 'Giới hạn không hợp lệ.'); return store.collection(path, filters, orders, value, cursor); },
        startAfter: value => store.collection(path, filters, orders, maximum, value),
        get: () => store._get(ref),
        async add(value) { const doc = ref.doc(); await doc.create(value); return doc; }
      };
      return ref;
    },
    async _get(ref, transaction) {
      if (!ref._query) {
        try { return snapshot(ref, await google.request(url(store._name(ref.path)) + (transaction ? `?transaction=${encodeURIComponent(transaction)}` : ''))); }
        catch (error) { if (error.code === 5) return snapshot(ref); throw error; }
      }
      const parts = ref.path.split('/'), collectionId = parts.pop();
      const conditions = ref.filters.map(({ key, op, value }) => {
        const ops = { '==': 'EQUAL', '!=': 'NOT_EQUAL', '<': 'LESS_THAN', '<=': 'LESS_THAN_OR_EQUAL', '>': 'GREATER_THAN', '>=': 'GREATER_THAN_OR_EQUAL', in: 'IN', 'not-in': 'NOT_IN', 'array-contains': 'ARRAY_CONTAINS', 'array-contains-any': 'ARRAY_CONTAINS_ANY' };
        if (!Object.hasOwn(ops, op)) throw serverError(400, 'Điều kiện truy vấn không được hỗ trợ.');
        if (key === '__name__') value = Array.isArray(value) ? value.map(id => store.doc(`${ref.path}/${id}`)) : store.doc(`${ref.path}/${value}`);
        return { fieldFilter: { field: { fieldPath: field(key) }, op: ops[op], value: encodeValue(value, store) } };
      });
      const orders = [...ref.orders], direction = orders.at(-1)?.direction || 'asc';
      const orderedFields = new Set(orders.map(({ key }) => field(key)));
      const inequalities = new Map(ref.filters.filter(({ op }) => ['!=', '<', '<=', '>', '>=', 'not-in'].includes(op)).map(({ key }) => [field(key), key]));
      const missing = [...inequalities.keys()].filter(key => key !== '__name__' && !orderedFields.has(key)).sort();
      if (missing.length && orderedFields.has('__name__')) throw serverError(400, 'Cần sắp xếp trường lọc khoảng trước mã tài liệu.');
      for (const key of missing) orders.push({ key: inequalities.get(key), direction });
      if (!orderedFields.has('__name__')) orders.push({ key: '__name__', direction });
      const query = { from: [{ collectionId }], orderBy: orders.map(({ key, direction }) => ({ field: { fieldPath: field(key) }, direction: direction === 'desc' ? 'DESCENDING' : 'ASCENDING' })), limit: ref.maximum || 20001 };
      if (conditions.length) query.where = conditions.length === 1 ? conditions[0] : { compositeFilter: { op: 'AND', filters: conditions } };
      if (ref.cursor !== undefined) {
        const values = orders.map(({ key }) => key === '__name__' ? store.doc(`${ref.path}/${typeof ref.cursor === 'string' ? ref.cursor : ref.cursor.id}`)
          : (key instanceof FieldPath ? key.segments : String(key).split('.')).reduce((value, segment) => value?.[segment], ref.cursor.data()));
        query.startAt = { values: values.map(value => encodeValue(value, store)), before: false };
      }
      const rows = await request(`${root}${parts.length ? '/' + parts.join('/') : ''}:runQuery`, { structuredQuery: query, ...(transaction ? { transaction } : {}) });
      const docs = rows.filter(row => row.document).map(({ document }) => snapshot(store.doc(document.name.slice(root.length + 1)), document));
      if (!ref.maximum && docs.length >= 20001) throw serverError(413, 'Danh sách vượt giới hạn; cần chia trang.');
      return { docs, size: docs.length, empty: !docs.length };
    },
    _write(ref, value, options, mode) {
      let fields = value;
      if (mode === 'update') {
        fields = {};
        for (const [path, item] of Object.entries(value)) {
          const parts = path.split('.'); let target = fields;
          for (const key of parts.slice(0, -1)) { if (!Object.hasOwn(target, key)) Object.defineProperty(target, key, { value: {}, enumerable: true }); target = target[key]; }
          Object.defineProperty(target, parts.at(-1), { value: item, enumerable: true, configurable: true });
        }
      }
      const write = { update: { name: store._name(ref.path), fields: encodeValue(stripDeleted(fields), store).mapValue.fields } };
      if (options?.mergeFields) write.updateMask = { fieldPaths: options.mergeFields.map(field) };
      else if (mode === 'update') write.updateMask = { fieldPaths: Object.keys(value).map(field) };
      else if (options?.merge) write.updateMask = { fieldPaths: leaves(fields) };
      if (mode === 'create' || mode === 'update') write.currentDocument = { exists: mode === 'update' };
      return write;
    },
    _update(ref, args) {
      if (args.length === 1) return store._write(ref, args[0], undefined, 'update');
      if (!args.length || args.length % 2) throw serverError(400, 'Thiếu cặp trường và giá trị cập nhật.');
      const fields = {}, masks = [];
      for (let index = 0; index < args.length; index += 2) {
        const key = args[index], parts = key instanceof FieldPath ? key.segments : String(key).split('.');
        let target = fields;
        for (const part of parts.slice(0, -1)) { if (!Object.hasOwn(target, part)) Object.defineProperty(target, part, { value: {}, enumerable: true }); target = target[part]; }
        Object.defineProperty(target, parts.at(-1), { value: args[index + 1], enumerable: true, configurable: true });
        masks.push(field(key));
      }
      return { update: { name: store._name(ref.path), fields: encodeValue(stripDeleted(fields), store).mapValue.fields }, updateMask: { fieldPaths: masks }, currentDocument: { exists: true } };
    },
    _commit: writes => request(`${root}:commit`, { writes }),
    async runTransaction(callback) {
      for (let attempt = 0; attempt < 5; attempt++) {
        const { transaction } = await request(`${root}:beginTransaction`, { options: { readWrite: {} } });
        const writes = [], checks = [];
        const tx = {
          get: ref => { if (writes.length) throw serverError(400, 'Giao dịch phải đọc trước khi ghi.'); return store._get(ref, transaction); },
          set(ref, value, options) { writes.push(store._write(ref, value, options)); return tx; },
          update(ref, ...args) { writes.push(store._update(ref, args)); return tx; },
          create(ref, value) { writes.push(store._write(ref, value, undefined, 'create')); return tx; },
          delete(ref) { writes.push({ delete: store._name(ref.path) }); return tx; },
          beforeCommit: check => checks.push(check)
        };
        try {
          const result = await callback(tx);
          for (const check of checks) await check();
          await request(`${root}:commit`, { transaction, writes });
          return result;
        } catch (error) {
          await request(`${root}:rollback`, { transaction }).catch(() => {});
          if (error.code !== 10 || attempt === 4) throw error;
        }
      }
    }
  };
  return store;
}
