/* 회의록 웹 서비스 — claude.ai 기능 대신 구글 계정·드라이브·Gemini·브라우저 녹음을 붙이는 연결 층
   app.js는 window.claude.use(name)으로 저장소(db)·AI(sample)·받아쓰기(dictation) 등을 받는다. */
(() => {
"use strict";
const CFG = Object.assign({
  clientId: "176928336801-gt6a47af8kacast6dl5f98he2ok990tu.apps.googleusercontent.com",
  apiKey: "AIzaSyByGYCPKKRyFrKbntUEDCs82WdJ-Tc4EXM",
  appId: "176928336801",
  model: "gemini-3.5-flash",
  dataFolder: "회의록 데이터",
  recFolder: "MEETING_INBOX",
}, window.MNW_CFG || {});
const SCOPE = "https://www.googleapis.com/auth/drive.file openid email profile";
// AI(Gemini)는 API 키 없이 로그인 토큰으로 부른다. 요금은 회사 GCP 프로젝트로 청구
const GEN = "https://www.googleapis.com/auth/cloud-platform https://www.googleapis.com/auth/generative-language.retriever";
const GEN_PROJECT = "theconst-meeting-notes";
const BIG = new Set(["voices", "photos", "inks", "transcripts"]); // 문서마다 파일 하나
const LS = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} },
  json(k, d) { try { return JSON.parse(localStorage.getItem(k) || "null") ?? d; } catch { return d; } },
};
const $ = (s, r = document) => r.querySelector(s);
const el = (tag, attrs = {}, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) { if (v == null || v === false) continue; if (k.startsWith("on")) e.addEventListener(k.slice(2), v); else if (k === "class") e.className = v; else e.setAttribute(k, v === true ? "" : v); } for (const k of kids.flat()) if (k != null && k !== false) e.append(k.nodeType ? k : String(k)); return e; };
const pad = (n) => String(n).padStart(2, "0");
const hm = (t = Date.now()) => { const d = new Date(t); return pad(d.getHours()) + ":" + pad(d.getMinutes()); };
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const W = window.MNW = { CFG };

/* ================= IndexedDB ================= */
let idbp = null;
function idb() {
  if (idbp) return idbp;
  idbp = new Promise((ok, no) => {
    try {
      const r = indexedDB.open("mn-web", 1);
      r.onupgradeneeded = () => { const d = r.result; d.createObjectStore("docs", { keyPath: "path" }); d.createObjectStore("rsess", { keyPath: "id" }); d.createObjectStore("rchunk", { autoIncrement: true }).createIndex("sid", "sid"); };
      r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); r.onblocked = () => no(new Error("blocked"));
    } catch (e) { no(e); }
  });
  return idbp;
}
async function itx(stores, mode, fn) { const d = await idb(); return new Promise((ok, no) => { const t = d.transaction(stores, mode); let out; t.oncomplete = () => ok(out && "result" in out ? out.result : out); t.onerror = () => no(t.error); t.onabort = () => no(t.error); out = fn(t); }); }

/* ================= 로컬 문서 저장소 ================= */
const cache = new Map(); // path -> {path, data, ts, del}
const subs = new Map();  // coll -> Set(listener)
const collOf = (path) => path.split("/").slice(0, -1).join("/");
const idOf = (path) => path.split("/").pop();
const keyOf = (path) => { const c = collOf(path), top = c.split("/")[0]; return c.replace(/\//g, "~") + (BIG.has(top) ? "__" + idOf(path) : ""); };
const clone = (v) => v == null ? v : JSON.parse(JSON.stringify(v));
const newId = () => { const a = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"; let s = ""; const r = crypto.getRandomValues(new Uint8Array(20)); for (const x of r) s += a[x % 62]; return s; };
async function loadLocal() {
  const all = await itx(["docs"], "readonly", (t) => t.objectStore("docs").getAll());
  for (const r of all || []) cache.set(r.path, r);
}
function live(path) { const r = cache.get(path); return r && !r.del ? r.data : null; }
function put(path, data, opt = {}) {
  const prev = cache.get(path);
  const ts = opt.ts || Math.max(Date.now(), prev ? prev.ts + 1 : 0);
  const rec = { path, data: data == null ? null : clone(data), ts, del: data == null };
  cache.set(path, rec);
  itx(["docs"], "readwrite", (t) => t.objectStore("docs").put(rec)).catch((e) => console.warn("idb put", e));
  if (!opt.remote) SYNC.dirty(keyOf(path));
  notify(collOf(path));
}
const pend = new Set(); let pendT = 0;
function notify(coll) {
  pend.add(coll);
  if (pendT) return;
  pendT = setTimeout(() => { pendT = 0; const cs = [...pend]; pend.clear(); for (const c of cs) for (const l of subs.get(c) || []) l.fire(); }, 0);
}
function queryDocs(coll, order) {
  const out = [];
  for (const [p, r] of cache) if (!r.del && collOf(p) === coll) out.push({ id: idOf(p), _d: r.data });
  if (order) { const [f, dir] = order; out.sort((a, b) => { const x = a._d[f] ?? 0, y = b._d[f] ?? 0; return (x < y ? -1 : x > y ? 1 : 0) * (dir === "desc" ? -1 : 1); }); }
  return out.map((d) => ({ id: d.id, exists: true, data: () => clone(d._d), ref: docRef(coll + "/" + d.id) }));
}
function docRef(path) {
  return {
    id: idOf(path), path,
    async get() { const d = live(path); return { id: idOf(path), exists: !!d, data: () => d ? clone(d) : undefined }; },
    async set(d, o) { const prev = live(path); put(path, o && o.merge && prev ? { ...prev, ...d } : { ...d }); },
    async update(p) { const prev = live(path); if (!prev) { const e = new Error("문서가 없습니다"); e.code = "not_found"; throw e; } put(path, { ...prev, ...p }); },
    async delete() { if (cache.has(path)) put(path, null); },
    onSnapshot(cb) { const l = { fire: () => { const d = live(path); cb({ id: idOf(path), exists: !!d, data: () => clone(d) }); } }; const c = collOf(path); if (!subs.has(c)) subs.set(c, new Set()); subs.get(c).add(l); setTimeout(l.fire, 0); return () => subs.get(c).delete(l); },
  };
}
function query(coll, order, lim) {
  const q = {
    orderBy: (f, dir = "asc") => query(coll, [f, dir], lim),
    limit: (n) => query(coll, order, n),
    where: () => q, // 앱은 where를 쓰지 않음
    async get() { const docs = queryDocs(coll, order).slice(0, lim || undefined); return { docs, size: docs.length, empty: !docs.length, metadata: { fromCache: false } }; },
    onSnapshot(cb) {
      const l = { fire: () => { const docs = queryDocs(coll, order).slice(0, lim || undefined); try { cb({ docs, size: docs.length, empty: !docs.length, metadata: { fromCache: false }, docChanges: () => [] }); } catch (e) { console.error(e); } } };
      if (!subs.has(coll)) subs.set(coll, new Set()); subs.get(coll).add(l); setTimeout(l.fire, 0);
      return () => subs.get(coll).delete(l);
    },
  };
  return q;
}
const DB = {
  doc: (path) => docRef(path),
  collection: (coll) => Object.assign(query(coll), {
    doc: (id) => docRef(coll + "/" + (id || newId())),
    async add(d) { const id = newId(); put(coll + "/" + id, { ...d }); return docRef(coll + "/" + id); },
  }),
};

/* ================= 구글 로그인 ================= */
const AUTH = { tc: null, tok: LS.get("mnw.tok") || "", exp: +(LS.get("mnw.exp") || 0), prof: LS.json("mnw.prof", null), loading: null, waiters: [] };
function script(src) { return new Promise((ok, no) => { const s = document.createElement("script"); s.src = src; s.async = true; s.onload = ok; s.onerror = () => no(new Error("구글 연결 파일을 불러오지 못했습니다. 인터넷 연결을 확인해 주세요.")); document.head.append(s); }); }
function gisLoad() {
  if (AUTH.loading) return AUTH.loading;
  AUTH.loading = (window.google && google.accounts && google.accounts.oauth2 ? Promise.resolve() : script("https://accounts.google.com/gsi/client")).then(() => {
    AUTH.tc = google.accounts.oauth2.initTokenClient({ client_id: CFG.clientId, scope: SCOPE, callback: (r) => authDone(r), error_callback: (e) => authFail(e) });
  }).catch((e) => { AUTH.loading = null; throw e; });
  return AUTH.loading;
}
function authDone(r) {
  const ws = AUTH.waiters.splice(0);
  if (r && r.access_token) {
    let okScope = true; try { okScope = google.accounts.oauth2.hasGrantedAllScopes(r, "https://www.googleapis.com/auth/drive.file"); } catch {}
    if (!okScope) {
      try { google.accounts.oauth2.revoke(r.access_token, () => {}); } catch {}
      AUTH.tok = ""; AUTH.exp = 0; LS.set("mnw.tok", null); LS.set("mnw.exp", null); LS.set("mnw.consented", null); ws.forEach((w) => w.no(Object.assign(new Error("구글 드라이브 권한에 체크하지 않아 저장할 수 없습니다. 다시 로그인하면서 드라이브 항목을 체크해 주세요."), { code: "scope" }))); return; }
    AUTH.tok = r.access_token; AUTH.exp = Date.now() + (+r.expires_in || 3600) * 1000;
    LS.set("mnw.tok", AUTH.tok); LS.set("mnw.exp", String(AUTH.exp));
    let gen = false; try { gen = google.accounts.oauth2.hasGrantedAllScopes(r, ...GEN.split(" ")); } catch {}
    LS.set("mnw.gen2", gen ? "1" : null);
    ws.forEach((w) => w.ok(AUTH.tok));
  } else ws.forEach((w) => w.no(Object.assign(new Error((r && (r.error_description || r.error)) || "로그인이 취소됐습니다."), { code: r && r.error })));
}
function authFail(e) {
  const t = e && e.type;
  const msg = t === "popup_closed" ? "로그인 창이 닫혔습니다." : t === "popup_failed_to_open" ? "팝업이 막혔습니다. 주소창 오른쪽에서 팝업을 허용해 주세요." : (t || "로그인하지 못했습니다.");
  AUTH.waiters.splice(0).forEach((w) => w.no(Object.assign(new Error(msg), { code: t || "auth" })));
}
const tokValid = () => AUTH.tok && Date.now() < AUTH.exp - 90000;
// interactive=true: 사용자가 누른 직후(팝업 허용). false: 조용히 시도
// 버튼 클릭 안에서 바로 팝업을 열도록 동기적으로 요청한다 (사파리 팝업 차단 대비)
function getToken(interactive, force) {
  if (!force && tokValid()) return Promise.resolve(AUTH.tok);
  const go = () => new Promise((ok, no) => {
    AUTH.waiters.push({ ok, no });
    const hint = AUTH.prof && AUTH.prof.email;
    try { AUTH.tc.requestAccessToken({ scope: aiOn() ? SCOPE + " " + GEN : SCOPE, prompt: interactive && (force || !LS.get("mnw.consented")) ? "consent" : "", login_hint: hint || undefined, hint: hint || undefined }); }
    catch (e) { authFail({ type: e && e.message }); }
    if (!interactive) setTimeout(() => { const i = AUTH.waiters.findIndex((w) => w.ok === ok); if (i >= 0) { AUTH.waiters.splice(i, 1); no(Object.assign(new Error("드라이브 연결이 필요합니다"), { code: "need_click" })); } }, 15000);
  });
  return AUTH.tc ? go() : gisLoad().then(go);
}
async function fetchProfile(tok) {
  const r = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", { headers: { Authorization: "Bearer " + tok } });
  if (!r.ok) throw new Error("계정 정보를 읽지 못했습니다 (" + r.status + ")");
  const j = await r.json();
  return { sub: j.sub, email: j.email || "", name: j.name || j.email || "", picture: j.picture || "" };
}
W.signOut = async function signOut() {
  if (SYNC.pendingCount() && !confirm("드라이브에 아직 올리지 못한 변경이 있습니다. 그래도 로그아웃할까요? (이 기기의 사본은 지워집니다)")) return;
  if (!SYNC.pendingCount() && !confirm("로그아웃하면 이 기기에 있는 회의록 사본을 지웁니다. 드라이브의 원본은 그대로 남습니다. 로그아웃할까요?")) return;
  try { if (AUTH.tok && window.google) google.accounts.oauth2.revoke(AUTH.tok, () => {}); } catch {}
  await wipeLocal();
  ["mnw.tok", "mnw.exp", "mnw.prof", "mnw.folder", "mnw.files", "mnw.dirty", "mnw.consented"].forEach((k) => LS.set(k, null));
  location.reload();
};
async function wipeLocal() { cache.clear(); try { await itx(["docs"], "readwrite", (t) => t.objectStore("docs").clear()); } catch {} }

/* ================= 드라이브 동기화 ================= */
const SYNC = (() => {
  const st = { folder: LS.get("mnw.folder") || "", files: LS.json("mnw.files", {}), dirty: new Set(LS.json("mnw.dirty", [])), busy: false, t: 0, state: "idle", at: +(LS.get("mnw.syncAt") || 0), err: "", again: false };
  const saveMeta = () => { LS.set("mnw.files", JSON.stringify(st.files)); LS.set("mnw.dirty", JSON.stringify([...st.dirty])); };
  const setState = (s, err = "") => { st.state = s; st.err = err; UI.sync(); };
  async function api(url, opt = {}, interactive = false) {
    const tok = await getToken(interactive);
    const r = await fetch(url, { ...opt, headers: { ...(opt.headers || {}), Authorization: "Bearer " + tok } });
    if (r.status === 401) { AUTH.tok = ""; LS.set("mnw.tok", null); const e = new Error("로그인이 만료됐습니다"); e.code = "need_click"; throw e; }
    return r;
  }
  const DRV = "https://www.googleapis.com/drive/v3/files";
  async function ensureFolder() {
    if (st.folder) return st.folder;
    const q = encodeURIComponent(`name='${CFG.dataFolder.replace(/'/g, "\\'")}' and mimeType='application/vnd.google-apps.folder' and trashed=false`);
    const r = await api(`${DRV}?q=${q}&fields=files(id,name,createdTime)&orderBy=createdTime&spaces=drive`);
    const j = await r.json();
    if (j.files && j.files.length) st.folder = j.files[0].id;
    else {
      const c = await api(DRV + "?fields=id", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: CFG.dataFolder, mimeType: "application/vnd.google-apps.folder" }) });
      if (!c.ok) throw new Error("드라이브에 폴더를 만들지 못했습니다 (" + c.status + ")");
      st.folder = (await c.json()).id;
    }
    LS.set("mnw.folder", st.folder);
    return st.folder;
  }
  async function listFiles(folder) {
    const out = []; let page = "";
    do {
      const q = encodeURIComponent(`'${folder}' in parents and trashed=false`);
      const r = await api(`${DRV}?q=${q}&fields=nextPageToken,files(id,name,modifiedTime)&pageSize=1000${page ? "&pageToken=" + page : ""}`);
      if (r.status === 404) { st.folder = ""; LS.set("mnw.folder", null); throw new Error("folder_gone"); }
      if (!r.ok) throw new Error("목록을 읽지 못했습니다 (" + r.status + ")");
      const j = await r.json(); out.push(...(j.files || [])); page = j.nextPageToken || "";
    } while (page);
    return out;
  }
  async function download(id) { const r = await api(`${DRV}/${id}?alt=media`); if (!r.ok) throw new Error("내려받지 못했습니다 (" + r.status + ")"); return r.json(); }
  function merge(key, j) {
    const docs = (j && j.docs) || {}; const seen = new Set();
    for (const [p, rd] of Object.entries(docs)) {
      seen.add(p);
      const loc = cache.get(p);
      if (!loc || rd.ts > loc.ts) put(p, rd.del ? null : rd.data, { ts: rd.ts, remote: true });
      else if (loc.ts > rd.ts) st.dirty.add(key);
    }
    for (const [p] of cache) if (keyOf(p) === key && !seen.has(p)) st.dirty.add(key);
  }
  function content(key) {
    const docs = {};
    for (const [p, r] of cache) if (keyOf(p) === key) docs[p] = { data: r.data, ts: r.ts, del: r.del || undefined };
    return JSON.stringify({ v: 1, key, at: Date.now(), docs });
  }
  async function upload(key, folder) {
    const meta = st.files[key];
    const body = content(key), b = "mnw" + Math.random().toString(36).slice(2);
    const md = meta ? {} : { name: key + ".json", parents: [folder], mimeType: "application/json" };
    const multi = `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(md)}\r\n--${b}\r\nContent-Type: application/json\r\n\r\n${body}\r\n--${b}--`;
    const url = meta ? `https://www.googleapis.com/upload/drive/v3/files/${meta.id}?uploadType=multipart&fields=id,modifiedTime` : `https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,modifiedTime`;
    const r = await api(url, { method: meta ? "PATCH" : "POST", headers: { "Content-Type": "multipart/related; boundary=" + b }, body: multi });
    if (r.status === 404 && meta) { delete st.files[key]; return upload(key, folder); }
    if (!r.ok) throw new Error("올리지 못했습니다 (" + r.status + ")");
    const j = await r.json(); st.files[key] = { id: j.id, mod: j.modifiedTime };
  }
  async function run(interactive) {
    if (st.busy) { st.again = true; return; }
    if (!navigator.onLine) { setState("offline"); return; }
    st.busy = true;
    const first = interactive && !tokValid() ? getToken(true) : null; // 클릭 직후 팝업
    setState("sync");
    try {
      if (first) await first;
      let folder;
      try { folder = await (async () => { const f = await ensureFolder(); W.folderId = f; return f; })(); } catch (e) { throw e; }
      let remote;
      try { remote = await listFiles(folder); } catch (e) { if (e.message === "folder_gone") { folder = await ensureFolder(); remote = await listFiles(folder); } else throw e; }
      const byKey = {};
      for (const f of remote) { if (!/\.json$/.test(f.name)) continue; const k = f.name.slice(0, -5); if (byKey[k] && byKey[k].modifiedTime > f.modifiedTime) continue; byKey[k] = f; }
      for (const [k, f] of Object.entries(byKey)) {
        const known = st.files[k];
        if (!known || known.mod !== f.modifiedTime || known.id !== f.id) { const j = await download(f.id); merge(k, j); st.files[k] = { id: f.id, mod: f.modifiedTime }; }
      }
      // 로컬에만 있는 파일 단위 → 올릴 대상
      const keys = new Set(); for (const [p] of cache) keys.add(keyOf(p));
      for (const k of keys) if (!byKey[k]) { delete st.files[k]; st.dirty.add(k); }
      saveMeta();
      for (const k of [...st.dirty]) { await upload(k, folder); st.dirty.delete(k); saveMeta(); }
      st.at = Date.now(); LS.set("mnw.syncAt", String(st.at));
      setState("ok");
    } catch (e) {
      console.warn("sync", e);
      setState(e && e.code === "need_click" ? "need" : navigator.onLine ? "err" : "offline", (e && e.message) || String(e));
    } finally {
      st.busy = false; saveMeta();
      if (st.again) { st.again = false; clearTimeout(st.t); st.t = setTimeout(() => run(false), 1500); }
    }
  }
  return {
    st,
    dirty(k) { st.dirty.add(k); saveMeta(); UI.sync(); clearTimeout(st.t); st.t = setTimeout(() => { if (AUTH.prof) run(false); }, 3000); },
    run, pendingCount: () => st.dirty.size, api, ensureFolder,
  };
})();
W.sync = (i) => SYNC.run(!!i);
W.SYNC = SYNC;

