// D1 document compatibility is private to the server. The browser cannot choose
// SQL or bypass action policies. A global revision guards every multi-read commit.
import {getStudentSchoolCode,normalizeSchoolClassName} from '../src/utils/schoolClasses.js';
const fail = (ok, message, status = 400) => { if (!ok) throw Object.assign(new Error(message), { status }); };
const snapshot = (row, ref) => ({ id: ref.id, ref, exists: Boolean(row), data: () => row ? JSON.parse(row.body) : undefined });
const identifier = value => typeof value === 'string' && value.length > 0 && value.length <= 1500 && !value.includes('/') && !['.', '..', '__proto__', 'constructor', 'prototype'].includes(value);
const columns = { schoolYear: 'school_year', schoolCode: 'school_code', className: 'class_name', studentId: 'student_id', accessCode: 'access_code', grade:"COALESCE(NULLIF(CAST(json_extract(body,'$.grade') AS TEXT),''),rtrim(class_name,'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz- '))" };
const clone = value => structuredClone(value);
const plain = value => value && typeof value==='object' && !Array.isArray(value);
function mergeMap(target,patch){
  for(const [key,value] of Object.entries(patch)){
    if(plain(value) && Object.keys(value).length && !Object.hasOwn(value,'__cloudTransform'))target[key]=mergeMap(plain(target[key])?{...target[key]}:{},value);
    else target[key]=clone(value);
  }
  return target;
}
function transforms(value,previous,now){
  if(plain(value) && value.__cloudTransform){
    if(value.__cloudTransform==='timestamp')return now();
    if(value.__cloudTransform==='increment' && Number.isFinite(value.by))return Number(previous || 0)+value.by;
    if(value.__cloudTransform==='delete')return undefined;
    throw new Error('Unsupported field transform.');
  }
  if(Array.isArray(value))return value.map((item,index)=>transforms(item,previous?.[index],now));
  if(plain(value))return Object.fromEntries(Object.entries(value).map(([key,item])=>[key,transforms(item,previous?.[key],now)]).filter(([,item])=>item!==undefined));
  return value;
}