/* ================= Gemini (sample) ================= */
const aiOn = () => LS.get("mnw.ai") === "1";
const b64 = (blob) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1] || ""); r.onerror = () => no(r.error); r.readAsDataURL(blob); });
W.aiReady = () => aiOn() && !!LS.get("mnw.gen2");
// 토큰(1시간)이 끝나 가면 사용자가 버튼을 누른 순간에 미리 새로 받는다(팝업 차단 방지)
W.aiTokOk = () => !!tokValid();
W.aiConnect = () => { if (!W.aiReady() || tokValid()) return Promise.resolve(true); try { return getToken(true).then(() => true, () => false); } catch { return Promise.resolve(false); } };
async function genAuth() {
  if (!LS.get("mnw.gen2")) { const m = "AI 사용 동의가 필요합니다. 계정 메뉴에서 ‘AI 정리·요약’을 껐다가 다시 켜 주세요"; try { UI.note(m, 6000); } catch {} throw Object.assign(new Error(m), { code: "not_granted" }); }
  if (!tokValid()) await getToken(false);
  return { Authorization: "Bearer " + AUTH.tok, "x-goog-user-project": GEN_PROJECT };
}
// 모델이 단종되면 Google이 알려 주는 새 모델 이름으로 바꿔 다시 부른다. 생각(thinking) 설정을 거절하면 빼고 다시 부른다.
// 비용 절약(기본): 대본·정리 = Flash, 실시간 요약 = 3.1 Flash-Lite. (12/10 시험: 3.1 Flash-Lite 대본은 빈 줄만 나와 못 씀, 3.5 Flash-Lite는 요청 거절) '고품질'을 켜면 대본·정리를 Pro로.
// 단종되면 Google이 알려 주는 새 이름 → *-latest 순으로 바꾼다(모델마다 따로 기억).
const PRO_MODEL = "gemini-3.1-pro-preview";
const TIERS = {
  tx: { key: "mnw.m.tx2", def: "gemini-3.8-flash", latest: "gemini-flash-latest", think: 0 },
  org: { key: "mnw.m.org", def: "gemini-3.8-flash", latest: "gemini-flash-latest", think: 2048 },
  quick: { key: "mnw.m.quick2", def: "gemini-3.1-flash-lite", latest: "gemini-flash-latest", think: 0 },
  pro: { key: "mnw.m.pro", def: PRO_MODEL, latest: "gemini-pro-latest", think: null },
  protx: { key: "mnw.m.pro", def: PRO_MODEL, latest: "gemini-pro-latest", think: 1024 },
};
const aiHigh = () => LS.get("mnw.aihigh") === "1";
const tierOf = (t) => { t = t === true ? "tx" : (t || "quick"); if (t === "protx") return t; return (t === "tx" || t === "org") && aiHigh() ? "pro" : t; };
const gemModelOf = (t) => { const T = TIERS[tierOf(t)]; return LS.get(T.key) || T.def; };
const gemModel = () => gemModelOf("quick");
async function gemPost(body, signal, GA, tier) {
  const T = TIERS[tierOf(tier)], KEY = T.key, LATEST = T.latest;
  const cur = () => LS.get(KEY) || T.def;
  let badTried = false;
  // 회의 녹음이 안전 필터에 잘못 걸려 빈 응답(finishReason SAFETY)이 오는 일을 막는다
  if (!body.safetySettings) body.safetySettings = ["HARASSMENT", "HATE_SPEECH", "SEXUALLY_EXPLICIT", "DANGEROUS_CONTENT"].map((c) => ({ category: "HARM_CATEGORY_" + c, threshold: "OFF" }));
  if (body.generationConfig) { if (T.think == null) delete body.generationConfig.thinkingConfig; else body.generationConfig.thinkingConfig = { thinkingBudget: T.think }; }
  for (let i = 0; i < 4; i++) {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${cur()}:generateContent`, {
      method: "POST", signal, headers: { "Content-Type": "application/json", ...GA }, body: JSON.stringify(body),
    });
    const j = await r.json().catch(() => ({}));
    if (r.ok) return { r, j };
    const m = (j.error && j.error.message) || "";
    const nm = m.match(/use (?:models\/)?(gemini-[\w.\-]*\w)/i);
    if (nm && nm[1] !== cur() && /no longer available|deprecated|not found|retired/i.test(m)) { LS.set(KEY, nm[1]); continue; }
    if (/not found|no longer available|not supported/i.test(m) && cur() !== LATEST) { LS.set(KEY, LATEST); continue; }
    if ((/thinking/i.test(m) || (r.status === 400 && /invalid argument/i.test(m))) && body.generationConfig && body.generationConfig.thinkingConfig) { delete body.generationConfig.thinkingConfig; continue; }
    if (r.status === 400 && /invalid argument/i.test(m) && !badTried && cur() !== LATEST && !/inlineData|too large|size/i.test(m)) { badTried = true; LS.set(KEY, LATEST); continue; }
    return { r, j };
  }
  return { r: { ok: false, status: 500 }, j: { error: { message: "AI 모델을 찾지 못했습니다" } } };
}
async function gem(input, opts = {}, json = false) {
  if (!aiOn()) throw Object.assign(new Error("AI가 꺼져 있습니다"), { code: "not_granted" });
  const GA = await genAuth();
  const contents = typeof input === "string" ? [{ role: "user", parts: [{ text: input }] }]
    : (input || []).map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: String(m.content || "") }] }));
  if (opts.images && opts.images.length) { const last = contents[contents.length - 1]; for (const im of opts.images.slice(0, 8)) { try { last.parts.push({ inlineData: { mimeType: im.type || "image/png", data: await b64(im) } }); } catch {} } }
  const tier = opts.modelTier === "complex" ? "org" : "quick", pro = tier === "org";
  const gc = { temperature: json ? 0.2 : 0.4, maxOutputTokens: pro ? 32768 : json ? 24576 : 8192, thinkingConfig: { thinkingBudget: 0 } };
  if (json) gc.responseMimeType = "application/json";
  let r, j;
  try {
    ({ r, j } = await gemPost({ contents, generationConfig: gc }, opts.signal, GA, tier));
  } catch (e) { if (e && e.name === "AbortError") throw Object.assign(new Error("취소"), { code: "aborted" }); throw Object.assign(new Error("인터넷 연결을 확인해 주세요"), { code: "network" }); }
  if (!r.ok) {
    const m = (j.error && j.error.message) || ("HTTP " + r.status);
    const code = r.status === 429 ? "rate_limited" : (r.status === 403 || r.status === 400 || r.status === 401) ? "not_granted" : "error";
    if (/scope/i.test(m)) { LS.set("mnw.gen2", null); UI.note("AI 권한을 다시 받아야 합니다. 계정 메뉴에서 ‘AI 정리·요약’을 껐다가 다시 켜 주세요", 7000); throw Object.assign(new Error(m), { code }); }
    UI.note(code === "rate_limited" ? "AI 사용량이 잠시 찼습니다. 1분 뒤 다시 해 주세요" : "AI(Gemini)를 쓰지 못했습니다: " + m.slice(0, 120));
    throw Object.assign(new Error(m), { code });
  }
  const c = (j.candidates && j.candidates[0]) || {};
  const text = ((c.content && c.content.parts) || []).map((p) => p.text || "").join("");
  const out = { text, truncated: c.finishReason === "MAX_TOKENS", modelApplied: gemModelOf(tier) };
  try { opts.onText && opts.onText({ text, delta: text }); } catch {}
  return out;
}
function parseJSON(t) {
  let s = String(t || "").trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "").trim();
  try { return JSON.parse(s); } catch {}
  const i = Math.min(...["{", "["].map((c) => { const k = s.indexOf(c); return k < 0 ? 1e9 : k; })), j = Math.max(s.lastIndexOf("}"), s.lastIndexOf("]"));
  if (i < 1e9 && j > i) { try { return JSON.parse(s.slice(i, j + 1)); } catch {} }
  throw Object.assign(new Error("AI 답을 읽지 못했습니다"), { code: "parse" });
}
const sample = (input, opts) => gem(input, opts, false);
sample.json = async (input, opts) => parseJSON((await gem(input, opts, true)).text);
sample.limits = async () => ({ images: true });

/* ================= 녹음 (MediaRecorder) + 자막 (Web Speech) ================= */
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const bk = {
  sess: (o) => itx(["rsess"], "readwrite", (t) => t.objectStore("rsess").put(o)).catch(() => {}),
  chunk: (sid, data) => itx(["rchunk"], "readwrite", (t) => t.objectStore("rchunk").add({ sid, data })).catch(() => {}),
  drop: (sid) => itx(["rsess", "rchunk"], "readwrite", (t) => { t.objectStore("rsess").delete(sid); t.objectStore("rchunk").index("sid").openCursor(IDBKeyRange.only(sid)).onsuccess = (e) => { const c = e.target.result; if (c) { c.delete(); c.continue(); } }; }).catch(() => {}),
  all: () => itx(["rsess"], "readonly", (t) => t.objectStore("rsess").getAll()).then((r) => r || []).catch(() => []),
  chunks: (sid) => itx(["rchunk"], "readonly", (t) => t.objectStore("rchunk").index("sid").getAll(IDBKeyRange.only(sid))).then((r) => (r || []).map((x) => x.data)).catch(() => []),
};
const recElapsed = () => !REC.t0 ? 0 : Date.now() - REC.t0 - (REC.pausedMs || 0) - (REC.paused ? Date.now() - REC.pAt : 0);
W.recPaused = () => !!REC.paused;
const REC = { paused: false, pausedMs: 0, pAt: 0, st: "idle", rec: null, stream: null, ac: null, lock: null, chunks: [], mime: "", ext: "m4a", sid: "", meta: null, t0: 0 };
function pickMime() {
  if (!window.MediaRecorder) return "";
  for (const m of ["audio/mp4;codecs=mp4a.40.2", "audio/mp4", "audio/webm;codecs=opus", "audio/webm"]) { try { if (MediaRecorder.isTypeSupported(m)) return m; } catch {} }
  return "";
}
async function wake() { try { if ("wakeLock" in navigator && !REC.lock && REC.st === "rec") { REC.lock = await navigator.wakeLock.request("screen"); REC.lock.addEventListener("release", () => { REC.lock = null; }); } } catch {} }
document.addEventListener("visibilitychange", () => { if (!document.hidden && REC.st === "rec") wake(); });
const safeName = (s) => String(s || "회의").replace(/[\\/:*?"<>|\n\r\t]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60) || "회의";
const recBase = (s) => { const m = (s.mid && live("meetings/" + s.mid)) || {}; return `${safeName(m.title || s.title)} ${s.d}${s.tm ? " " + s.tm.replace(":", "") : ""}`; };
const recName = (s) => `${s.fname || recBase(s)}.${s.ext}`;
// 반드시 클릭 직후 동기적으로 호출 (아이패드: 사용자 동작 안에서 오디오 시작)
function recStart(meta, onLost) {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) return Promise.reject(Object.assign(new Error("이 브라우저는 녹음을 지원하지 않습니다. 아이패드는 사파리, 노트북은 크롬·엣지를 써 주세요."), { code: "unsupported" }));
  if (REC.st !== "idle") return Promise.reject(Object.assign(new Error("이미 녹음 중입니다"), { code: "busy" }));
  REC.st = "starting";
  try { dirGet().then((h) => { if (h) dirPerm(h, true); }); } catch {}
  try { REC.ac = new (window.AudioContext || window.webkitAudioContext)(); REC.ac.resume && REC.ac.resume(); } catch { REC.ac = null; }
  const gum = navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: true } })
    .catch((e1) => { if (e1 && (e1.name === "NotAllowedError" || e1.name === "SecurityError")) throw e1; return navigator.mediaDevices.getUserMedia({ audio: true }); });
  return gum.then((stream) => {
    REC.stream = stream;
    REC.mime = pickMime(); REC.mime0 = REC.mime;
    let recStream = stream; REC.boost = false;
    if (!isIOS && REC.ac && REC.ac.state === "running" && REC.ac.createMediaStreamDestination) {
      try {
        const g = REC.ac.createGain(); g.gain.value = 3;
        const cp = REC.ac.createDynamicsCompressor(); cp.threshold.value = -30; cp.knee.value = 20; cp.ratio.value = 4; cp.attack.value = 0.005; cp.release.value = 0.25;
        const mk = REC.ac.createGain(); mk.gain.value = 1.6;
        const lim = REC.ac.createDynamicsCompressor(); lim.threshold.value = -6; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.001; lim.release.value = 0.1;
        const dst = REC.ac.createMediaStreamDestination();
        g.connect(cp); cp.connect(mk); mk.connect(lim); lim.connect(dst);
        REC.src = REC.ac.createMediaStreamSource(stream); REC.src.connect(g); REC.inGain = g;
        recStream = dst.stream; REC.boost = true;
      } catch { recStream = stream; REC.boost = false; }
    }
    try { REC.rec = new MediaRecorder(recStream, REC.mime ? { mimeType: REC.mime, audioBitsPerSecond: 64000 } : { audioBitsPerSecond: 64000 }); } catch { REC.rec = new MediaRecorder(recStream); }
    REC.mime = REC.rec.mimeType || REC.mime || "audio/mp4"; REC.ext = /webm/.test(REC.mime) ? "webm" : "m4a";
    REC.chunks = []; REC.sid = "r" + Date.now(); REC.t0 = Date.now(); REC.paused = false; REC.pausedMs = 0;
    REC.meta = { id: REC.sid, title: meta.title, d: meta.date, tm: meta.time || hm(), mid: meta.mid || "", mime: REC.mime, ext: REC.ext, started: REC.t0, dur: 0, done: false };
    bk.sess(REC.meta);
    REC.parts = []; REC.recStream = recStream; REC.lastAt = Date.now(); REC.fixes = 0; REC.noteAt = 0; REC.rawOnly = false; REC.firstFix = false; REC.lastCt = undefined; REC.ckAt = 0;
    REC.diag = { ua: navigator.userAgent.slice(0, 160), mime: REC.mime, boost: REC.boost, ios: isIOS, ac: REC.ac ? REC.ac.state : "none", n: 0, bytes: 0, ev: [] };
    REC.rec.ondataavailable = onRecData; hookRec(REC.rec);
    const lost = () => { UI.note("마이크 연결이 끊겨 녹음을 멈췄습니다. 여기까지 저장합니다.", 6000); onLost && onLost(); };
    const relink = async () => {
      for (let i = 0; i < 4; i++) {
        if (REC.st !== "rec") return true;
        try {
          const ns = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: true } });
          if (REC.st !== "rec") { ns.getTracks().forEach((t) => t.stop()); return true; }
          try { REC.src && REC.src.disconnect(); } catch {}
          REC.src = REC.ac.createMediaStreamSource(ns); REC.src.connect(REC.inGain);
          try { REC.an && REC.src.connect(REC.an); } catch {}
          try { REC.stream.getTracks().forEach((t) => t.stop()); } catch {}
          REC.stream = ns; hook(ns);
          UI.note("마이크가 잠깐 끊겨 다시 연결했습니다. 녹음은 이어집니다", 5000);
          return true;
        } catch { await new Promise((r) => setTimeout(r, 1500)); }
      }
      return false;
    };
    const hook = (st) => st.getAudioTracks().forEach((t) => t.addEventListener("ended", () => {
      if (REC.st !== "rec" || REC.stream !== st) return;
      if (REC.boost) relink().then((ok) => { if (!ok && REC.st === "rec") lost(); }); else lost();
    }));
    hook(stream);
    try { if (REC.ac) { const src = REC.ac.createMediaStreamSource(stream); REC.an = REC.ac.createAnalyser(); REC.an.fftSize = 512; src.connect(REC.an); } } catch { REC.an = null; }
    REC.rec.start(4000); REC.st = "rec"; wake(); UI.rec(); meterLoop();
    clearInterval(REC.wd); REC.wd = setInterval(recWatch, 5000);
    REC.bchunks = []; REC.bk2 = null;
    if (!isIOS) { try { const bm = aiMime(); REC.bk2 = new MediaRecorder(stream, bm ? { mimeType: bm, audioBitsPerSecond: 32000 } : { audioBitsPerSecond: 32000 }); REC.bk2.ondataavailable = (e) => { if (e.data && e.data.size) REC.bchunks.push(e.data); }; REC.bk2.start(5000); } catch { REC.bk2 = null; recEv("backup fail"); } }
    REC.aiSrc = recStream; REC.ai = { segs: [], cur: null }; W.lastSegs = null; W.lastSegsMid = "";
    if (!isIOS) { aiSegStart(); clearInterval(REC.aiT); REC.aiT = setInterval(() => { if (REC.st === "rec" && !REC.paused && REC.ai && REC.ai.cur && recElapsed() - REC.ai.cur.off >= AI_SEG_MS) { aiSegStop(); aiSegStart(); } }, 10000); }
    return true;
  }).catch((e) => {
    try { REC.ac && REC.ac.close(); } catch {} REC.ac = null; REC.st = "idle";
    const denied = e && (e.name === "NotAllowedError" || e.name === "SecurityError");
    throw Object.assign(new Error(denied ? "마이크 사용이 막혀 있습니다. 아이패드: 주소창 ‘aA’ → 웹 사이트 설정 → 마이크 허용. 노트북: 주소창 왼쪽 아이콘에서 마이크 허용." : "마이크를 열지 못했습니다 (" + ((e && e.name) || "") + ")"), { code: denied ? "not_granted" : "error" });
  });
}
function recStop() {
  return new Promise((ok) => {
    if (REC.st !== "rec" || !REC.rec) { ok(null); return; }
    REC.st = "stopping";
    clearInterval(REC.aiT); clearInterval(REC.wd);
    const segsP = aiSegStop().then(() => (REC.ai ? REC.ai.segs.slice() : []));
    const segMid = (REC.meta && REC.meta.mid) || "";
    W.lastSegsP = segsP.then((sg) => { W.lastSegs = sg.length ? sg : null; W.lastSegsMid = segMid; return W.lastSegs; });
    const bkDone = new Promise((ok) => { const b = REC.bk2; if (!b || b.state === "inactive") return ok(); b.onstop = ok; try { b.stop(); } catch { ok(); } setTimeout(ok, 3000); });
    REC.rec.onstop = async () => {
      await bkDone;
      try { REC.stream.getTracks().forEach((t) => t.stop()); } catch {}
      try { REC.ac && REC.ac.close(); } catch {} REC.ac = null;
      try { REC.lock && REC.lock.release(); } catch {} REC.lock = null;
      const s = { ...REC.meta, dur: recElapsed(), done: true }; REC.paused = false;
      bk.sess(s);
      const parts = [...(REC.parts || []), ...(REC.chunks.length ? [{ chunks: REC.chunks, mime: REC.mime }] : [])];
      const blobs = parts.map((p) => new Blob(p.chunks, { type: p.mime.split(";")[0] })).filter((b) => b.size > 0);
      const main = blobs.slice().sort((a, b) => b.size - a.size)[0];
      let blob = main || new Blob([], { type: REC.mime.split(";")[0] });
      s.extra = blobs.filter((b) => b !== main);
      const bb = (REC.bchunks || []).length ? new Blob(REC.bchunks, { type: ((REC.bk2 && REC.bk2.mimeType) || "audio/webm").split(";")[0] }) : null;
      const durS = Math.max(1, recElapsed() / 1000), mainTot = blobs.reduce((a, b) => a + b.size, 0);
      // 본 녹음(64kbps)이 기대 크기의 30%도 안 되고 예비 녹음(32kbps)이 더 길면 예비 녹음을 쓴다
      if (bb && bb.size > 2000 && mainTot < durS * 8000 * 0.3 && bb.size / 4000 > mainTot / 8000) { recEv("use backup " + bb.size + " main " + mainTot); blob = bb; s.ext = "webm"; s.extra = []; REC.diag.backup = bb.size; }
      REC.bchunks = []; REC.bk2 = null;
      try { REC.diag.parts = parts.length; REC.diag.sizes = blobs.map((b) => b.size); if (s.mid && live("meetings/" + s.mid)) DB.doc("meetings/" + s.mid).update({ recDiag: { ...REC.diag, at: Date.now() } }).catch(() => {}); } catch {}
      REC.st = "idle"; REC.rec = null; REC.stream = null; REC.chunks = []; REC.parts = []; UI.rec();
      W.lastBlob = blob; W.lastBlobMid = s.mid || "";
      try { window.dispatchEvent(new CustomEvent("mnw-audio", { detail: { mid: s.mid || "" } })); } catch {}
      if (blob.size) saveLocal(recName(s), blob).then((ok) => { if (ok) { UI.note("녹음을 PC 백업 폴더에 먼저 저장했습니다", 3500); dropPart(s); } });
      setTimeout(() => askSave(s, blob), 400);
      ok(blob);
    };
    try { if (REC.rec.state === "inactive") REC.rec.onstop(); else REC.rec.stop(); } catch { REC.rec.onstop(); }
  });
}
/* 녹음 안전장치 (2026-12-09): 12/7~12/9 녹음 8건이 0바이트로 올라간 문제 대응
   - 녹음기가 조용히 멈추거나(오류·오디오 처리 정지) 데이터가 25초 넘게 안 오면 새 녹음기로 이어 녹음한다
   - 빈 파일은 올리지 않고, 진단 정보(recDiag)를 회의에 남긴다 */
function onRecData(e) {
  if (!e.data || !e.data.size) return;
  REC.chunks.push(e.data); bk.chunk(REC.sid, e.data); REC.meta.dur = recElapsed(); bk.sess(REC.meta);
  REC.lastAt = Date.now(); REC.diag.n++; REC.diag.bytes += e.data.size; REC.fixes = 0;
}
function recEv(t) { try { REC.diag.ev.push(Math.round(recElapsed() / 1000) + "s " + t); REC.diag.ev = REC.diag.ev.slice(-20); } catch {} }
function hookRec(r) { r.onerror = (e) => { recEv("error " + ((e && e.error && e.error.name) || "")); setTimeout(() => recRestart("error"), 300); }; }
function recWarn(t, ms) { if (Date.now() - (REC.noteAt || 0) < 90000) return; REC.noteAt = Date.now(); UI.note(t, ms || 8000); }
function recRestart(why) {
  if (REC.st !== "rec" || REC.restarting) return;
  REC.restarting = true; REC.fixes = (REC.fixes || 0) + 1;
  recEv("restart " + why + " ac=" + (REC.ac ? REC.ac.state : "none") + " st=" + (REC.rec ? REC.rec.state : "-"));
  const old = REC.rec; let done = false;
  const finish = () => {
    if (done) return; done = true;
    if (REC.chunks.length) REC.parts.push({ chunks: REC.chunks, mime: REC.mime });
    REC.chunks = [];
    if (REC.st !== "rec") { REC.restarting = false; return; }
    // 데이터가 안 온 경우는 음량 키우는 오디오 처리(AudioContext)가 멈춘 것으로 보고 마이크 원본으로 바로 녹음한다
    const useBoost = REC.boost && REC.ac && REC.ac.state === "running" && REC.fixes < 2 && !REC.rawOnly && !/^no data|^ac stalled|^no first/.test(why);
    if (!useBoost) REC.rawOnly = true;
    const st = useBoost ? REC.recStream : REC.stream;
    try { REC.rec = new MediaRecorder(st, REC.mime0 ? { mimeType: REC.mime0, audioBitsPerSecond: 64000 } : { audioBitsPerSecond: 64000 }); }
    catch { try { REC.rec = new MediaRecorder(st); } catch { REC.restarting = false; recEv("restart fail"); recWarn("녹음이 멈췄습니다. 녹음을 끝내고 다시 시작해 주세요", 15000); return; } }
    REC.mime = REC.rec.mimeType || REC.mime; REC.rec.ondataavailable = onRecData; hookRec(REC.rec);
    try { REC.rec.start(4000); } catch { recEv("start fail"); }
    if (!useBoost && !isIOS) { REC.aiSrc = st; try { aiSegStop().then(() => { if (REC.st === "rec") aiSegStart(); }); } catch {} }
    REC.lastAt = Date.now(); REC.restarting = false;
    recWarn(REC.fixes >= 3 ? "녹음이 저장되지 않고 있습니다. 녹음을 끝내고 페이지를 새로 고친 뒤 다시 시작해 주세요" : "녹음이 잠깐 멈춰 다시 이어서 녹음합니다", REC.fixes >= 3 ? 20000 : 6000);
  };
  try { if (old && old.state !== "inactive") { old.onstop = finish; old.stop(); setTimeout(finish, 3000); } else finish(); } catch { finish(); }
}
function recWatch() {
  if (REC.st !== "rec") { clearInterval(REC.wd); return; }
  if (REC.paused || REC.restarting) { REC.lastAt = Date.now(); return; }
  const r = REC.rec, gap = Date.now() - (REC.lastAt || 0);
  if (!r || r.state === "inactive") { recRestart("inactive"); return; }
  // 오디오 처리 시계가 안 가면(멈춤) 바로 원본 마이크로
  if (REC.ac && REC.boost && !REC.rawOnly) {
    const ct = REC.ac.currentTime;
    if (REC.lastCt !== undefined && ct === REC.lastCt && REC.ac.state === "running") { REC.lastCt = undefined; recRestart("ac stalled"); return; }
    REC.lastCt = ct;
  }
  // 시작하고 10초가 지나도 데이터가 하나도 없으면 바로 다시
  if (REC.diag && REC.diag.n === 0 && recElapsed() > 10000 && !REC.firstFix) { REC.firstFix = true; recRestart("no first data"); return; }
  if (gap > 12000) {
    if (REC.ac && REC.ac.state === "suspended") { recEv("ac suspended → resume"); try { REC.ac.resume(); } catch {} }
    try { r.requestData(); } catch {}
  }
  if (gap > 25000) recRestart("no data " + Math.round(gap / 1000) + "s");
  if (Date.now() - (REC.ckAt || REC.t0) > 300000 && (REC.chunks.length || (REC.parts || []).length)) {
    REC.ckAt = Date.now();
    const all = [...(REC.parts || []).flatMap((p) => p.chunks), ...REC.chunks];
    saveLocal(partName(REC.meta), new Blob(all, { type: REC.mime.split(";")[0] }), true).then((ok) => { if (ok) recEv("checkpoint " + all.length); });
  }
}
W.recDiag = () => REC.diag;
/* 오프라인·절전 대비 (2026-12-10): 노트북을 덮어 와이파이가 끊겨도 녹음을 잃지 않게
   - 녹음 중 5분마다, 멈출 때 바로 PC 백업 폴더에 파일로 저장(네트워크 필요 없음)
   - 드라이브 업로드는 올라간 크기를 확인하고, 실패하면 기기에 보관한 채 인터넷이 돌아오면 자동으로 다시 올림 */
const DIRK = "__dir";
const UPQ = new Map();
const upKey = (s) => s.id + (s.noLink ? ":" + (s.fname || "") : "");
const partName = (m) => `${safeName((m && m.title) || "회의")} ${(m && m.d) || ""} 녹음중.part.${(m && m.ext) || "m4a"}`;
async function dirGet() { try { const r = await itx(["rsess"], "readonly", (t) => t.objectStore("rsess").get(DIRK)); return (r && r.h) || null; } catch { return null; } }
async function dirPerm(h, ask) { try { let p = await h.queryPermission({ mode: "readwrite" }); if (p !== "granted" && ask) p = await h.requestPermission({ mode: "readwrite" }); return p === "granted"; } catch { return false; } }
W.pickBackupDir = async () => {
  if (!window.showDirectoryPicker) { UI.note("이 브라우저는 PC 폴더 저장을 지원하지 않습니다 (노트북 크롬·엣지에서 가능)", 6000); return; }
  try {
    const h = await window.showDirectoryPicker({ id: "mnw-rec", mode: "readwrite", startIn: "documents" });
    await itx(["rsess"], "readwrite", (t) => t.objectStore("rsess").put({ id: DIRK, h, name: h.name }));
    LS.set("mnw.bkdir", h.name); UI.note(`이제 녹음을 PC ‘${h.name}’ 폴더에도 저장합니다`, 5000); UI.menuRefresh();
  } catch (e) { if (!e || e.name !== "AbortError") UI.note("폴더를 고르지 못했습니다", 4000); }
};
let dirWarned = 0;
async function saveLocal(name, blob, quiet) {
  const h = await dirGet(); if (!h) return false;
  if (!(await dirPerm(h, !quiet))) { if (!quiet && Date.now() - dirWarned > 600000) { dirWarned = Date.now(); UI.note("PC 백업 폴더 저장 권한이 꺼져 있습니다. 계정 메뉴 → ‘녹음 PC 백업 폴더’를 다시 눌러 주세요", 9000); } return false; }
  try {
    let nm = name;
    if (!quiet) { for (let i = 2; i < 50; i++) { try { await h.getFileHandle(nm); nm = name.replace(/(\.[^.]+)$/, ` (${i})$1`); } catch { break; } } }
    const fh = await h.getFileHandle(nm, { create: true }); const w = await fh.createWritable(); await w.write(blob); await w.close();
    return true;
  } catch (e) { console.warn("local save", e); if (!quiet) UI.note("PC 폴더에 저장하지 못했습니다: " + ((e && e.message) || e), 6000); return false; }
}
async function dropPart(m) { try { const h = await dirGet(); if (h && (await dirPerm(h, false))) await h.removeEntry(partName(m)); } catch {} }
function localDone() {}
async function upRetry() {
  if (!UPQ.size || UP.busy || !navigator.onLine || !tokValid()) return;
  for (const [k, v] of [...UPQ]) { if (!UPQ.has(k)) continue; await upAudio(v.s, v.blob, false); if (!navigator.onLine || !tokValid()) break; }
}
window.addEventListener("online", () => setTimeout(upRetry, 3000));
document.addEventListener("visibilitychange", () => { if (!document.hidden) setTimeout(upRetry, 2000); });
setInterval(() => { upRetry(); }, 60000);
W.upPending = () => UPQ.size;
function askSave(s, blob) {
  if (!blob || !blob.size) { bk.drop(s.id); UI.note("이번 녹음은 소리가 저장되지 않았습니다(파일이 비어 있음). 자막과 메모로 정리합니다. 다음 녹음 전에 페이지를 새로 고쳐 주세요", 15000); return; }
  const min = Math.max(1, Math.round((s.dur || 0) / 60000));
  const name = prompt(`녹음(약 ${min}분)을 구글 드라이브에 저장할까요?\n\n저장하려면 파일 이름을 확인하고 ‘확인’,\n저장하지 않으려면 ‘취소’를 누르세요.\n(저장하지 않아도 이 화면을 닫기 전까지는 ‘정식 대본 만들기’를 쓸 수 있습니다)`, recBase(s));
  if (name === null) { bk.drop(s.id); UI.note("녹음 파일은 저장하지 않았습니다", 4000); return; }
  s.fname = safeName(name.replace(/\.(m4a|webm|mp4)$/i, "")) || recBase(s);
  const extra = s.extra || []; delete s.extra;
  upAudio(s, blob).then(async () => { for (let i = 0; i < extra.length; i++) await upAudio({ ...s, fname: s.fname + " (조각 " + (i + 2) + ")", noLink: true }, extra[i]); });
}
W.recState = () => REC.st;
// 상단 녹음 버튼의 소리 막대(7개)와 경과 시간
function meterLoop() {
  const buf = new Uint8Array(512), hist = new Array(7).fill(0); let last = 0;
  const f = (ts) => {
    if (REC.st !== "rec") { document.querySelectorAll(".recbtn .t").forEach((x) => { x.textContent = "00:00"; }); return; }
    requestAnimationFrame(f);
    if (ts - last < 90) return; last = ts;
    let v = 0;
    if (REC.an) { REC.an.getByteTimeDomainData(buf); let sum = 0; for (let i = 0; i < buf.length; i++) { const x = (buf[i] - 128) / 128; sum += x * x; } v = Math.min(1, Math.sqrt(sum / buf.length) * 5); }
    hist.shift(); hist.push(v);
    if (REC.paused) v = 0;
    const sec = Math.floor(recElapsed() / 1000), tt = (sec >= 3600 ? Math.floor(sec / 3600) + ":" : "") + pad(Math.floor(sec / 60) % 60) + ":" + pad(sec % 60);
    document.querySelectorAll(".recbtn").forEach((b) => {
      const t = b.querySelector(".t"); if (t) t.textContent = tt;
      b.querySelectorAll(".wave i").forEach((i, k) => { i.style.height = Math.max(3, Math.round(3 + hist[k] * 11)) + "px"; });
    });
  };
  requestAnimationFrame(f);
}

/* 녹음 파일 → 드라이브 */
const recFolder = () => LS.json("mnw.recFolder", null);
let pickerP = null;
function pickerLoad() { if (pickerP) return pickerP; pickerP = (window.google && google.picker ? Promise.resolve() : script("https://apis.google.com/js/api.js").then(() => new Promise((ok) => gapi.load("picker", ok)))).catch((e) => { pickerP = null; throw e; }); return pickerP; }
async function pickRecFolder(tok) {
  await pickerLoad();
  return new Promise((ok, no) => {
    const view = new google.picker.DocsView(google.picker.ViewId.FOLDERS).setSelectFolderEnabled(true).setIncludeFolders(true).setMimeTypes("application/vnd.google-apps.folder").setParent("root");
    new google.picker.PickerBuilder().setTitle("녹음 파일을 넣을 폴더 (개인 PC가 대본을 만드는 ‘회의녹음’ 폴더)").addView(view).setOAuthToken(tok).setDeveloperKey(CFG.apiKey).setAppId(CFG.appId).setLocale("ko")
      .setCallback((d) => {
        if (d.action === google.picker.Action.PICKED) { const f = d.docs[0]; const v = { id: f.id, name: f.name }; LS.set("mnw.recFolder", JSON.stringify(v)); ok(v); }
        else if (d.action === google.picker.Action.CANCEL) no(Object.assign(new Error("cancel"), { code: "cancel" }));
      }).build().setVisible(true);
  });
}
W.pickRecFolder = async () => { try { const tok = await getToken(true); const f = await pickRecFolder(tok); UI.note(`녹음은 이제 ‘${f.name}’ 폴더에 올립니다`); UI.menuRefresh(); } catch (e) { if (e.code !== "cancel") UI.note(e.message); } };
async function ensureRecFolder(tok) {
  let f = recFolder(); if (f) return f;
  try { return await pickRecFolder(tok); } catch (e) { if (e.code !== "cancel") console.warn(e); }
  // 고르지 않으면 내 드라이브에 MEETING_INBOX 폴더를 만든다
  const q = encodeURIComponent(`name='${CFG.recFolder}' and mimeType='application/vnd.google-apps.folder' and trashed=false`);
  const r = await SYNC.api(`https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)`);
  const j = await r.json();
  if (j.files && j.files.length) f = { id: j.files[0].id, name: j.files[0].name };
  else { const c = await SYNC.api("https://www.googleapis.com/drive/v3/files?fields=id,name", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: CFG.recFolder, mimeType: "application/vnd.google-apps.folder" }) }); const cj = await c.json(); f = { id: cj.id, name: cj.name }; }
  LS.set("mnw.recFolder", JSON.stringify(f)); return f;
}
const UP = { busy: false };
async function upAudio(s, blob, interactive) {
  if (!blob || !blob.size) { UI.note("녹음 파일이 비어 있어 드라이브에 올리지 않았습니다", 8000); return; }
  const name = recName(s), mime = blob.type || (s.ext === "m4a" ? "audio/mp4" : "audio/webm");
  UP.busy = true; UI.up(0, name);
  try {
    const tok = await getToken(!!interactive);
    let folder = await ensureRecFolder(tok);
    const go = async () => {
      const r = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name,size", { method: "POST", headers: { Authorization: "Bearer " + tok, "Content-Type": "application/json; charset=UTF-8", "X-Upload-Content-Type": mime }, body: JSON.stringify({ name, parents: [folder.id] }) });
      if (r.status === 404 || r.status === 403) { const e = new Error("folder"); e.code = "folder"; throw e; }
      if (r.status === 401) { AUTH.tok = ""; throw Object.assign(new Error("로그인이 만료됐습니다"), { code: "need_click" }); }
      if (!r.ok) throw new Error("업로드 준비 실패 (" + r.status + ")");
      const loc = r.headers.get("Location");
      return new Promise((ok, no) => {
        const x = new XMLHttpRequest(); x.open("PUT", loc); x.setRequestHeader("Content-Type", mime);
        x.upload.onprogress = (e) => { if (e.lengthComputable) UI.up(e.loaded / e.total, name); };
        x.onload = () => (x.status >= 200 && x.status < 300 ? ok(JSON.parse(x.responseText || "{}")) : no(new Error("업로드 실패 (" + x.status + ")")));
        x.onerror = () => no(new Error("인터넷 연결을 확인해 주세요"));
        x.send(blob);
      });
    };
    let res;
    try { res = await go(); } catch (e) { if (e.code !== "folder") throw e; LS.set("mnw.recFolder", null); folder = await ensureRecFolder(tok); res = await go(); }
    // 올라간 크기가 원본과 다르면(절전·네트워크 끊김 등) 실패로 보고, 잘못 올라간 파일은 지우고 기기 보관본으로 다시 올린다
    const got = Number(res.size || 0);
    if (res.id && got !== blob.size) {
      try { await fetch("https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(res.id), { method: "DELETE", headers: { Authorization: "Bearer " + tok } }); } catch {}
      throw Object.assign(new Error(`업로드가 끝까지 되지 않았습니다 (올라간 ${got}바이트 / 원본 ${blob.size}바이트)`), { code: "partial" });
    }
    UPQ.delete(upKey(s));
    if (!s.noLink) bk.drop(s.id);
    if (!s.noLink) localDone(s);
    if (s.mid && !s.noLink && live("meetings/" + s.mid)) { try { await DB.doc("meetings/" + s.mid).update({ audioName: name, audioId: res.id || "", audioAt: Date.now(), updatedAt: Date.now() }); } catch {} }
    UI.upDone(`녹음 파일을 드라이브 ‘${folder.name}’에 올렸습니다 · ${name}`);
    try { window.dispatchEvent(new CustomEvent("mnw-audio", { detail: { mid: s.mid || "" } })); } catch {}
    W.lastUpload = { name, folder: folder.name, id: res.id };
  } catch (e) {
    console.warn("upload", e);
    UPQ.set(upKey(s), { s, blob });
    UI.upFail(s, blob, ((e && e.message) || String(e)) + " · 인터넷이 다시 연결되면 자동으로 올립니다");
  } finally { UP.busy = false; }
}
/* 녹음 → 화자별 정식 대본 (Gemini가 음성을 직접 듣고 받아 적음) */
W.hasAudio = (mid) => !!mid && ((W.lastBlob && W.lastBlobMid === mid) || !!(live("meetings/" + mid) || {}).audioId);
async function audioFor(mid) {
  if (W.lastBlob && W.lastBlobMid === mid) return W.lastBlob;
  if (W._ab && W._ab.mid === mid) return W._ab.blob;
  const m = live("meetings/" + mid) || {};
  if (!m.audioId) throw Object.assign(new Error("이 회의에 올린 녹음 파일이 없습니다"), { code: "no_audio" });
  const tok = await getToken(true);
  const r = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(m.audioId)}?alt=media`, { headers: { Authorization: "Bearer " + tok } });
  if (!r.ok) throw new Error("드라이브에서 녹음 파일을 읽지 못했습니다 (" + r.status + ")");
  const b = await r.blob();
  const out = b.type && b.type !== "application/octet-stream" ? b : new Blob([b], { type: /\.webm$/i.test(m.audioName || "") ? "audio/webm" : "audio/mp4" });
  W._ab = { mid, blob: out }; // 화자 지정 듣기·목소리 샘플이 같은 녹음을 여러 번 받지 않게(마지막 1건만)
  return out;
}
/* 화자 지정 화면에서 구간 듣기용 주소 (12/23) */
W.audioURL = async function audioURL(mid) {
  const b = await audioFor(mid);
  if (W._au && W._au.mid === mid && W._au.b === b) return W._au.url;
  if (W._au) URL.revokeObjectURL(W._au.url);
  W._au = { mid, b, url: URL.createObjectURL(b) };
  return W._au.url;
};
/* 목소리 샘플 (2026-12-06): 회의 녹음에서 한 사람이 말한 구간을 잘라 저장해 두고, 다음 대본을 만들 때 함께 보낸다 */
W.voiceClip = async function voiceClip(mid, start, dur) {
  const blob = await audioFor(mid);
  const url = URL.createObjectURL(blob);
  const a = new Audio(); a.src = url; a.preload = "auto";
  const ac = new (window.AudioContext || window.webkitAudioContext)();
  try {
    await new Promise((ok, no) => { a.onloadedmetadata = ok; a.onerror = () => no(new Error("녹음을 열지 못했습니다")); setTimeout(() => no(new Error("녹음을 여는 데 오래 걸립니다")), 20000); });
    const src = ac.createMediaElementSource(a), dst = ac.createMediaStreamDestination(); src.connect(dst);
    const mime = aiMime(), chunks = [];
    const r = new MediaRecorder(dst.stream, mime ? { mimeType: mime, audioBitsPerSecond: 24000 } : { audioBitsPerSecond: 24000 });
    r.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
    a.currentTime = Math.max(0, start);
    await new Promise((ok) => { a.onseeked = ok; setTimeout(ok, 3000); });
    if (ac.state === "suspended") { try { await ac.resume(); } catch {} }
    const done = new Promise((ok) => { r.onstop = ok; });
    r.start(); await a.play();
    await new Promise((ok) => setTimeout(ok, Math.max(1, dur) * 1000));
    a.pause(); r.stop(); await done;
    const out = new Blob(chunks, { type: (r.mimeType || mime || "audio/webm").split(";")[0] });
    if (out.size < 2000) throw new Error("샘플이 비었습니다");
    return { b64: await b64(out), mime: gemMime(out.type), dur };
  } finally { try { a.pause(); } catch {} URL.revokeObjectURL(url); try { ac.close(); } catch {} }
};
function voiceParts(opt) {
  const vs = (opt && opt.voices) || [], parts = [];
  for (const v of vs) {
    const cl = (v.clips || []).filter((c) => c && c.b64);
    if (!cl.length) continue;
    parts.push({ text: `[목소리 샘플] 다음 음성은 '${v.name}'의 목소리다.` });
    cl.forEach((c) => parts.push({ inlineData: { mimeType: c.mime || "audio/webm", data: c.b64 } }));
  }
  if (parts.length) parts.push({ text: "[목소리 샘플 끝] 여기부터가 받아 적을 회의 녹음이다." });
  return parts;
}
const voiceNames = (opt) => ((opt && opt.voices) || []).filter((v) => (v.clips || []).length).map((v) => v.name);
const gemMime = (t) => { t = String(t || "").split(";")[0]; return t === "audio/webm" ? "video/webm" : t === "audio/mp4" || t === "audio/x-m4a" ? "audio/mp4" : (t || "audio/mp4"); };
async function gemUpload(blob, mime, prog) {
  const GA = await genAuth();
  const base = "https://generativelanguage.googleapis.com";
  const s = await fetch(base + "/upload/v1beta/files", { method: "POST", headers: { ...GA, "X-Goog-Upload-Protocol": "resumable", "X-Goog-Upload-Command": "start", "X-Goog-Upload-Header-Content-Length": String(blob.size), "X-Goog-Upload-Header-Content-Type": mime, "Content-Type": "application/json" }, body: JSON.stringify({ file: { display_name: "meeting-audio" } }) });
  const url = s.ok && s.headers.get("x-goog-upload-url");
  if (!url) { const em = await s.json().then((x) => (x.error && x.error.message) || "").catch(() => ""); throw Object.assign(new Error("녹음을 AI로 보내지 못했습니다 (" + s.status + ") " + em.slice(0, 160)), { code: "upload" }); }
  const f = await new Promise((ok, no) => {
    const x = new XMLHttpRequest(); x.open("POST", url);
    x.setRequestHeader("X-Goog-Upload-Command", "upload, finalize"); x.setRequestHeader("X-Goog-Upload-Offset", "0");
    x.upload.onprogress = (e) => { if (e.lengthComputable) prog(`녹음 보내는 중 ${Math.round(e.loaded / e.total * 100)}%`); };
    x.onload = () => { try { const j = JSON.parse(x.responseText || "{}"); j.file ? ok(j.file) : no(new Error("보내기 실패 (" + x.status + ")")); } catch { no(new Error("보내기 실패 (" + x.status + ")")); } };
    x.onerror = () => no(new Error("인터넷 연결을 확인해 주세요"));
    x.send(blob);
  });
  let file = f;
  for (let i = 0; file.state === "PROCESSING" && i < 120; i++) {
    prog("AI가 녹음을 여는 중…"); await new Promise((r) => setTimeout(r, 3000));
    file = await fetch(base + "/v1beta/" + file.name, { headers: { ...GA } }).then((r) => r.json());
  }
  if (file.state && file.state !== "ACTIVE") throw new Error("AI가 녹음 파일을 열지 못했습니다");
  return file;
}
const AI_SEG_MS = window.__AI_SEG_MS || 12 * 60000; // 12/20: 25분 조각은 Flash가 중간 몇 분을 건너뛰는 일이 있어 12분으로 줄임
function aiMime() { for (const m of ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"]) { try { if (MediaRecorder.isTypeSupported(m)) return m; } catch {} } return ""; }
function aiSegStart() {
  try {
    const mime = aiMime(), chunks = [];
    const r = new MediaRecorder(REC.aiSrc, mime ? { mimeType: mime, audioBitsPerSecond: 24000 } : { audioBitsPerSecond: 24000 });
    const cur = { r, off: recElapsed(), chunks, done: null };
    cur.done = new Promise((ok) => { r.onstop = () => { const t = (r.mimeType || mime || "audio/webm").split(";")[0]; const b = new Blob(chunks, { type: t }); if (b.size > 1000) REC.ai.segs.push({ blob: b, off: cur.off }); ok(); }; });
    r.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
    r.start(10000); REC.ai.cur = cur;
  } catch { if (REC.ai) REC.ai.cur = null; }
}
function aiSegStop() {
  const cur = REC.ai && REC.ai.cur; if (!cur) return Promise.resolve();
  REC.ai.cur = null;
  try { cur.r.state !== "inactive" ? cur.r.stop() : null; } catch { return Promise.resolve(); }
  return Promise.race([cur.done, new Promise((ok) => setTimeout(ok, 3000))]);
}
const fmtTs = (s) => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = s % 60, p = (n) => String(n).padStart(2, "0"); return h ? `${h}:${p(m)}:${p(x)}` : `${p(m)}:${p(x)}`; };
const shiftTs = (text, offSec) => !offSec ? text : text.replace(/\[(?:(\d+):)?(\d{1,2}):(\d{2})\]/g, (_, h, m, s) => "[" + fmtTs((+h || 0) * 3600 + (+m) * 60 + (+s) + offSec) + "]");
W.transcribe = async function transcribe(mid, opt = {}) {
  const prog = opt.onProgress || (() => {});
  if (!W.aiReady()) throw Object.assign(new Error("먼저 계정 메뉴(사람 아이콘)에서 ‘AI 정리·요약’을 켜 주세요. 켤 때 Google 동의 화면이 뜹니다"), { code: "need_ai" });
  const GA = await genAuth();
  prog("녹음 불러오는 중…");
  const blob = await audioFor(mid);
  let segs = null;
  if (W.lastSegsP && W.lastSegsMid === (mid || "")) { try { segs = await W.lastSegsP; } catch {} }
  if (blob.size > (window.__SEG_MIN || 18e6) && segs && segs.length) return transcribeSegs(segs, opt, GA, prog);
  if (blob.size > 70e6) throw Object.assign(new Error("녹음이 너무 길어(약 " + Math.round(blob.size / 1e6) + "MB) 한 번에 AI로 보낼 수 없습니다. 이 녹음은 자막과 메모로 ✦ 정리를 눌러 정리해 주세요. 다음 녹음부터는 녹음을 마친 화면에서 바로 대본을 만들면 나눠서 보냅니다"), { code: "too_big" });
  const mime = gemMime(blob.type);
  const prompt = txPrompt(opt.people, "", voiceNames(opt), opt);
  const vp = voiceParts(opt);
  const body = (part) => ({ contents: [{ role: "user", parts: [...vp, part, { text: prompt }] }], generationConfig: { temperature: 0.2, maxOutputTokens: 65536, thinkingConfig: { thinkingBudget: 0 } } });
  return transcribeOne(blob, mime, body, opt, GA, prog);
};
function txPrompt(people, extra, vnames, opt) {
  const ppl = (people || []).filter(Boolean), vn = (vnames || []).filter(Boolean);
  const terms = String((opt && opt.terms) || "").split(/\n/).map((x) => x.trim()).filter((x) => x && !x.startsWith("#")).slice(0, 300).join(", ");
  const ctx = String((opt && opt.ctx) || "").trim().slice(0, 800);
  return `${extra || ""}이 녹음은 회의 녹음이다. 주로 한국어이고 영어가 섞여 있을 수 있다.
들리는 그대로 받아 적어 대본을 만들어라.
- 목소리로 화자를 구분해 "화자 1", "화자 2"처럼 번호를 붙인다. 같은 사람은 끝까지 같은 번호를 쓴다.
${ppl.length ? `- 참석자: ${ppl.join(", ")}. 대화 속에서 누구인지 분명할 때만 그 이름을 쓰고, 조금이라도 불확실하면 번호를 쓴다.\n` : ""}${vn.length ? `- 앞에 붙인 목소리 샘플(${vn.join(", ")})과 같은 목소리면 그 이름을 쓴다. 목소리가 샘플과 다르거나 확실하지 않으면 번호를 쓴다. 샘플 음성 자체는 받아 적지 않는다.\n- 샘플 이름은 그 한 사람에게만 쓴다. 목소리가 비슷하거나 말을 많이 한다고 붙이지 않는다. 그 줄에서 말하는 사람이 샘플 이름의 사람을 '○○ 님'처럼 남으로 부르거나, 그 사람이 맡지 않은 팀 발표를 하면 샘플 이름이 아니다.\n` : ""}- 영어로 말한 부분은 영어 그대로 적는다. 번역하지 않는다.
${ctx ? `- 회의 맥락(받아 적을 때 단어 판단에만 쓰고 대본에 옮기지 않는다): ${ctx}\n` : ""}${terms ? `- 회사 용어집: ${terms}\n  사람 이름·브랜드·제품·성분·업계 용어가 용어집 단어와 비슷하게 들리면 용어집 표기대로 적는다. 비슷한 소리의 흔한 단어(예: 상현님→상무님, 빗 형태→비청태)로 바꿔 적지 않는다.\n` : ""}- 한국어는 앞뒤 문맥상 뜻이 통하는 단어로 적는다. 소리만 비슷하고 뜻이 안 통하는 단어를 만들어 내지 않는다. 그래도 모르겠으면 (안 들림)으로 쓴다.
- 녹음의 처음부터 끝까지 빠짐없이 적는다. 중간 구간을 건너뛰거나 줄이지 않는다.
- 한 줄 형식: [mm:ss] 화자 1: 말한 내용   (1시간이 넘으면 [h:mm:ss])
- 화자가 바뀌거나 30초쯤 지나면 줄을 바꾼다. 시각은 녹음 시작부터의 시간이다.
- 알아들을 수 없는 부분은 (안 들림)으로 쓰고 추측해서 채우지 않는다. 요약하거나 다듬지 않는다. 말버릇(음, 어)은 빼도 된다.
- 대본 말고 다른 말은 쓰지 않는다.`;
}
async function transcribeSegs(segs, opt, GA, prog) {
  const out = []; let tail = "", trunc = false;
  for (let i = 0; i < segs.length; i++) {
    const sg = segs[i], off = Math.round(sg.off / 1000);
    const pre = segs.length > 1 ? `[긴 회의를 ${segs.length}개로 나눈 것 중 ${i + 1}번째 부분이다. 시각은 이 부분의 시작을 00:00으로 적는다.]\n${tail ? "[앞 부분 대본의 끝 — 같은 목소리에는 같은 화자 번호를 이어서 쓴다]\n" + tail + "\n[여기까지가 앞 부분]\n" : ""}` : "";
    const prompt = txPrompt(opt.people, pre, voiceNames(opt), opt);
    const vp = voiceParts(opt);
    const body = (part) => ({ contents: [{ role: "user", parts: [...vp, part, { text: prompt }] }], generationConfig: { temperature: 0.2, maxOutputTokens: 65536, thinkingConfig: { thinkingBudget: 0 } } });
    const p2 = (t) => prog(`(${i + 1}/${segs.length}) ` + t);
    const r = await transcribeOne(sg.blob, gemMime(sg.blob.type), body, opt, GA, p2);
    const t = shiftTs(r.text, off); trunc = trunc || r.truncated;
    out.push(t); tail = t.split("\n").slice(-12).join("\n");
  }
  return { text: out.join("\n"), truncated: trunc };
}
async function transcribeOne(blob, mime, body, opt, GA, prog) {
  let r = null, j = {}, part0 = null;
  const tier = tierOf("tx");
  if (blob.size <= 70e6) {
    prog("녹음 보내는 중…");
    const part = part0 = { inlineData: { mimeType: mime, data: await b64(blob) } };
    prog("화자를 나누어 받아 적는 중… (회의 길이에 따라 몇 분 걸립니다)");
    try { ({ r, j } = await gemPost(body(part), opt.signal, GA, "tx")); } catch (e) { if (e && e.name === "AbortError") throw e; r = null; }
    const em = (r && j.error && j.error.message) || "";
    if (r && !r.ok && (r.status === 413 || /too large|exceed|payload|request size/i.test(em))) r = null;
  }
  if (!r) {
    const f = await gemUpload(blob, mime, prog);
    prog("화자를 나누어 받아 적는 중… (회의 길이에 따라 몇 분 걸립니다)");
    part0 = { fileData: { mimeType: f.mimeType || mime, fileUri: f.uri } };
    ({ r, j } = await gemPost(body(part0), opt.signal, GA, "tx"));
  }
  if (!r.ok) { const m = (j.error && j.error.message) || ("HTTP " + r.status); throw Object.assign(new Error(r.status === 429 ? "AI 사용량이 잠시 찼습니다. 1분 뒤 다시 해 주세요" : "대본을 만들지 못했습니다: " + m.slice(0, 160)), { code: r.status === 429 ? "rate_limited" : "error" }); }
  let c = (j.candidates && j.candidates[0]) || {};
  const txt = (c) => ((c.content && c.content.parts) || []).map((p) => p.text || "").join("").replace(/^```\w*\s*|```\s*$/g, "").trim();
  let text = txt(c);
  if (!text && tier !== "pro") {
    // Flash가 빈 대본(SAFETY 등)을 주면 Pro로 한 번 더
    prog("다른 모델로 다시 받아 적는 중…");
    const body2 = body(part0); ({ r, j } = await gemPost(body2, opt.signal, GA, "protx"));
    c = (r.ok && j.candidates && j.candidates[0]) || {}; text = txt(c);
  }
  if (!text) throw new Error("AI가 대본을 돌려주지 않았습니다" + (c.finishReason ? " (" + c.finishReason + ")" : ""));
  return { text, truncated: c.finishReason === "MAX_TOKENS" };
};
function saveFile(blob, name) { const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000); }
async function checkLeftovers() {
  const list = (await bk.all()).filter((s) => s.id !== REC.sid && s.id !== DIRK);
  for (const s of list.sort((a, b) => b.started - a.started)) {
    const parts = await bk.chunks(s.id);
    if (!parts.length) { bk.drop(s.id); continue; }
    const blob = new Blob(parts, { type: (s.mime || "audio/mp4").split(";")[0] });
    UPQ.set(upKey(s), { s, blob }); setTimeout(upRetry, 4000);
    UI.upFail(s, blob, `올리지 못한 녹음이 있습니다 (${s.d} ${s.title}, 약 ${Math.max(1, Math.round((s.dur || 0) / 60000))}분)`, true);
    break;
  }
}

/* 자막 + 녹음을 묶은 받아쓰기 */
const DICT = (() => {
  const L = { p: new Set(), f: new Set(), s: new Set() };
  const st = { want: false, r: null, fails: 0, lastStart: 0, cap: !!SR, stopping: null };
  const emit = (set, v) => { for (const fn of set) { try { fn(v); } catch (e) { console.error(e); } } };
  function srStart() {
    if (!SR || !st.cap || !st.want) return;
    let r; try { r = new SR(); } catch { st.cap = false; return; }
    st.r = r; r.lang = "ko-KR"; r.continuous = true; r.interimResults = true; r.maxAlternatives = 1;
    r.onresult = (e) => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const t = (e.results[i][0] && e.results[i][0].transcript || "").trim();
        if (e.results[i].isFinal) { if (t) emit(L.f, { text: t }); } else interim += t + " ";
      }
      st.fails = 0; emit(L.p, { text: interim.trim() });
    };
    r.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") { st.cap = false; if (REC.st === "rec") UI.note("이 브라우저에서는 자막을 켤 수 없어 녹음만 합니다", 5000); }
      else if (e.error === "audio-capture") { st.cap = false; UI.note("자막이 마이크를 쓰지 못해 녹음만 합니다", 5000); }
    };
    r.onend = () => {
      if (st.r !== r) return; st.r = null;
      if (!st.want || !st.cap || st.paused) return;
      if (Date.now() - st.lastStart < 1500) st.fails++; else st.fails = 0;
      let wait = document.hidden ? 0 : 250;
      if (st.fails > 6) { st.fails = 0; wait = 3000; }
      setTimeout(() => { if (st.want && !st.paused && !st.r && !document.hidden) { st.lastStart = Date.now(); try { srStart(); } catch {} } }, wait);
    };
    st.lastStart = Date.now();
    try { r.start(); } catch { st.r = null; }
  }
  document.addEventListener("visibilitychange", () => { if (!document.hidden && st.want && !st.paused && !st.r) srStart(); });
  return {
    onPartial(fn) { L.p.add(fn); return () => L.p.delete(fn); },
    onFinal(fn) { L.f.add(fn); return () => L.f.delete(fn); },
    onState(fn) { L.s.add(fn); return () => L.s.delete(fn); },
    start() {
      if (st.want) return Promise.resolve();
      const meta = window.MN_META || { title: "회의", date: new Date().toISOString().slice(0, 10), time: "" };
      st.want = true; st.cap = !!SR; st.fails = 0;
      // 녹음과 자막을 같은 클릭 안에서 시작
      const recP = recStart(meta, () => { if (st.want) { st.want = false; try { st.r && st.r.stop(); } catch {} recStop(); emit(L.s, { state: "idle", reason: "mic_lost" }); } });
      if (SR) srStart();
      return recP.then(() => {
        emit(L.s, { state: "listening" });
        if (REC.stream && isIOS) REC.stream.getAudioTracks().forEach((t) => t.addEventListener("mute", () => { if (st.want && st.cap && REC.st === "rec") { st.cap = false; try { st.r && st.r.abort(); } catch {} UI.note("이 기기에서는 자막과 녹음을 같이 쓸 수 없어 자막을 껐습니다. 녹음은 계속됩니다", 7000); } }));
        if (!SR) UI.note("이 브라우저는 자막을 지원하지 않아 녹음만 합니다", 4500);
      }, (e) => {
        // 녹음이 안 되면 자막도 끈다 (녹음이 이 기능의 핵심)
        st.want = false; try { st.r && st.r.abort(); } catch {} st.r = null;
        UI.note(e.message, 8000);
        throw e;
      });
    },
    pause() {
      if (!st.want || st.paused || REC.st !== "rec" || !REC.rec || REC.rec.state !== "recording") return false;
      try { REC.rec.pause(); } catch { return false; }
      try { REC.ai && REC.ai.cur && REC.ai.cur.r.state === "recording" && REC.ai.cur.r.pause(); } catch {}
      REC.paused = true; REC.pAt = Date.now(); st.paused = true;
      const r = st.r; st.r = null; try { r && r.stop(); } catch {}
      emit(L.s, { state: "paused" }); return true;
    },
    resume() {
      if (!st.paused) return false;
      try { REC.rec && REC.rec.state === "paused" && REC.rec.resume(); } catch {}
      try { REC.ai && REC.ai.cur && REC.ai.cur.r.state === "paused" && REC.ai.cur.r.resume(); } catch {}
      if (REC.paused) { REC.pausedMs += Date.now() - REC.pAt; REC.paused = false; }
      st.paused = false; st.fails = 0; srStart();
      emit(L.s, { state: "listening" }); return true;
    },
    isPaused() { return !!st.paused; },
    async stop() {
      if (!st.want) return;
      st.want = false; st.paused = false;
      const r = st.r; st.r = null;
      if (r) { await new Promise((ok) => { const t = setTimeout(ok, 1500); r.onend = () => { clearTimeout(t); ok(); }; try { r.stop(); } catch { ok(); } }); }
      await recStop();
      emit(L.s, { state: "idle", reason: "stopped" });
    },
  };
})();