export function createDocumentStore(db, { root, collections, actorId = 'cloudflare', now = Date.now, requireReady = true }) {
  const names = new Set(collections);
  const parse = path => {
    fail(typeof path === 'string' && path.startsWith(`${root}/`), 'Đường dẫn dữ liệu không hợp lệ.');
    const parts = path.slice(root.length + 1).split('/');
    fail(parts.length <= 2 && names.has(parts[0]) && (parts.length === 1 || identifier(parts[1])), 'Danh mục dữ liệu không được phép.');
    return parts;
  };
  const doc = path => {
    const [name, id] = parse(path); fail(identifier(id), 'Mã dữ liệu không hợp lệ.');
    const ref = { path, id, name, get: async () => snapshot(await db.prepare('SELECT body FROM core_documents WHERE collection_name=? AND id=?').bind(name, id).first(), ref) };
    return ref;
  };
  const collection = (path, filters = [], maximum = 20001, after = '') => {
    const [name, id] = parse(path); fail(!id, 'Danh mục không hợp lệ.');
    const ref = { path, name, doc: id => doc(`${path}/${id}`),
      where: (field, op, value) => collection(path, [...filters, { field, op, value }], maximum, after),
      orderBy: field => { fail(field === '__name__', 'Thứ tự truy vấn chưa được hỗ trợ.'); return ref; },
      limit: value => { fail(Number.isSafeInteger(value) && value > 0 && value <= 20001, 'Giới hạn truy vấn không hợp lệ.'); return collection(path, filters, value, after); },
      startAfter: value => collection(path, filters, maximum, typeof value === 'string' ? value : value.id),
      async get() {
        const clauses = ['collection_name=?', 'id>?'], bindings = [name, after];
        for (const { field, op, value:rawValue } of filters) {
          const normalize=value=>field==='className'?normalizeSchoolClassName(value):value;
          const value=Array.isArray(rawValue)?rawValue.map(normalize):normalize(rawValue);
          fail(typeof field === 'string' && /^[a-zA-Z_][\w.]*$/.test(field) || field === '__name__', 'Trường truy vấn không hợp lệ.');
          const column = field === '__name__' ? 'id' : columns[field] || `json_extract(body,'$.${field}')`;
          if (op === 'in') {
            fail(Array.isArray(value) && value.length > 0 && value.length <= 30, 'Điều kiện truy vấn không hợp lệ.');
            clauses.push(`${column} IN (${value.map(() => '?').join(',')})`); bindings.push(...value);
          } else {
            fail(['==', '<=', '>=', '<', '>'].includes(op) && ['string', 'number', 'boolean'].includes(typeof value), 'Điều kiện truy vấn không hợp lệ.');
            clauses.push(`${column}${op === '==' ? '=' : op}?`); bindings.push(typeof value === 'boolean' ? Number(value) : value);
          }
        }
        const result = await db.prepare(`SELECT id,body FROM core_documents WHERE ${clauses.join(' AND ')} ORDER BY id LIMIT ?`).bind(...bindings, maximum).all();
        const docs = (result.results || []).map(row => snapshot(row, doc(`${path}/${row.id}`)));
        fail(docs.length < 20001, 'Dữ liệu vượt một trang tải. Cần chia phạm vi trước khi tiếp tục.', 413);
        return { docs, size: docs.length, empty: !docs.length };
      }
    };
    return ref;
  };
  const write = (ref, body, revision) => {
    fail(body && typeof body === 'object' && !Array.isArray(body), 'Nội dung dữ liệu không hợp lệ.');
    const text = JSON.stringify(body);
    fail(new TextEncoder().encode(text).length <= 1500000, 'Hồ sơ quá lớn.', 413);
    return db.prepare(`INSERT INTO core_documents(collection_name,id,school_year,school_code,class_name,student_id,access_code,body,revision) VALUES (?,?,?,?,?,?,?,?,?)
      ON CONFLICT(collection_name,id) DO UPDATE SET school_year=excluded.school_year,school_code=excluded.school_code,class_name=excluded.class_name,student_id=excluded.student_id,access_code=excluded.access_code,body=excluded.body,revision=excluded.revision`)
      .bind(ref.name, ref.id, body.schoolYear || '', ref.name==='settings'?'':getStudentSchoolCode(body), normalizeSchoolClassName(body.className || ''), body.studentId || '', body.accessCode || '', text, revision);
  };
  const store = { doc, collection,
    async runTransaction(callback) {
      for (let attempt = 0; attempt < 4; attempt++) {
        const state = await db.prepare('SELECT revision,status FROM core_state WHERE id=1').first();
        fail(state && (!requireReady || state.status === 'ready'), 'Dữ liệu đang chuyển hoặc đang khóa ghi. Chưa lưu thay đổi.', 423);
        const operations = [], reads = new Map(), pending = new Map();
        const tx = {
          revision: state.revision,
          async get(ref) { fail(!operations.length, 'Giao dịch phải đọc trước khi ghi.'); const result = await ref.get(); if (ref.id) reads.set(ref.path, result.data()); return result; },
          set(ref, value, options) {
            let body = clone(value);
            const previousValue=pending.has(ref.path)?pending.get(ref.path):reads.get(ref.path);
            if (options) {
              const previous = clone(previousValue || {});
              if (options.mergeFields) { for (const key of options.mergeFields) previous[key] = body[key]; body = previous; }
              else if (options.merge) body = mergeMap(previous,body);
              else if (options.merge !== false) fail(false, 'Cách ghi giao dịch không hợp lệ.');
            }
            const resolved=transforms(body,previousValue,now);
            pending.set(ref.path,resolved);
            operations.push({ type: 'set', ref, body:resolved });
          },
          delete(ref) { pending.set(ref.path,undefined);operations.push({ type: 'delete', ref }); }
        };
        const result = await callback(tx);
        const guard = db.prepare('INSERT INTO core_commits(id,expected_revision,valid,created_at,actor_id) VALUES (?,?,(SELECT CASE WHEN revision=? AND status=? THEN 1 ELSE 0 END FROM core_state WHERE id=1),?,?)')
          .bind(crypto.randomUUID(), state.revision, state.revision, state.status, now(), actorId);
        const statements = [guard, ...operations.map(item => item.type === 'delete'
          ? db.prepare('DELETE FROM core_documents WHERE collection_name=? AND id=?').bind(item.ref.name, item.ref.id)
          : write(item.ref, item.body, state.revision + 1))];
        if (operations.length) statements.push(db.prepare('UPDATE core_state SET revision=revision+1 WHERE id=1'));
        try { await db.batch(statements); return result; }
        catch (error) {
          // Retry only a confirmed revision conflict; other failures remain errors.
          const current = await db.prepare('SELECT revision FROM core_state WHERE id=1').first();
          if (current?.revision !== state.revision && attempt < 3) continue;
          throw error;
        }
      }
      fail(false, 'Dữ liệu vừa thay đổi. Hãy tải lại trước khi lưu.', 409);
    }
  };
  return store;
}