/* ================= 내려받기 ================= */
const DL = { async save({ filename, data }) { const blob = data instanceof Blob ? data : new Blob([data], { type: "application/octet-stream" }); saveFile(blob, filename || "download"); return true; } };

/* ================= 사용자 ================= */
const USER = {
  async id() { return AUTH.prof ? "g_" + AUTH.prof.sub : null; },
  async me() { const p = AUTH.prof || {}; return { id: p.sub ? "g_" + p.sub : "", name: p.name || "", email: p.email || "", avatar: p.picture || "" }; },
  async profiles(ids) { const out = {}; const me = AUTH.prof ? "g_" + AUTH.prof.sub : ""; for (const id of ids || []) out[id] = { id, name: id === me ? (AUTH.prof.name || "") : "" }; return out; },
  async isOwner() { return true; }, async canEdit() { return true; }, async can() { return true; },
  async search() { return []; },
};

/* ================= 가져오기 / 내보내기 ================= */
W.importData = async function importData(json) {
  const src = json && json.collections && typeof json.collections === "object" ? json.collections : json;
  if (!src || typeof src !== "object") throw new Error("형식이 맞지 않습니다");
  let n = 0, skip = 0;
  for (const [coll, v] of Object.entries(src)) {
    if (!/^[\w~\-/]+$/.test(coll) || coll === "v" || coll === "exportedAt") continue;
    const items = Array.isArray(v) ? v : (v && typeof v === "object" ? Object.entries(v).map(([id, d]) => ({ id, ...(d || {}) })) : []);
    for (const it of items) {
      if (!it || typeof it !== "object") continue;
      const id = String(it.id || it._id || "").replace(/[\/]/g, "") || newId();
      const data = { ...it }; delete data.id; delete data._id;
      const path = coll.replace(/\/+$/, "") + "/" + id;
      if (path.split("/").length % 2) continue; // 문서 경로는 짝수 칸
      const loc = live(path);
      const t = (o) => (o && (o.updatedAt || o.createdAt)) || 0;
      if (loc && t(loc) >= t(data)) { skip++; continue; }
      put(path, data); n++;
    }
  }
  return { added: n, skipped: skip };
};
W.exportData = function exportData() {
  const out = { v: 1, exportedAt: new Date().toISOString() };
  for (const [p, r] of cache) { if (r.del) continue; const c = collOf(p); (out[c] = out[c] || []).push({ id: idOf(p), ...r.data }); }
  return out;
};

/* ================= 화면 (로그인·계정 메뉴·알림) ================= */
const UI = (() => {
  let bar = null, barT = 0, chip = null, menu = null, upEl = null, recEl = null;
  function ensureBar() { if (!bar) { bar = el("div", { class: "mnw-bar", role: "status", "aria-live": "polite", hidden: true }); document.body.append(bar); } return bar; }
  function note(msg, ms = 4000) { const b = ensureBar(); b.replaceChildren(el("span", {}, msg)); b.hidden = false; clearTimeout(barT); barT = setTimeout(() => { b.hidden = true; }, ms); }
  function syncText() {
    const s = SYNC.st;
    if (!AUTH.prof) return ["off", "로그인 필요"];
    if (s.state === "sync") return ["busy", "맞추는 중…"];
    if (s.state === "need") return ["warn", "드라이브 연결하기"];
    if (s.state === "offline") return ["warn", "오프라인 · 기기에 저장"];
    if (s.state === "err") return ["warn", "저장 실패 · 다시 시도"];
    if (s.dirty.size) return ["busy", "저장 대기 중"];
    return ["ok", s.at ? "저장됨 · " + hm(s.at) : "드라이브 연결됨"];
  }
  function sync() {
    if (!chip) return;
    const [c, t] = syncText();
    chip.className = "mnw-chip " + c; chip.lastChild.textContent = t;
    chip.title = SYNC.st.err || "누르면 지금 드라이브와 맞춥니다";
    if (menu && !menu.hidden) menuRefresh();
  }
  function rec() { if (recEl) recEl.hidden = REC.st !== "rec"; }
  function up(p, name) {
    if (!upEl) { upEl = el("div", { class: "mnw-up" }); document.body.append(upEl); }
    upEl.hidden = false; upEl.className = "mnw-up";
    upEl.replaceChildren(el("div", { class: "t" }, `녹음 파일 올리는 중 · ${Math.round(p * 100)}%`), el("div", { class: "bar" }, el("i", { style: `width:${Math.round(p * 100)}%` })));
  }
  function upDone(msg) { if (!upEl) return; upEl.className = "mnw-up done"; upEl.replaceChildren(el("div", { class: "t" }, msg), el("button", { type: "button", class: "x", "aria-label": "닫기", onclick: () => { upEl.hidden = true; } }, "×")); setTimeout(() => { if (upEl.classList.contains("done")) upEl.hidden = true; }, 9000); }
  function upFail(s, blob, msg, leftover) {
    if (!upEl) { upEl = el("div", { class: "mnw-up" }); document.body.append(upEl); }
    upEl.hidden = false; upEl.className = "mnw-up fail";
    upEl.replaceChildren(
      el("div", { class: "t" }, leftover ? msg : "녹음 파일을 올리지 못했습니다: " + msg + " (이 기기에 보관 중)"),
      el("div", { class: "row" },
        el("button", { type: "button", class: "b pri", onclick: () => upAudio(s, blob, true) }, "드라이브에 올리기"),
        el("button", { type: "button", class: "b", onclick: () => saveFile(blob, recName(s)) }, "파일로 저장"),
        leftover ? el("button", { type: "button", class: "b danger", onclick: () => { if (confirm("이 녹음을 지울까요? 되돌릴 수 없습니다.")) { bk.drop(s.id); upEl.hidden = true; } } }, "지우기") : null));
  }
  function menuRefresh() {
    if (!menu) return;
    const p = AUTH.prof || {}, rf = recFolder(), [c, t] = syncText();
    const row = (label, val, on, cls = "") => el("button", { type: "button", class: "it " + cls, onclick: on }, el("span", { class: "lb" }, label), val != null ? el("small", { class: c && cls.includes("sync") ? c : "" }, val) : null);
    const ai = el("input", { type: "checkbox", role: "switch", "aria-label": "AI 정리·요약", onchange: (e) => { LS.set("mnw.ai", e.target.checked ? "1" : null);
      if (e.target.checked && !LS.get("mnw.gen2")) {
        note("Google 동의 화면에서 허용해 주세요 (AI 요금은 회사 GCP 프로젝트로 청구)", 8000);
        getToken(true, true).then(() => { if (!LS.get("mnw.gen2")) LS.set("mnw.ai", null); note(LS.get("mnw.gen2") ? "AI를 켰습니다" : "AI 권한에 동의하지 않아 AI를 켜지 못했습니다", 3500); setTimeout(() => location.reload(), 1200); },
          (er) => { LS.set("mnw.ai", null); note((er && er.message) || "AI를 켜지 못했습니다", 5000); setTimeout(() => location.reload(), 2500); });
        return;
      }
      note(e.target.checked ? "AI를 켰습니다. 새로고침하면 적용됩니다" : "AI를 껐습니다. 새로고침하면 적용됩니다", 3500); setTimeout(() => location.reload(), 1200); } });
    ai.checked = aiOn();
    menu.replaceChildren(
      el("div", { class: "who" }, el("b", {}, p.name || "로그인 안 됨"), el("span", {}, p.email || "")),
      el("div", { class: "grp" },
        row("드라이브와 맞추기", t, () => SYNC.run(true), "sync"),
        row("녹음 저장 폴더", rf ? rf.name : "첫 녹음 때 고름", () => W.pickRecFolder()),
        window.showDirectoryPicker ? row("녹음 PC 백업 폴더", LS.get("mnw.bkdir") || "지정 안 함 — 눌러서 지정", () => W.pickBackupDir()) : null,
        aiOn() ? el("label", { class: "it sw" }, el("span", { class: "lb" }, "AI 고품질 (Pro)", el("small", { class: "sub" }, "끄면 절약 모드: 대본·정리 Flash (Pro보다 저렴). 켜면 대본·정리를 Pro로 합니다.")), (() => { const c = el("input", { type: "checkbox", onchange: (e) => { LS.set("mnw.aihigh", e.target.checked ? "1" : null); note(e.target.checked ? "고품질(Pro)로 정리합니다" : "절약 모드로 정리합니다", 3000); } }); c.checked = aiHigh(); return c; })()) : null,
        el("label", { class: "it sw" }, el("span", { class: "lb" }, "AI 정리·요약 (Gemini)", el("small", { class: "sub" }, "회사 결제 연결 후 켜세요. 무료 등급은 구글이 내용을 학습에 쓸 수 있습니다.")), ai)),
      el("div", { class: "grp" },
        row("정리 기준", null, () => { closeMenu(); const b = document.querySelector('[data-pane="rules"]'); if (b) b.click(); }),
        row("가져오기 (이전 회의록 JSON)", null, () => pickImport()),
        row("백업 파일 내려받기", null, () => { const d = new Date(); saveFile(new Blob([JSON.stringify(W.exportData())], { type: "application/json" }), `회의록-백업-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}.json`); })),
      el("div", { class: "grp" }, row("로그아웃", null, () => W.signOut(), "danger")));
  }
  function pickImport() {
    const inp = el("input", { type: "file", accept: "application/json,.json", hidden: true });
    inp.addEventListener("change", async () => {
      const f = inp.files && inp.files[0]; inp.remove(); if (!f) return;
      try { const r = await W.importData(JSON.parse(await f.text())); note(`가져왔습니다: ${r.added}건 추가${r.skipped ? `, ${r.skipped}건은 이미 최신이라 건너뜀` : ""}`, 6000); closeMenu(); }
      catch (e) { note("가져오지 못했습니다: " + ((e && e.message) || e), 6000); }
    });
    document.body.append(inp); inp.click();
  }
  function closeMenu() { if (menu) menu.hidden = true; document.removeEventListener("pointerdown", outside, true); }
  function outside(e) { if (menu && !menu.contains(e.target) && !e.target.closest(".mnw-acct")) closeMenu(); }
  function openMenu(anchor) {
    if (!menu) { menu = el("div", { class: "mnw-menu", role: "menu", hidden: true }); document.body.append(menu); }
    if (!menu.hidden) { closeMenu(); return; }
    menuRefresh(); menu.hidden = false;
    const r = anchor.getBoundingClientRect();
    menu.style.top = Math.round(r.bottom + 6) + "px"; menu.style.left = Math.max(8, Math.round(Math.min(r.left, window.innerWidth - 328))) + "px";
    setTimeout(() => document.addEventListener("pointerdown", outside, true), 0);
  }
  const svgI = (id, n = 22) => `<svg width="${n}" height="${n}" aria-hidden="true"><use href="#${id}"/></svg>`;
  function mount() {
    const top = $(".lhtop"), slot = $(".lhslot"), fslot = $(".lfslot");
    const p = AUTH.prof || {};
    const acct = el("button", { type: "button", class: "ib mnw-acct", "aria-label": "계정·설정", title: (p.email || "계정") + " · 설정", onclick: (e) => openMenu(e.currentTarget) });
    acct.innerHTML = svgI("i-person");
    if (top) top.insertBefore(acct, $("#newBtn"));
    chip = el("button", { type: "button", class: "mnw-chip", onclick: () => SYNC.run(true) }, el("i"), el("span", {}, ""));
    if (fslot) fslot.replaceWith(chip);
    const ttl = $("#lhTitle"); if (ttl) ttl.addEventListener("click", () => { const hb = $("#homeBtn"); if (hb) hb.click(); });
    recEl = el("div", { class: "mnw-recdot", hidden: true, title: "녹음 중" }, el("i"), "녹음 중");
    document.body.append(recEl);
    const app = $("#app");
    // 목록 안 왼쪽 위: 목록 접기 / (서랍으로 열렸을 때) 목록 고정
    const dock = el("button", { type: "button", class: "ib mnw-dock", "aria-label": "목록 접기", title: "목록 접기·고정" });
    dock.innerHTML = svgI("i-side");
    dock.addEventListener("click", () => {
      if (app.classList.contains("list-peek")) { LS.set("mn.listPin", "1"); app.classList.remove("list-off", "list-peek", "hide-list"); note("목록을 펼쳐 둡니다", 2000); }
      else { LS.set("mn.listPin", null); app.classList.add("list-off"); note("목록을 접었습니다. 왼쪽 위 버튼으로 다시 엽니다", 2600); }
    });
    if (slot) slot.replaceWith(dock);
    // 접힌 목록: 왼쪽 위 버튼·왼쪽 가장자리로 잠깐 열기
    const tog = el("button", { type: "button", class: "mnw-side", "aria-label": "목록 보기", title: "목록 보기" });
    tog.innerHTML = svgI("i-side");
    tog.addEventListener("click", () => app.classList.toggle("list-peek"));
    const edge = el("div", { class: "mnw-edge", "aria-hidden": "true" });
    edge.addEventListener("pointerenter", (e) => { if (e.pointerType === "mouse") app.classList.add("list-peek"); });
    const list = $(".col-list");
    if (list) list.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse" && (app.classList.contains("list-off") || app.classList.contains("hide-list"))) app.classList.remove("list-peek"); });
    document.addEventListener("pointerdown", (e) => { if (app.classList.contains("list-peek") && !e.target.closest(".col-list") && !e.target.closest(".mnw-side") && !e.target.closest(".mnw-menu")) app.classList.remove("list-peek"); }, true);
    document.body.append(tog, edge);
    sync();
  }
  return { note, sync, rec, up, upDone, upFail, menuRefresh, mount };
})();
W.note = UI.note;

/* ================= 로그인 화면 ================= */
function gate() {
  return new Promise((resolve) => {
    const err = el("p", { class: "err", hidden: true });
    const btn = el("button", { type: "button", class: "gbtn" },
      el("span", { class: "g", "aria-hidden": "true" }), "Google 계정으로 계속");
    btn.querySelector(".g").innerHTML = '<svg width="20" height="20" viewBox="0 0 48 48"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>';
    const g = el("div", { class: "mnw-gate" },
      el("div", { class: "card" },
        el("div", { class: "icon", "aria-hidden": "true" }),
        el("h1", {}, "회의록"),
        el("p", { class: "lead" }, "회의 메모, 녹음, 자막을 한 화면에서."),
        btn, err,
        el("p", { class: "fine" }, "회사 계정(theconst.kr)으로 로그인하세요. 회의록은 내 구글 드라이브의 ‘", CFG.dataFolder, "’ 폴더에만 저장되고, 공유하지 않으면 나만 볼 수 있습니다.")));
    g.querySelector(".icon").innerHTML = '<svg width="64" height="64" viewBox="0 0 64 64"><rect width="64" height="64" rx="15" fill="#007AFF"/><rect x="17" y="14" width="30" height="36" rx="5" fill="#fff"/><path d="M23 25h18M23 32h18M23 39h11" stroke="#007AFF" stroke-width="3" stroke-linecap="round"/></svg>';
    btn.addEventListener("click", async () => {
      err.hidden = true; btn.disabled = true; btn.lastChild.textContent = "로그인 중…";
      try {
        const tok = await getToken(true);
        const prof = await fetchProfile(tok);
        const old = AUTH.prof;
        if (old && old.sub !== prof.sub) { await wipeLocal(); ["mnw.folder", "mnw.files", "mnw.dirty", "mnw.recFolder"].forEach((k) => LS.set(k, null)); }
        AUTH.prof = prof; LS.set("mnw.prof", JSON.stringify(prof)); LS.set("mnw.consented", "1");
        g.remove(); resolve(true);
      } catch (e) {
        btn.disabled = false; btn.lastChild.textContent = "Google 계정으로 계속";
        err.textContent = (e && e.message) || String(e); err.hidden = false;
      }
    });
    document.body.append(g);
    gisLoad().catch((e) => { err.textContent = e.message; err.hidden = false; });
  });
}

/* ================= 시작 ================= */
const ready = (async () => {
  let localOk = true;
  try { await loadLocal(); } catch (e) { console.warn("idb", e); localOk = false; }
  if (!AUTH.prof) await gate();
  W.localOk = localOk;
  return localOk;
})();
W.ready = ready;
const PERM = { async state() { return "granted"; }, async request() { return {}; }, async manage() {} };
window.claude = {
  async use(name) {
    const ok = await ready;
    switch (name) {
      case "db": return ok ? DB : null;
      case "sample": return aiOn() ? sample : null;
      case "dictation": return (window.MediaRecorder || SR) ? DICT : null;
      case "downloads": return DL;
      case "user": return USER;
      case "permissions": return PERM;
      default: return null;
    }
  },
};
ready.then(() => {
  const start = () => {
    UI.mount();
    // 화면을 띄운 뒤 드라이브와 맞추기 (토큰이 없으면 '드라이브 연결하기' 표시)
    setTimeout(() => SYNC.run(false), 300);
    setInterval(() => { if (!document.hidden && AUTH.prof && !SYNC.st.busy) SYNC.run(false); }, 90000);
    document.addEventListener("visibilitychange", () => { if (!document.hidden && AUTH.prof && Date.now() - SYNC.st.at > 20000) SYNC.run(false); });
    window.addEventListener("online", () => SYNC.run(false));
    checkLeftovers();
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
});
window.addEventListener("beforeunload", (e) => { if (REC.st === "rec" || UP.busy) { e.preventDefault(); e.returnValue = ""; } });
})();
