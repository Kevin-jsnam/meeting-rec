(() => {
"use strict";
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const h = (tag, attrs = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "style") el.style.cssText = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k in el && typeof v !== "string") el[k] = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) el.append(c.nodeType ? c : String(c));
  return el;
};
const SVGNS = "http://www.w3.org/2000/svg";
const icon = (id, size = 22) => { const s = document.createElementNS(SVGNS, "svg"); s.setAttribute("width", size); s.setAttribute("height", size); const u = document.createElementNS(SVGNS, "use"); u.setAttribute("href", "#" + id); s.append(u); return s; };
const UNDEF = "미정";
const pad2 = (n) => String(n).padStart(2, "0");
const todayStr = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
const fmtDate = (s) => { if (!s) return ""; const [y, m, d] = s.split("-"); if (!d) return s; const wd = "일월화수목금토"[new Date(+y, m - 1, +d).getDay()]; return `${+m}월 ${+d}일 (${wd})`; };
const fmtFull = (t) => { const d = new Date(t); return `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일 ${d.getHours() < 12 ? "오전" : "오후"} ${(d.getHours() % 12) || 12}:${pad2(d.getMinutes())}`; };
const arr = (x) => Array.isArray(x) ? x.filter(v => v != null && v !== "") : [];
const str = (x, d = "") => (typeof x === "string" && x.trim()) ? x.trim() : d;
const store = { get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };
const MAX_TX = 75000;
const strip = (s) => String(s || "").replace(/==|!!|\^\^/g, "");
const escHtml = (s) => String(s || "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

const S = { meetings: [], actions: [], ideas: [], names: {}, tx: {}, pane: "home", sel: null, filter: "all", q: "", prefs: store.get("mn10.prefs"), af: "open" };
let db = null, sample = null, dict = null, dl = null, user = null, uid = null, canWrite = true, canImages = false;

/* ---------- 정리 기준 ---------- */
const DEFAULT_RULES = `[답 먼저]
- 맨 위 요약 첫 줄이 결론. 무슨 일이 있었고 이제 무엇을 해야 하는지 2~3줄에 함께 씀
- 요약 항목은 검토 과제 · 결론 · 검토 결과 · 향후 과제

[구조]
- 소제목은 '헤드: 결론 문장' (예: 현황: 신규 문의가 줄어 10월 매출 감소)
- 소제목만 이어 읽어도 흐름이 보이게 함
- MECE: 나눈 항목이 겹치거나 빠지지 않게 함
- 모든 사실 뒤에 '그래서 우리에게 무슨 의미인가'를 붙임

[문체]
- 개조식(~함, ~임, 명사형). 한 줄에 한 내용, 동사로 끝냄
- 보고서 용어 사용. 구어·비유·내부 작업 용어 쓰지 않음
- 괄호는 꼭 필요할 때만

[근거]
- 원문에 없는 사실·숫자는 만들지 않음
- 사실과 의견·가정을 구분하고, 추측은 '확인 필요'로 둠
- 숫자에는 비교 기준(전월·목표·계획 등)을 함께 씀

[실행]
- 할 일은 무엇을 · 누가 · 언제까지
- 담당·기한이 정해지지 않았으면 '미정'으로 두고 누가 정해야 하는지 적음
- 할 일은 긴급도 × 임팩트 4사분면으로 분류
- 무엇이 확인되면 판단이 바뀌는지 적음
- 최종 결정은 사용자. AI 추천을 확정처럼 쓰지 않음`;
const STYLES = [
  { k: "report", label: "보고서", hint: "요약 → 본문 → 결정 · 할 일 표. 그대로 보고에 올릴 수 있게", rule: "상사에게 그대로 올릴 수 있는 보고서 형식으로, 회의에 없던 사람이 읽어도 맥락을 알 수 있게 충분히 자세히 정리한다. 분량 기준: 30분 넘는 회의는 sections 5~7개, points 각 5~8개로 정리본 전체가 대본의 25~30% 분량(45분 회의면 공백 포함 6,000자 이상)이 되게 하고, 짧은 회의는 그에 비례해 줄인다. points 한 줄에는 사실과 함께 숫자·근거·발언자를 붙여 숫자·고유명사·일정·사례를 살리고, 누가 어떤 의견을 냈는지와 반대·우려 의견도 적는다. decisions의 why에는 그렇게 정한 근거를 구체적으로 적는다. findings는 3~5개. 요약하느라 디테일을 버리지 않는다." },
  { k: "action", label: "실행 계획", hint: "할 일을 순서 · 선결 조건 · 기한 중심으로 쪼갬", rule: "실행 계획 중심으로 정리한다. sections는 실행 순서(선결 조건 → 단계 → 완료 기준)로 구성하고, actions를 빠짐없이 작게 쪼갠다." },
  { k: "detail", label: "자세히", hint: "원문 내용을 최대한 살려 자세히. 세미나·강연·긴 회의용", rule: "원문 내용을 빠짐없이 자세히 정리한다. sections는 주제(세션·연사)별로 충분히 나누고(4~10개), points는 각 5~10개로 사례·숫자·고유명사·인용·방법론을 구체적으로 적는다. 요약하느라 디테일을 버리지 않는다. findings는 4~6개." },
  { k: "short", label: "짧게", hint: "핵심만. 메신저에 붙일 문안 포함", rule: "팀 공유용으로 짧게 정리한다. sections는 최대 2개, points는 각 2개 이내. share를 특히 잘 쓴다." },
];
const QUADS = {
  q1: { name: "지금 할 일", sub: "긴급 · 임팩트 큼" }, q2: { name: "계획할 일", sub: "덜 긴급 · 임팩트 큼" },
  q3: { name: "빨리 처리 · 위임", sub: "긴급 · 임팩트 작음" }, q4: { name: "보류", sub: "덜 긴급 · 임팩트 작음" },
};
const rulesText = () => str(S.prefs && S.prefs.rules) || DEFAULT_RULES;
const defStyle = () => (S.prefs && STYLES.some(s => s.k === S.prefs.style)) ? S.prefs.style : "report";

/* ---------- 레이아웃 ---------- */
const app = $("#app"), pane = $("#pane");
const narrow = () => app.classList.contains("narrow");
function fitLayout() { app.classList.toggle("narrow", window.innerWidth < 1000); }
window.addEventListener("resize", () => { fitLayout(); if (S.pane === "note" && N.ink) showInk(); }); fitLayout();
let toastT = 0;
function toast(msg, ms = 2600) { $$(".toast").forEach(t => t.remove()); const t = h("div", { class: "toast", role: "status" }, msg); pane.append(t); clearTimeout(toastT); toastT = setTimeout(() => t.remove(), ms); }
function setStatus(text, bad) { const s = $("#status"); s.textContent = text; s.hidden = !bad; }
function go(paneName, sel) {
  leaveMeeting(); leaveNote();
  app.classList.toggle("on-note", paneName === "note");
  app.classList.toggle("list-off", paneName === "note" && !listPinned());
  app.classList.remove("list-peek");
  S.pane = paneName; S.sel = sel == null ? null : sel;
  app.classList.toggle("pane-on", paneName !== "empty");
  closePop();
  renderList(); renderPane(true);
}
const listPinned = () => { try { return localStorage.getItem("mn.listPin") === "1"; } catch { return false; } };
const backBtn = () => S.pane === "home" ? h("button", { class: "back", type: "button", onclick: () => go("empty") }, icon("i-back", 20), "목록") : h("button", { class: "back", type: "button", onclick: () => go("home") }, icon("i-back", 20), "홈");
$$("[data-pane]").forEach(b => b.addEventListener("click", () => go(b.dataset.pane)));
$("#newBtn").addEventListener("click", (e) => openPop(e.currentTarget, [h("button", { type: "button", onclick: newMeeting }, "새 회의"), h("button", { type: "button", onclick: () => { closePop(); newNote(); } }, "새 메모")], "menu"));
$("#homeBtn").addEventListener("click", () => go("home"));
$("#q").addEventListener("input", (e) => { S.q = e.target.value.trim().toLowerCase(); renderList(); });

/* ---------- 목록 ---------- */
const isMeeting = (m) => m.kind !== "memo";
const when = (m) => m.updatedAt || m.createdAt || 0;
const firstLine = (t) => (t || "").split("\n").map(s => s.trim()).find(Boolean) || "";
const restText = (m) => { const t = (m.preview || "").split("\n").map(s => s.trim()).filter(Boolean); return t.slice(1).join(" ") || (m.report ? strip(m.report.summary.conclusion) : "") || arr(m.summary)[0] || ""; };
function dayGroup(t) {
  const d = new Date(t), now = new Date(); const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(d)) / 864e5);
  return diff <= 0 ? "오늘" : diff === 1 ? "어제" : diff < 7 ? "지난 7일" : diff < 30 ? "지난 30일" : `${d.getFullYear()}년 ${d.getMonth() + 1}월`;
}
function rowTime(t) { const d = new Date(t), g = dayGroup(t); return g === "오늘" ? `${d.getHours() < 12 ? "오전" : "오후"} ${(d.getHours() % 12) || 12}:${pad2(d.getMinutes())}` : g === "어제" ? "어제" : `${d.getMonth() + 1}. ${d.getDate()}.`; }
function renderList() {
  $("#lseg").replaceChildren(...[["all", "전체"], ["meeting", "회의"], ["memo", "메모"]].map(([k, l]) => h("button", { class: "pill", type: "button", "aria-pressed": String(S.filter === k), onclick: () => { S.filter = k; renderList(); } }, l)));
  $("#homeBtn").setAttribute("aria-current", String(S.pane === "home"));
  $$(".lfoot [data-pane]").forEach(b => b.setAttribute("aria-current", String(S.pane === b.dataset.pane)));
  $("#nA").textContent = S.actions.filter(a => !a.done).length || "";
  const rows = [...S.meetings].filter(m => {
    if (S.filter === "meeting" && !isMeeting(m)) return false;
    if (S.filter === "memo" && isMeeting(m)) return false;
    if (!S.q) return true;
    return [m.title, m.preview, m.report ? strip(m.report.summary.conclusion) : "", ...arr(m.summary)].join(" ").toLowerCase().includes(S.q);
  }).sort((a, b) => when(b) - when(a));
  const out = []; let g = "";
  for (const m of rows) {
    const gg = dayGroup(when(m)); if (gg !== g) { g = gg; out.push(h("div", { class: "lgroup" }, g)); }
    out.push(h("button", { class: "lrow", type: "button", "aria-current": String(S.pane === "note" && S.sel === m.id), onclick: () => go("note", m.id) },
      h("b", {}, m.title || (isMeeting(m) ? "제목 없는 회의" : "새 노트")),
      isMeeting(m) ? h("span", {}, h("em", {}, m.date === todayStr() ? (m.time ? ampm(m.time) : "오늘") : fmtDate(m.date).replace(/ \(.\)/, "")), meetingStatus(m).label.replace("✦ ", "") + " · " + meetingSub(m))
        : h("span", {}, h("em", {}, dayGroup(when(m)) === "오늘" ? rowTime(when(m)) : fmtDate(new Date(when(m) - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10)).replace(/ \(.\)/, "")), restText(m) || "추가 텍스트 없음")));
  }
  $("#lbody").replaceChildren(...(out.length ? out : [h("div", { class: "lempty" }, S.meetings.length ? "찾는 노트가 없습니다" : "오른쪽 위 연필 버튼으로 첫 노트를 만드세요")]));
}

/* ---------- 팝오버 ---------- */
let popEl = null;
function closePop() { if (popEl) { popEl.forEach(e => e.remove()); popEl = null; } }
function openPop(anchor, content, cls = "") {
  closePop();
  const r = anchor.getBoundingClientRect();
  const scrim = h("div", { class: "scrim", onpointerdown: closePop });
  const p = h("div", { class: "pop " + cls }, ...content);
  document.body.append(scrim, p);
  const w = p.offsetWidth, ph = p.offsetHeight, W = window.innerWidth, H = window.innerHeight;
  let top = r.bottom + 6; if (top + ph > H - 12) top = Math.max(12, r.top - ph - 6);
  p.style.top = top + "px";
  p.style.left = Math.max(12, Math.min(W - w - 12, r.left + r.width / 2 > W / 2 ? r.right - w : r.left)) + "px";
  popEl = [scrim, p];
  return p;
}

/* ---------- 노션식 블록 편집기 ---------- */
/* 저장은 마크다운 비슷한 글(제목 줄 + 줄마다 블록)로 해서 정리·복사·검색은 그대로 쓴다 */
const BT = { p: "텍스트", h1: "제목 1", h2: "제목 2", h3: "제목 3", ul: "글머리 기호 목록", ol: "번호 목록", todo: "할 일 목록", tog: "토글 목록", quote: "인용", call: "콜아웃", code: "코드", hr: "구분선" };
const BIC = { p: "Aa", h1: "H1", h2: "H2", h3: "H3", ul: "•", ol: "1.", todo: "☑", tog: "▸", quote: "❝", call: "💡", code: "</>", hr: "—" };
const BKW = { p: "text 텍스트 본문 글", h1: "h1 heading 제목1 큰제목", h2: "h2 heading 제목2 중간제목", h3: "h3 heading 제목3 작은제목", ul: "bullet list ul 글머리 기호 목록 점", ol: "numbered list ol 번호 목록 숫자", todo: "todo checkbox 할일 할 일 체크", tog: "toggle 토글 접기 펼치기", quote: "quote 인용", call: "callout 콜아웃 강조 상자", code: "code 코드", hr: "divider hr 구분선 가로선 선" };
const BPH = { h1: "제목 1", h2: "제목 2", h3: "제목 3", ul: "목록", ol: "목록", todo: "할 일", tog: "토글", quote: "인용", call: "내용을 적으세요", code: "코드" };
const BKEYS = ["p", "h1", "h2", "h3", "ul", "ol", "todo", "tog", "quote", "call", "code", "hr"];
const LISTY = new Set(["ul", "ol", "todo"]);
const EDS = new Set();
function flushEds() { EDS.forEach(e => { if (!e.el.isConnected) EDS.delete(e); else e.flush(); }); }

/* 글 ↔ 블록 */
function mdInline(s) {
  const codes = [];
  let t = escHtml(s).replace(/`([^`\n]+)`/g, (_, c) => { codes.push(c); return "\u0001" + (codes.length - 1) + "\u0001"; });
  t = t.replace(/\*\*([^*\n]+?)\*\*/g, "<b>$1</b>")
    .replace(/(^|[^*])\*([^*\s][^*\n]*?)\*(?!\*)/g, "$1<i>$2</i>")
    .replace(/~~([^~\n]+?)~~/g, "<s>$1</s>")
    .replace(/==([^=\n]+?)==/g, "<mark>$1</mark>")
    .replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)"]+)\)/g, (_, a, u) => `<a href="${u}" target="_blank" rel="noopener noreferrer">${a}</a>`);
  return t.replace(/\u0001(\d+)\u0001/g, (_, i) => "<code>" + codes[+i] + "</code>");
}
const wrapMd = (m, s) => { const a = s.match(/^\s*/)[0], z = s.match(/\s*$/)[0]; return a + m + s.trim() + m + z; };
function inlineMd(node, plain) {
  let o = "";
  node.childNodes.forEach(c => {
    if (c.nodeType === 3) { o += c.data; return; }
    if (c.nodeType !== 1) return;
    const tg = c.tagName;
    if (tg === "BR") { o += "\n"; return; }
    const inner = inlineMd(c, plain);
    if (tg === "DIV" || tg === "P") { o += (o && !o.endsWith("\n") ? "\n" : "") + inner; return; }
    if (plain || !inner.trim()) { o += inner; return; }
    if (tg === "B" || tg === "STRONG" || (tg === "SPAN" && /bold|[6-9]00/.test(c.style.fontWeight))) o += wrapMd("**", inner);
    else if (tg === "I" || tg === "EM") o += wrapMd("*", inner);
    else if (tg === "S" || tg === "STRIKE" || tg === "DEL") o += wrapMd("~~", inner);
    else if (tg === "CODE") o += "`" + c.textContent.replace(/`/g, "'") + "`";
    else if (tg === "MARK") o += wrapMd("==", inner);
    else if (tg === "A" && /^https?:/i.test(c.getAttribute("href") || "")) o += `[${inner}](${c.getAttribute("href")})`;
    else o += inner;
  });
  return o.replace(/​/g, "").replace(/ /g, " ");
}
function parseBlocks(text, title) {
  const L = String(text || "").replace(/\r/g, "").replace(/\t/g, "  ").split("\n"), out = [];
  if (title) out.push({ t: "p", ttl: true, ind: 0, x: mdInline((L.shift() || "").trim()) });
  if (L.length === 1 && L[0] === "" && title) L.length = 0;
  for (let k = 0; k < L.length; k++) {
    const raw = L[k], sp = raw.match(/^ */)[0].length, ind = Math.min(8, Math.floor(sp / 2)), s = raw.slice(sp);
    let m;
    if ((m = s.match(/^```(.*)$/))) {
      const body = []; k++;
      while (k < L.length && L[k].trim() !== "```") { const l = L[k]; body.push(l.slice(Math.min(sp, l.match(/^ */)[0].length))); k++; }
      const tx = body.join("\n");
      out.push({ t: "code", ind, x: escHtml(tx).replace(/\n/g, "<br>") + (tx.endsWith("\n") ? "<br>" : ""), lang: m[1].trim() }); continue;
    }
    if (/^(---|\*\*\*|___)$/.test(s.trim())) out.push({ t: "hr", ind, x: "" });
    else if ((m = s.match(/^(#{1,3}) (.*)$/))) out.push({ t: "h" + m[1].length, ind, x: mdInline(m[2]) });
    else if ((m = s.match(/^\[( |x|X)\] ?(.*)$/))) out.push({ t: "todo", ind, chk: m[1] !== " ", x: mdInline(m[2]) });
    else if ((m = s.match(/^[-*+•] (.*)$/))) out.push({ t: "ul", ind, x: mdInline(m[1]) });
    else if ((m = s.match(/^\d{1,3}[.)] (.*)$/))) out.push({ t: "ol", ind, x: mdInline(m[1]) });
    else if ((m = s.match(/^([▸▾▶▼]) ?(.*)$/))) out.push({ t: "tog", ind, open: /[▾▼]/.test(m[1]), x: mdInline(m[2]) });
    else if ((m = s.match(/^> ?(.*)$/))) out.push({ t: "quote", ind, x: mdInline(m[1]) });
    else if ((m = s.match(/^💡 ?(.*)$/))) out.push({ t: "call", ind, x: mdInline(m[1]) });
    else out.push({ t: "p", ind, x: mdInline(s.startsWith("\\") ? s.slice(1) : s) });
  }
  if (out.length === (title ? 1 : 0)) out.push({ t: "p", ind: 0, x: "" });
  return out;
}
const ESC_P = /^(#{1,3} |[-*+•] |\d{1,3}[.)] |\[( |x|X)\]|[▸▾▶▼]|>|💡|```|(---|\*\*\*|___)\s*$|\\)/;
function blocksMd(list) {
  const out = [], num = [], base = list.length ? Math.min(...list.map(b => b.ind)) : 0;
  for (const b of list) {
    const pre = "  ".repeat(Math.max(0, b.ind - base));
    if (b.t === "ol") { num.length = b.ind + 1; num[b.ind] = (num[b.ind] || 0) + 1; } else num.length = Math.min(num.length, b.ind);
    if (b.ttl) { out.push(b.bx ? inlineMd(b.bx).replace(/\n/g, " ").trim() : ""); continue; }
    if (b.t === "hr") { out.push(pre + "---"); continue; }
    if (b.t === "code") {
      let tx = b.bx ? inlineMd(b.bx, true) : ""; if (tx.endsWith("\n")) tx = tx.slice(0, -1);
      out.push(pre + "```" + (b.lang || ""), ...tx.split("\n").map(l => pre + l), pre + "```"); continue;
    }
    const lines = (b.bx ? inlineMd(b.bx) : "").replace(/\n+$/, "").split("\n");
    let first = lines.shift();
    const mk = { p: "", h1: "# ", h2: "## ", h3: "### ", ul: "- ", ol: num[b.ind] + ". ", todo: b.chk ? "[x] " : "[ ] ", tog: b.open ? "▾ " : "▸ ", quote: "> ", call: "💡 " }[b.t] || "";
    if (b.t === "p" && ESC_P.test(first)) first = "\\" + first;
    out.push(pre + mk + first, ...lines.map(l => pre + l));
  }
  return out.join("\n");
}
function plainMd(t) {
  return String(t || "").split("\n").map(l => l.replace(/^\s*(#{1,3} |[-*+•] |\d{1,3}[.)] |\[( |x|X)\] ?|[▸▾] ?|> ?|💡 ?|\\)/, "").replace(/^\s*(```.*|---)\s*$/, ""))
    .join("\n").replace(/\*\*|~~|==|`/g, "").replace(/\[([^\]]+)\]\(https?:[^)]+\)/g, "$1");
}

/* 커서 */
const selR = () => { const s = getSelection(); return s && s.rangeCount ? s.getRangeAt(0) : null; };
function offOf(bx, node, off) { const r = document.createRange(); r.selectNodeContents(bx); try { r.setEnd(node, off); } catch { return 0; } return r.toString().length; }
function caretIn(bx) { const r = selR(); if (!r || !bx.contains(r.startContainer)) return -1; return offOf(bx, r.startContainer, r.startOffset); }
function pointAt(bx, off) { const w = document.createTreeWalker(bx, NodeFilter.SHOW_TEXT); let n, left = off; while ((n = w.nextNode())) { if (left <= n.data.length) return [n, left]; left -= n.data.length; } return null; }
function putCaret(bx, off) {
  try { bx.focus({ preventScroll: true }); } catch { bx.focus(); }
  const r = document.createRange(), p = off != null && off >= 0 ? pointAt(bx, off) : null;
  if (p) r.setStart(p[0], p[1]); else { r.selectNodeContents(bx); r.collapse(off === 0); }
  r.collapse(true);
  const s = getSelection(); s.removeAllRanges(); s.addRange(r);
  const rr = bx.getBoundingClientRect(); if (rr.top < 60 || rr.bottom > window.innerHeight - 20) bx.scrollIntoView({ block: "nearest" });
}
function caretRect() { const r = selR(); if (!r) return null; const rs = r.getClientRects(); let rc = rs.length ? rs[rs.length - 1] : r.getBoundingClientRect(); if (!rc || (!rc.width && !rc.height && !rc.top)) { const n = r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentElement; rc = n.getBoundingClientRect(); } return rc; }
function onEdge(bx, top) {
  const r = selR(); if (!r || !r.collapsed) return false;
  if (!bx.textContent) return true;
  const rc = caretRect(), br = bx.getBoundingClientRect(), lh = parseFloat(getComputedStyle(bx).lineHeight) || 24;
  if (!rc || (!rc.top && !rc.bottom)) return true;
  return top ? rc.top < br.top + lh * 0.8 : rc.bottom > br.bottom - lh * 0.8;
}
function delChars(bx, a, z) { const p = pointAt(bx, a), q = pointAt(bx, z); if (!p || !q) return; const r = document.createRange(); r.setStart(p[0], p[1]); r.setEnd(q[0], q[1]); r.deleteContents(); }

/* 슬래시 메뉴 · 선택 막대 (화면에 하나) */
const SL = { open: false, ed: null, b: null, at: 0, i: 0, list: [], el: null };
const BUB = { el: null, t: 0, link: null };

function blockEd(o) {
  const ro = !!o.ro;
  const el = h("div", { class: "bed" + (o.compact ? " compact" : "") + (o.title ? " hasttl" : "") + (ro ? " ro" : ""), tabindex: "-1", "aria-label": o.label || "편집기" });
  let B = [], tmr = 0, last = null, U = [], R = [], ut = 0, sel = null, drag = null;
  const E = { el, o };

  /* 그리기 */
  function mkRow(b) {
    const row = h("div", { class: "bk" });
    b.el = row; b.bx = null; row._b = b;
    if (!o.compact && !ro && !b.ttl) {
      const add = h("button", { type: "button", class: "b-add", tabindex: "-1", "aria-label": "아래에 블록 추가", title: "아래에 블록 추가" }, "+");
      const hd = h("button", { type: "button", class: "b-h", tabindex: "-1", "aria-label": "블록 메뉴", title: "눌러서 메뉴 · 끌어서 옮기기" }, h("span", {}, "⋮⋮"));
      add.addEventListener("pointerdown", e => e.preventDefault());
      add.addEventListener("click", () => addBelow(B.indexOf(b)));
      bindHandle(hd, b);
      row.append(h("div", { class: "bg", contenteditable: "false" }, add, hd));
    }
    if (b.t === "hr") { row.append(h("div", { class: "bhr", onclick: () => { const i = B.indexOf(b); selBlocks(i, i); } }, h("hr"))); return row; }
    if (b.t === "todo") row.append(h("button", { type: "button", class: "bm bchk", tabindex: "-1", "aria-label": "완료 표시", disabled: ro, onclick: () => { snap(); b.chk = !b.chk; paint(b); change(); } }));
    else if (b.t === "tog") row.append(h("button", { type: "button", class: "bm btog", tabindex: "-1", "aria-label": "펼치기 접기", onclick: () => { b.open = !b.open; draw(); change(); } }, h("span", {}, "▶")));
    else if (b.t === "ul") row.append(h("span", { class: "bm bul", "aria-hidden": "true" }, h("i")));
    else if (b.t === "ol") row.append(h("span", { class: "bm bol", "aria-hidden": "true" }));
    else if (b.t === "call") row.append(h("span", { class: "bm bcall", "aria-hidden": "true" }, "💡"));
    const bx = h("div", { class: "bx", contenteditable: ro ? "false" : "true", spellcheck: "false", role: "textbox", "aria-label": b.ttl ? "제목" : BT[b.t] });
    bx.innerHTML = b.x || ""; b.bx = bx; bx._b = b;
    row.append(bx);
    if (b.t === "tog" && !ro) row.append(h("button", { type: "button", class: "tkid", tabindex: "-1", hidden: true, onclick: () => { const i = B.indexOf(b); snap(); B.splice(i + 1, 0, { t: "p", ind: b.ind + 1, x: "" }); draw(); change(); focusB(i + 1, 0); } }, "빈 토글입니다. 눌러서 안에 적으세요"));
    return row;
  }
  function paint(b, next) {
    const row = b.el;
    row.className = "bk t-" + b.t + (b.ttl ? " ttl" : "") + (b.chk ? " done" : "") + (b.open ? " open" : "");
    row.style.setProperty("--ind", b.ind);
    if (b.bx) b.bx.dataset.ph = b.ttl ? (o.ph || "제목 없음") : b.t === "p" ? (o.compact ? (o.ph || "") : (o.bodyPh && bodySolo() ? o.bodyPh : "글을 쓰거나 ‘/’를 눌러 블록 넣기")) : BPH[b.t] || "";
    if (b.t === "tog") { const k = row.querySelector(".tkid"); if (k) k.hidden = !(b.open && !(next && next.ind > b.ind)); }
  }
  const bodySolo = () => B.filter(b => !b.ttl).length === 1;
  function draw() {
    let hide = Infinity; const num = [];
    B.forEach((b, i) => {
      if (!b.el) mkRow(b);
      const hid = b.ind > hide; if (!hid) hide = b.t === "tog" && !b.open ? b.ind : Infinity;
      b.el.hidden = hid;
      if (b.t === "ol") { num.length = b.ind + 1; num[b.ind] = (num[b.ind] || 0) + 1; b.el.querySelector(".bol").textContent = num[b.ind] + "."; } else num.length = Math.min(num.length, b.ind);
      paint(b, B[i + 1]);
    });
    let prev = null;
    for (const b of B) { const want = prev ? prev.nextSibling : el.firstChild; if (want !== b.el) el.insertBefore(b.el, want); prev = b.el; }
    if (prev) while (prev.nextSibling) prev.nextSibling.remove(); else el.replaceChildren();
    el.classList.toggle("solo", bodySolo() && !B.some(b => !b.ttl && (b.bx ? b.bx.textContent : b.x)));
    paintSel();
  }
  const md = () => blocksMd(B);
  function load(text) { B.forEach(b => b.el && b.el.remove()); B = parseBlocks(text, o.title); draw(); last = md(); }
  function change() { if (ro) return; clearTimeout(tmr); tmr = setTimeout(emit, o.compact ? 60 : 220); }
  function emit() { tmr = 0; const v = md(); if (v !== last) { last = v; o.onChange && o.onChange(v); } }

  /* 되돌리기 */
  const curPos = () => { const a = document.activeElement, b = a && a._b; return b && B.includes(b) ? [B.indexOf(b), caretIn(a)] : null; };
  function snap() { const s = { md: md(), c: curPos() }; const top = U[U.length - 1]; if (top && top.md === s.md) return; U.push(s); if (U.length > 120) U.shift(); R = []; }
  function undo(redo) {
    const from = redo ? R : U, to = redo ? U : R, now = { md: md(), c: curPos() };
    let s = from.pop(); while (s && s.md === now.md) s = from.pop();
    if (!s) return;
    to.push(now); load(s.md); change();
    const c = s.c || now.c; if (c) focusB(Math.min(c[0], B.length - 1), c[1]);
  }

  /* 구조 */
  const sub = (i) => { let j = i + 1; while (j < B.length && B[j].ind > B[i].ind) j++; return j; };
  const vis = (i) => B[i] && !B[i].el.hidden;
  const prevVis = (i) => { for (let j = i - 1; j >= 0; j--) if (vis(j)) return j; return -1; };
  const nextVis = (i) => { for (let j = i + 1; j < B.length; j++) if (vis(j)) return j; return -1; };
  function focusB(i, off) {
    const b = B[i]; if (!b) return;
    if (b.el.hidden) { reveal(i); draw(); }
    if (b.t === "hr") { selBlocks(i, i); return; }
    putCaret(b.bx, off);
  }
  function reveal(i) { let ind = B[i].ind; for (let k = i - 1; k >= 0 && ind > 0; k--) if (B[k].ind < ind) { if (B[k].t === "tog") B[k].open = true; ind = B[k].ind; } }
  function rebuild(b) { if (b.bx) b.x = b.bx.innerHTML; if (b.el) b.el.remove(); b.el = null; b.bx = null; }
  function setType(i, t, off) {
    const b = B[i]; if (!b || b.ttl) return;
    const keep = off != null ? off : (b.bx ? caretIn(b.bx) : -1);
    if (b.bx) b.x = b.bx.innerHTML;
    if (t === "code" && b.t !== "code") b.x = escHtml(b.bx ? b.bx.textContent : "");
    if (b.t === "code" && t !== "code") b.x = escHtml(b.bx ? inlineMd(b.bx, true).replace(/\n+$/, "") : "").replace(/\n/g, "<br>");
    b.t = t; if (t === "todo") b.chk = false; if (t === "tog") b.open = true;
    rebuild(b); b.x = b.x || ""; if (t === "hr") b.x = "";
    if (t === "hr" && !B[i + 1]) B.push({ t: "p", ind: b.ind, x: "" });
    draw(); change();
    if (t === "hr") focusB(i + 1, 0); else focusB(i, keep < 0 ? -1 : keep);
  }
  function shift(i, d, keepFocus = true) {
    const b = B[i]; if (!b || b.ttl) return false;
    const end = sub(i);
    if (d > 0) { const p = B[i - 1]; if (!p || p.ttl || b.ind > p.ind) return false; }
    else if (b.ind === 0) return false;
    const off = keepFocus && b.bx ? caretIn(b.bx) : -1;
    for (let k = i; k < end; k++) B[k].ind = Math.max(0, B[k].ind + d);
    if (d > 0) reveal(i);
    draw(); change();
    if (keepFocus && off >= 0) focusB(i, off);
    return true;
  }
  function addBelow(i) {
    snap();
    const b = B[i], at = b.t === "tog" && b.open ? i + 1 : sub(i), ind = b.t === "tog" && b.open ? b.ind + 1 : b.ind;
    if (b.t === "p" && b.bx && !b.bx.textContent) { focusB(i, 0); insertSlash(b); return; }
    B.splice(at, 0, { t: "p", ind, x: "" }); draw(); change(); focusB(at, 0); insertSlash(B[at]);
  }
  function insertSlash(b) { setTimeout(() => { putCaret(b.bx, 0); document.execCommand("insertText", false, "/"); if (!SL.open) openSlash(b, Math.max(0, caretIn(b.bx) - 1)); }, 0); }
  function moveBlock(i, d) {
    const b = B[i]; if (!b || b.ttl) return;
    const end = sub(i), seg = B.slice(i, end), off = b.bx ? caretIn(b.bx) : -1;
    let t;
    if (d < 0) { const j = prevVis(i); if (j < 0 || B[j].ttl) return; let k = j; while (k > 0 && B[k].ind > b.ind) k--; t = B[k].ind < b.ind ? j : k; if (B[t] && B[t].ttl) return; }
    else { const j = end < B.length ? end : -1; if (j < 0) return; t = sub(j); }
    snap();
    B.splice(i, seg.length);
    const ti = d < 0 ? t : t - seg.length;
    B.splice(ti, 0, ...seg); draw(); change();
    if (b.t !== "hr") focusB(B.indexOf(b), off);
  }
  function dup(i) {
    const end = sub(i); snap();
    const copy = B.slice(i, end).map(b => ({ t: b.t, ind: b.ind, chk: b.chk, open: b.open, lang: b.lang, x: b.bx ? b.bx.innerHTML : b.x }));
    B.splice(end, 0, ...copy); draw(); change(); focusB(end, -1);
  }
  function delRange(a, z) {
    if (B[a] && B[a].ttl) { if (B[a].bx) B[a].bx.innerHTML = ""; a++; }
    if (z < a) { draw(); change(); return; }
    snap(); B.splice(a, z - a + 1);
    if (!B.some(b => !b.ttl)) B.push({ t: "p", ind: 0, x: "" });
    draw(); change();
    let f = a > 0 ? Math.min(a - 1, B.length - 1) : 0; if (B[f].t === "hr" && B[f + 1]) f++;
    focusB(f, a > 0 ? -1 : 0);
  }

  /* 키 */
  function enterAt(b) {
    const i = B.indexOf(b), bx = b.bx; if (i < 0 || !bx) return;
    snap();
    if (b.t === "code") {
      const atEnd = caretIn(bx) >= bx.textContent.length, tx = inlineMd(bx, true);
      if (atEnd && /\n\n$/.test(tx)) { for (let k = 0; k < 2 && bx.lastChild && bx.lastChild.nodeName === "BR"; k++) bx.lastChild.remove(); B.splice(i + 1, 0, { t: "p", ind: b.ind, x: "" }); draw(); change(); focusB(i + 1, 0); return; }
      lineBreak(bx); change(); return;
    }
    const empty = !bx.textContent.trim();
    if (empty && b.t !== "p" && !b.ttl && !b.t.startsWith("h")) { if (b.ind > 0 && LISTY.has(b.t)) shift(i, -1); else setType(i, "p", 0); return; }
    const r = selR(); if (!r) return;
    if (!r.collapsed) r.deleteContents();
    const off = caretIn(bx), len = bx.textContent.length;
    if (off === 0 && len > 0 && !b.ttl) {
      B.splice(i, 0, { t: LISTY.has(b.t) || b.t === "tog" ? b.t : "p", ind: b.ind, x: "", open: b.t === "tog" ? false : undefined });
      draw(); change(); focusB(i + 1, 0); return;
    }
    const rr = document.createRange(); rr.setStart(r.startContainer, r.startOffset); rr.setEnd(bx, bx.childNodes.length);
    const tmp = document.createElement("div"); tmp.append(rr.extractContents());
    const tail = tmp.textContent ? tmp.innerHTML : "";
    if (!bx.textContent) bx.innerHTML = "";
    let at = i + 1, nb;
    if (b.ttl) nb = { t: "p", ind: 0, x: tail };
    else if (b.t === "tog") { if (b.open) nb = { t: "p", ind: b.ind + 1, x: tail }; else { at = sub(i); nb = { t: "tog", ind: b.ind, open: false, x: tail }; } }
    else if (LISTY.has(b.t)) nb = { t: b.t, ind: b.ind, x: tail, chk: false };
    else nb = { t: "p", ind: b.ind, x: tail };
    B.splice(at, 0, nb); draw(); change(); focusB(at, 0);
  }
  function lineBreak(bx) {
    if (!document.execCommand("insertLineBreak")) { const r = selR(); if (!r) return; r.deleteContents(); const br = document.createElement("br"); r.insertNode(br); r.setStartAfter(br); r.collapse(true); const s = getSelection(); s.removeAllRanges(); s.addRange(r); }
    if (bx.lastChild && bx.lastChild.nodeName !== "BR" && bx.innerHTML.endsWith("<br>") === false) { /* 끝 줄 보이게 */ }
  }
  function backAt(i) {
    const b = B[i]; if (!b || b.ttl) return;
    if (b.t !== "p") { snap(); setType(i, "p", 0); return; }
    if (b.ind > 0) { snap(); shift(i, -1); return; }
    const j = prevVis(i); if (j < 0) return;
    snap();
    const p = B[j];
    if (p.t === "hr") { B.splice(j, 1); draw(); change(); focusB(j, 0); return; }
    const at = p.bx.textContent.length;
    if (p.t === "code") { const t = b.bx.textContent; if (t) p.bx.append(document.createTextNode(t)); }
    else while (b.bx.firstChild) p.bx.append(b.bx.firstChild);
    B.splice(i, 1); draw(); change(); focusB(j, at);
  }
  function mergeNext(i) {
    const b = B[i], j = nextVis(i); if (j < 0) return;
    const n = B[j]; snap();
    if (n.t === "hr") { B.splice(j, 1); draw(); change(); return; }
    const at = b.bx.textContent.length;
    if (b.t === "code" || n.t === "code") { const t = n.bx.textContent; if (t) b.bx.append(document.createTextNode(t)); }
    else while (n.bx.firstChild) b.bx.append(n.bx.firstChild);
    B.splice(j, 1); draw(); change(); focusB(i, at);
  }
  function onKey(e) {
    const bx = e.target.closest && e.target.closest(".bx"); if (!bx || !bx._b) return;
    const b = bx._b, i = B.indexOf(b), mod = e.ctrlKey || e.metaKey, k = e.key;
    if (SL.open && SL.ed === E && slashKey(e)) return;
    if (mod && !e.shiftKey && (k === "z" || k === "Z")) { e.preventDefault(); undo(false); return; }
    if (mod && (k === "y" || k === "Y" || (e.shiftKey && (k === "z" || k === "Z")))) { e.preventDefault(); undo(true); return; }
    if (mod && k === "Enter") return;
    if (e.isComposing || k === "Process") return;
    if (e.keyCode === 229) { if (k === "Enter" && !e.shiftKey) { e.preventDefault(); setTimeout(() => enterAt(b), 0); } return; }
    const r = selR(), col = r && r.collapsed;
    if (k === "Enter") { e.preventDefault(); if (e.shiftKey) { snap(); lineBreak(bx); change(); } else enterAt(b); return; }
    if (k === "Tab") { e.preventDefault(); if (!b.ttl) { snap(); shift(i, e.shiftKey ? -1 : 1); } return; }
    if (k === "Backspace" && col && caretIn(bx) === 0 && !mod) { e.preventDefault(); backAt(i); return; }
    if (k === "Delete" && col && caretIn(bx) >= bx.textContent.length) { e.preventDefault(); mergeNext(i); return; }
    if (!e.shiftKey && !mod && !e.altKey) {
      if (k === "ArrowUp" && onEdge(bx, true)) { const j = prevVis(i); if (j >= 0 && B[j].t !== "hr") { e.preventDefault(); focusB(j, -1); } return; }
      if (k === "ArrowDown" && onEdge(bx, false)) { const j = nextVis(i); if (j >= 0 && B[j].t !== "hr") { e.preventDefault(); focusB(j, 0); } return; }
      if (k === "ArrowLeft" && col && caretIn(bx) === 0) { const j = prevVis(i); if (j >= 0 && B[j].t !== "hr") { e.preventDefault(); focusB(j, -1); } return; }
      if (k === "ArrowRight" && col && caretIn(bx) >= bx.textContent.length) { const j = nextVis(i); if (j >= 0 && B[j].t !== "hr") { e.preventDefault(); focusB(j, 0); } return; }
    }
    if (k === "Escape") { e.preventDefault(); bx.blur(); selBlocks(i, i); return; }
    if (mod && (k === "a" || k === "A") && !o.compact) { const s = selR(); if (!bx.textContent || (s && s.toString().length >= bx.textContent.length)) { e.preventDefault(); bx.blur(); selBlocks(0, B.length - 1); } return; }
    if (mod && e.shiftKey && (k === "ArrowUp" || k === "ArrowDown")) { e.preventDefault(); moveBlock(i, k === "ArrowUp" ? -1 : 1); return; }
    if (mod && (k === "d" || k === "D") && !b.ttl) { e.preventDefault(); dup(i); return; }
    if (mod && e.altKey && /^Digit[0-9]$/.test(e.code)) { const t = ["p", "h1", "h2", "h3", "todo", "ul", "ol", "tog", "code", "quote"][+e.code.slice(5)]; if (t && !b.ttl) { e.preventDefault(); snap(); setType(i, t); } return; }
    if (b.t === "code") { if (mod && /^[biuek]$/i.test(k)) e.preventDefault(); return; }
    if (mod && (k === "u" || k === "U")) { e.preventDefault(); return; }
    if (mod && (k === "e" || k === "E")) { e.preventDefault(); snap(); wrapTag("code"); return; }
    if (mod && e.shiftKey && (k === "s" || k === "S" || k === "x" || k === "X")) { e.preventDefault(); snap(); document.execCommand("strikeThrough"); change(); return; }
    if (mod && e.shiftKey && (k === "h" || k === "H")) { e.preventDefault(); snap(); wrapTag("mark"); return; }
    if (mod && (k === "k" || k === "K")) { e.preventDefault(); const s = selR(); if (s && !s.collapsed) { bubCheck(true); bubLink(); } return; }
  }
  function onBefore(e) {
    if (ro) return;
    if (e.inputType === "historyUndo" || e.inputType === "historyRedo") { e.preventDefault(); undo(e.inputType === "historyRedo"); return; }
    const now = Date.now(); if (now - ut > 1200) snap(); ut = now;
  }
  function onInput(e) {
    const bx = e.target.closest && e.target.closest(".bx"); if (!bx || !bx._b) return;
    const b = bx._b, i = B.indexOf(b);
    if (!bx.textContent && bx.childNodes.length === 1 && bx.firstChild.nodeName === "BR") bx.innerHTML = "";
    if (b.t === "p" && !b.ttl) { const solo = bodySolo(); el.classList.toggle("solo", solo && !bx.textContent); }
    change();
    if (SL.open && SL.ed === E) slashUpd();
    if (e.isComposing || e.inputType !== "insertText" || ro) return;
    const d = e.data || "", off = caretIn(bx), before = bx.textContent.slice(0, off).replace(/ /g, " ").replace(/​/g, "");
    if (d === "/" && !o.noSlash && (off === 1 || /\s/.test(before[off - 2] || ""))) { openSlash(b, off - 1); return; }
    if (b.t === "p" && !b.ttl) {
      let m, t = null, chk = false;
      if (d === " " && (m = before.match(/^(#{1,3}|[-*+•]|\d{1,3}[.)]|\[ ?\]|\[[xX]\]|>|["“”]) $/))) {
        const p = m[1]; t = p[0] === "#" ? "h" + p.length : /^[-*+•]$/.test(p) ? "ul" : /^\d/.test(p) ? "ol" : p[0] === "[" ? "todo" : p === ">" ? "tog" : "quote";
        chk = /x/i.test(p);
        if (t.startsWith("h") && o.compact) t = null;
      } else if (d === "`" && before === "```") t = "code";
      else if ((d === "-" || d === "—") && /^(---|—-|-—)$/.test(before) && bx.textContent.length === before.length) t = "hr";
      if (t) {
        snap();
        delChars(bx, 0, before.length);
        if (t === "hr") { setType(i, "hr"); return; }
        setType(i, t, 0); if (chk) { B[i].chk = true; paint(B[i], B[i + 1]); change(); }
        return;
      }
    }
    if (b.t !== "code" && "*`~=".includes(d)) inlineAuto();
  }
  function inlineAuto() {
    const r = selR(); if (!r || !r.collapsed || r.startContainer.nodeType !== 3) return;
    const n = r.startContainer, before = n.data.slice(0, r.startOffset);
    const pats = [[/\*\*([^*\s](?:[^*]*[^*\s])?)\*\*$/, "b"], [/~~([^~\s](?:[^~]*[^~\s])?)~~$/, "s"], [/==([^=\s](?:[^=]*[^=\s])?)==$/, "mark"], [/`([^`]+)`$/, "code"], [/(?:^|[^*])\*([^*\s](?:[^*]*[^*\s])?)\*$/, "i"]];
    for (const [re, tg] of pats) {
      const m = before.match(re); if (!m) continue;
      const full = tg === "i" && m[0][0] !== "*" ? m[0].slice(1) : m[0];
      snap();
      const rest = n.splitText(r.startOffset - full.length); rest.splitText(full.length);
      const x = document.createElement(tg); x.textContent = m[1]; rest.replaceWith(x);
      const z = document.createTextNode("​"); x.after(z);
      const rr = document.createRange(); rr.setStart(z, 1); rr.collapse(true); const s = getSelection(); s.removeAllRanges(); s.addRange(rr);
      change(); return;
    }
  }
  function onPaste(e) {
    const bx = e.target.closest && e.target.closest(".bx"); if (!bx || !bx._b || ro) return;
    const t = e.clipboardData && e.clipboardData.getData("text/plain"); e.preventDefault();
    if (!t) return;
    const b = bx._b, i = B.indexOf(b), txt = t.replace(/\r/g, "");
    snap();
    if (b.t === "code" || !txt.includes("\n") || o.single) { document.execCommand("insertText", false, b.t === "code" ? txt : txt.replace(/\n+/g, " ")); change(); return; }
    const sr = selR(); sr.deleteContents();
    const rr = document.createRange(); rr.setStart(sr.startContainer, sr.startOffset); rr.setEnd(bx, bx.childNodes.length);
    const tmp = document.createElement("div"); tmp.append(rr.extractContents());
    const nb = parseBlocks(txt, false);
    while (nb.length > 1 && nb[nb.length - 1].t === "p" && !nb[nb.length - 1].x) nb.pop();
    nb.forEach(x => { x.ind += b.ind; });
    let lastB;
    if (!bx.textContent && !b.ttl) { B.splice(i, 1, ...nb); b.el.remove(); lastB = nb[nb.length - 1]; }
    else { bx.insertAdjacentHTML("beforeend", nb[0].t === "code" ? nb[0].x.replace(/<br>/g, " ") : nb[0].x); B.splice(i + 1, 0, ...nb.slice(1)); lastB = nb.length > 1 ? nb[nb.length - 1] : b; }
    draw();
    const at = lastB.bx ? lastB.bx.textContent.length : 0;
    if (lastB.bx && tmp.textContent) lastB.bx.insertAdjacentHTML("beforeend", tmp.innerHTML);
    change(); focusB(B.indexOf(lastB), at);
  }

  /* 블록 선택 */
  function selBlocks(a, z) { sel = [Math.min(a, z), Math.max(a, z), a]; paintSel(); try { el.focus({ preventScroll: true }); } catch { el.focus(); } const s = getSelection(); s && s.removeAllRanges(); closeSlash(); hideBub(); }
  function paintSel() { B.forEach((b, k) => b.el && b.el.classList.toggle("bsel", !!sel && k >= sel[0] && k <= sel[1])); }
  function clearSel() { if (!sel) return; sel = null; paintSel(); }
  function selRange() { return [sel[0], Math.max(sel[1], sub(sel[1]) - 1)]; }
  el.addEventListener("keydown", (e) => {
    if (e.target !== el || !sel) return;
    e.stopPropagation();
    const k = e.key, mod = e.ctrlKey || e.metaKey;
    if (k === "Escape") { e.preventDefault(); clearSel(); return; }
    if ((k === "Backspace" || k === "Delete") && !ro) { e.preventDefault(); const [a, z] = selRange(); sel = null; delRange(a, z); return; }
    if (k === "Enter") { e.preventDefault(); const a = sel[0]; clearSel(); if (B[a].t !== "hr") focusB(a, -1); return; }
    if (k === "ArrowUp" || k === "ArrowDown") {
      e.preventDefault(); const d = k === "ArrowUp" ? -1 : 1;
      if (mod && !ro) { const a = sel[0]; clearSel(); moveBlock(a, d); const j = B.findIndex(x => x === B[a]); void j; return; }
      if (e.shiftKey) { const piv = sel[2], end = piv === sel[0] ? sel[1] : sel[0], ne = d < 0 ? prevVis(end) : nextVis(end); if (ne >= 0) { sel = [Math.min(piv, ne), Math.max(piv, ne), piv]; paintSel(); } }
      else { const j = d < 0 ? prevVis(sel[0]) : nextVis(sel[1]); if (j >= 0) { sel = [j, j, j]; paintSel(); B[j].el.scrollIntoView({ block: "nearest" }); } }
      return;
    }
    if (k === "Tab" && !ro) { e.preventDefault(); snap(); const [a] = selRange(); shift(a, e.shiftKey ? -1 : 1, false); return; }
    if (mod && (k === "z" || k === "Z")) { e.preventDefault(); clearSel(); undo(e.shiftKey); return; }
    if (mod && (k === "d" || k === "D") && !ro) { e.preventDefault(); const a = sel[0]; clearSel(); dup(a); return; }
    if (mod && (k === "a" || k === "A")) { e.preventDefault(); selBlocks(0, B.length - 1); return; }
  });
  const selMd = () => { const [a, z] = selRange(); return blocksMd(B.slice(a, z + 1)); };
  el.addEventListener("copy", (e) => { if (!sel || e.target !== el) return; e.preventDefault(); e.clipboardData.setData("text/plain", selMd()); toast("블록을 복사했습니다"); });
  el.addEventListener("cut", (e) => { if (!sel || e.target !== el || ro) return; e.preventDefault(); e.clipboardData.setData("text/plain", selMd()); const [a, z] = selRange(); sel = null; delRange(a, z); });
  el.addEventListener("focusin", (e) => { if (e.target !== el) clearSel(); });
  el.addEventListener("pointerdown", (e) => { if (sel && !e.target.closest(".bg")) clearSel(); });
  el.addEventListener("focusout", () => { setTimeout(() => { if (sel && document.activeElement !== el) clearSel(); }, 0); });

  /* 끌어서 옮기기 · 블록 메뉴 */
  function bindHandle(hd, b) {
    let st = null;
    hd.addEventListener("pointerdown", (e) => { if (e.button > 0) return; e.preventDefault(); st = { y: e.clientY, drag: false }; try { hd.setPointerCapture(e.pointerId); } catch {} });
    hd.addEventListener("pointermove", (e) => { if (!st) return; if (!st.drag && Math.abs(e.clientY - st.y) > 6) { st.drag = true; dragStart(b); } if (st.drag) dragMove(e.clientY); });
    hd.addEventListener("pointerup", () => { if (!st) return; const d = st.drag; st = null; if (d) dragEnd(); else blockMenu(hd, b); });
    hd.addEventListener("pointercancel", () => { if (st && st.drag) dragEnd(true); st = null; });
  }
  function dragStart(b) {
    const i = B.indexOf(b), end = sub(i);
    drag = { b, i, end, t: -1, line: h("div", { class: "bdrop" }), sc: el.closest(".scroll") };
    for (let k = i; k < end; k++) B[k].el.classList.add("dragging");
    el.append(drag.line); clearSel(); closeSlash();
  }
  function dragMove(y) {
    if (!drag) return;
    const sc = drag.sc; if (sc) { const r = sc.getBoundingClientRect(); if (y < r.top + 50) sc.scrollTop -= 14; else if (y > r.bottom - 50) sc.scrollTop += 14; }
    let t = B.length, top = null;
    for (let k = 0; k < B.length; k++) {
      if (k >= drag.i && k < drag.end) continue;
      const b = B[k]; if (b.el.hidden || b.ttl) continue;
      const r = b.el.getBoundingClientRect();
      if (y < r.top + r.height / 2) { t = k; top = r.top; break; }
    }
    const er = el.getBoundingClientRect();
    if (top == null) { const lb = [...B].reverse().find(b => !b.el.hidden); top = lb ? lb.el.getBoundingClientRect().bottom : er.top; }
    drag.t = t; drag.line.style.top = (top - er.top - 2) + "px";
  }
  function dragEnd(cancel) {
    const d = drag; drag = null; if (!d) return;
    d.line.remove(); B.forEach(b => b.el && b.el.classList.remove("dragging"));
    if (cancel || d.t < 0 || (d.t >= d.i && d.t <= d.end)) return;
    snap();
    const seg = B.splice(d.i, d.end - d.i);
    let ti = d.t > d.i ? d.t - seg.length : d.t; if (o.title && ti < 1) ti = 1;
    const ref = B[ti], prev = B[ti - 1];
    let ind = ref ? ref.ind : 0; if (prev && !prev.ttl) ind = Math.min(ind, prev.ind + 1); else ind = 0;
    if (prev && prev.t === "tog" && prev.open && (!ref || ref.ind <= prev.ind)) ind = ref ? ref.ind : 0;
    const delta = ind - seg[0].ind; seg.forEach(x => { x.ind = Math.max(0, x.ind + delta); });
    B.splice(ti, 0, ...seg); draw(); change();
  }
  function blockMenu(anchor, b) {
    const i = B.indexOf(b);
    const run = (f) => () => { closePop(); f(); };
    const types = h("div", { class: "tgrid" }, ...BKEYS.filter(k => k !== b.t).map(k => h("button", { type: "button", title: BT[k], onclick: run(() => { snap(); setType(B.indexOf(b), k); }) }, h("span", { class: "tic" }, BIC[k]), BT[k])));
    openPop(anchor, [
      h("button", { type: "button", onclick: run(() => { b.bx ? focusB(B.indexOf(b), -1) : selBlocks(i, i); }) }, "여기에 쓰기"),
      h("button", { type: "button", onclick: run(() => moveBlock(B.indexOf(b), -1)) }, "위로 옮기기"),
      h("button", { type: "button", onclick: run(() => moveBlock(B.indexOf(b), 1)) }, "아래로 옮기기"),
      h("button", { type: "button", onclick: run(() => dup(B.indexOf(b))) }, "복제"),
      h("button", { type: "button", class: "danger", onclick: run(() => { const j = B.indexOf(b); delRange(j, sub(j) - 1); }) }, b.t === "tog" ? "삭제 (안의 내용 포함)" : "삭제"),
      h("div", { class: "mhd" }, "블록 바꾸기"), types], "menu bmenu");
  }

  /* 슬래시 메뉴 */
  function items() {
    const base = BKEYS.map(k => ({ k, label: BT[k], ic: BIC[k], kw: BKW[k], run: (b) => turnInto(b, k) })).filter(x => !(o.compact && /^h/.test(x.k)));
    const ins = (t) => () => { document.execCommand("insertText", false, t); change(); };
    const d = new Date();
    return base.concat([
      { label: "오늘 날짜", ic: "📅", kw: "date today 날짜 오늘", run: ins(fmtDate(todayStr())) },
      { label: "지금 시각", ic: "🕒", kw: "time now 시간 시각 지금", run: ins(`${d.getHours() < 12 ? "오전" : "오후"} ${(d.getHours() % 12) || 12}:${pad2(d.getMinutes())}`) },
    ], (o.extra || []).map(x => ({ ...x, run: () => x.run() })));
  }
  function turnInto(b, k) {
    const i = B.indexOf(b); if (i < 0) return;
    snap();
    if (!b.ttl && (!b.bx || !b.bx.textContent.trim())) { setType(i, k, 0); return; }
    const at = sub(i), nb = { t: k, ind: b.ind, x: "", open: k === "tog" ? true : undefined };
    B.splice(at, 0, nb); if (k === "hr" && !B[at + 1]) B.splice(at + 1, 0, { t: "p", ind: b.ind, x: "" });
    draw(); change(); focusB(k === "hr" ? at + 1 : at, 0);
  }
  function openSlash(b, at) {
    SL.open = true; SL.ed = E; SL.b = b; SL.at = at; SL.i = 0;
    if (!SL.el) { SL.el = h("div", { class: "slm", role: "listbox", "aria-label": "블록 넣기" }); SL.el.addEventListener("pointerdown", e => e.preventDefault()); }
    document.body.append(SL.el);
    slashUpd();
  }
  E.slashUpd = function () {
    const b = SL.b, bx = b && b.bx;
    if (!bx || !bx.isConnected || document.activeElement !== bx) { closeSlash(); return; }
    const off = caretIn(bx), tx = bx.textContent;
    if (off <= SL.at || tx[SL.at] !== "/") { closeSlash(); return; }
    const raw = tx.slice(SL.at + 1, off), q = raw.toLowerCase().replace(/\s+/g, "");
    if (raw.length > 24 || /\s\s$/.test(raw)) { closeSlash(); return; }
    const all = items(); SL.list = q ? all.filter(x => (x.label + x.kw).toLowerCase().replace(/\s+/g, "").includes(q)) : all;
    if (!SL.list.length && /\s$/.test(raw)) { closeSlash(); return; }
    SL.i = Math.min(SL.i, Math.max(0, SL.list.length - 1));
    const el2 = SL.el;
    el2.replaceChildren(h("div", { class: "slh" }, q ? "검색 결과" : "블록 넣기"),
      ...(SL.list.length ? SL.list.map((x, k) => h("button", { type: "button", role: "option", class: k === SL.i ? "on" : "", "aria-selected": String(k === SL.i), onclick: () => choose(k) }, h("span", { class: "tic" }, x.ic), h("span", {}, x.label))) : [h("div", { class: "sle" }, "맞는 블록이 없습니다")]));
    const rc = caretRect() || bx.getBoundingClientRect(), W = window.innerWidth, H = window.innerHeight;
    el2.style.left = Math.max(8, Math.min(W - 268, rc.left)) + "px";
    const ph = el2.offsetHeight; let top = rc.bottom + 6; if (top + ph > H - 8) top = Math.max(8, rc.top - ph - 6);
    el2.style.top = top + "px";
    const on = el2.querySelector("button.on"); if (on) on.scrollIntoView({ block: "nearest" });
  };
  const slashUpd = () => E.slashUpd();
  function choose(k) {
    const x = SL.list[k], b = SL.b, at = SL.at; if (!x || !b) return;
    const off = caretIn(b.bx);
    closeSlash();
    delChars(b.bx, at, Math.max(at + 1, off)); putCaret(b.bx, at);
    if (!b.bx.textContent) b.bx.innerHTML = "";
    x.run(b);
    change();
  }
  function slashKey(e) {
    const k = e.key;
    if (e.isComposing && (k === "Enter" || k === "ArrowUp" || k === "ArrowDown")) return true;
    if (k === "ArrowDown" || k === "ArrowUp") { e.preventDefault(); const n = SL.list.length; if (n) SL.i = (SL.i + (k === "ArrowDown" ? 1 : n - 1)) % n; slashUpd(); return true; }
    if (k === "Enter" || k === "Tab") { if (!SL.list.length) { closeSlash(); return false; } e.preventDefault(); const i = SL.i; if (e.keyCode === 229) setTimeout(() => choose(i), 0); else choose(i); return true; }
    if (k === "Escape") { e.preventDefault(); closeSlash(); return true; }
    return false;
  }

  /* 선택 막대 동작 */
  function wrapTag(tag) {
    const r = selR(); if (!r || r.collapsed) return;
    const bx = (r.commonAncestorContainer.nodeType === 1 ? r.commonAncestorContainer : r.commonAncestorContainer.parentElement).closest(".bx"); if (!bx) return;
    const inside = (r.commonAncestorContainer.nodeType === 1 ? r.commonAncestorContainer : r.commonAncestorContainer.parentElement).closest(tag);
    if (inside && bx.contains(inside)) { const p = inside.parentNode; while (inside.firstChild) p.insertBefore(inside.firstChild, inside); inside.remove(); }
    else { const x = document.createElement(tag); const f = r.extractContents(); f.querySelectorAll(tag).forEach(n => n.replaceWith(...n.childNodes)); if (tag === "code") x.textContent = f.textContent; else x.append(f); r.insertNode(x); const s = getSelection(); s.removeAllRanges(); const rr = document.createRange(); rr.selectNodeContents(x); s.addRange(rr); }
    change();
  }
  E.wrapTag = wrapTag; E.change = change; E.snap = snap;

  el.addEventListener("keydown", onKey);
  el.addEventListener("beforeinput", onBefore);
  el.addEventListener("input", onInput);
  el.addEventListener("paste", onPaste);
  el.addEventListener("focusout", (e) => { if (SL.open && SL.ed === E && e.target === SL.b?.bx) setTimeout(() => { if (document.activeElement !== SL.b?.bx) closeSlash(); }, 0); });

  const api = {
    el,
    get text() { return md(); },
    set(t) { load(t); U = []; R = []; },
    flush() { if (tmr) { clearTimeout(tmr); emit(); } },
    focusStart() { focusB(0, -1); },
    focusEnd() {
      const lb = B[B.length - 1];
      if (lb && lb.t === "p" && !lb.ttl && lb.bx && !lb.bx.textContent && lb.ind === 0) { focusB(B.length - 1, 0); return; }
      if (ro) return;
      B.push({ t: "p", ind: 0, x: "" }); draw(); focusB(B.length - 1, 0);
    },
    append(t) {
      snap();
      const nb = parseBlocks(t, false), lb = B[B.length - 1];
      if (lb && lb.t === "p" && !lb.ttl && lb.bx && !lb.bx.textContent) { B.pop(); lb.el.remove(); }
      B.push(...nb); draw(); change();
    },
  };
  E.flush = api.flush;
  load(o.text || "");
  EDS.add(E);
  return api;
}
function closeSlash() { SL.open = false; SL.b = null; SL.ed = null; if (SL.el) SL.el.remove(); }

/* 글자 선택 막대 (굵게·기울임·취소선·코드·형광·링크) */
function bubCheck(force) {
  if (BUB.link && !force) return;
  const s = getSelection();
  if (!s || !s.rangeCount || s.isCollapsed) { hideBub(); return; }
  const r = s.getRangeAt(0), pe = (n) => (n.nodeType === 1 ? n : n.parentElement);
  const a = pe(r.startContainer) && pe(r.startContainer).closest(".bx"), z = pe(r.endContainer) && pe(r.endContainer).closest(".bx");
  if (!a || a !== z || !a.isContentEditable || !a._b || a._b.t === "code" || !r.toString().trim()) { hideBub(); return; }
  const ed = [...EDS].find(e => e.el.contains(a)); if (!ed) { hideBub(); return; }
  BUB.ed = ed; BUB.r = r.cloneRange();
  if (!BUB.el) { BUB.el = h("div", { class: "bub", role: "toolbar", "aria-label": "글자 모양" }); BUB.el.addEventListener("pointerdown", (e) => { if (e.target.tagName !== "INPUT") e.preventDefault(); }); }
  const cmd = (lbl, title, cls, f) => h("button", { type: "button", class: cls, title, "aria-label": title, onclick: () => { restoreBub(); BUB.ed.snap(); f(); BUB.ed.change(); setTimeout(() => bubCheck(), 0); } }, lbl);
  BUB.el.replaceChildren(
    cmd("B", "굵게 (Ctrl+B)", "bb", () => document.execCommand("bold")),
    cmd("I", "기울임 (Ctrl+I)", "bi", () => document.execCommand("italic")),
    cmd("S", "취소선 (Ctrl+Shift+S)", "bs", () => document.execCommand("strikeThrough")),
    cmd("</>", "코드 (Ctrl+E)", "bc", () => BUB.ed.wrapTag("code")),
    cmd("형광", "형광펜 (Ctrl+Shift+H)", "bmk", () => BUB.ed.wrapTag("mark")),
    h("button", { type: "button", class: "bl", title: "링크 (Ctrl+K)", "aria-label": "링크", onclick: bubLink }, "링크"));
  if (!BUB.el.isConnected) document.body.append(BUB.el);
  placeBub(r.getBoundingClientRect());
}
function placeBub(rc) {
  const el = BUB.el, W = window.innerWidth, w = el.offsetWidth, coarse = matchMedia("(pointer: coarse)").matches;
  let top = coarse || rc.top < 70 ? rc.bottom + 10 : rc.top - el.offsetHeight - 8;
  el.style.top = Math.max(8, top) + "px";
  el.style.left = Math.max(8, Math.min(W - w - 8, rc.left + rc.width / 2 - w / 2)) + "px";
}
function restoreBub() { if (!BUB.r) return; const s = getSelection(); s.removeAllRanges(); s.addRange(BUB.r); }
function bubLink() {
  if (!BUB.el || !BUB.r) return;
  const r = BUB.r.cloneRange(); BUB.link = r;
  const inp = h("input", { type: "url", placeholder: "링크 주소 붙여넣기", "aria-label": "링크 주소" });
  const apply = () => { let u = inp.value.trim(); BUB.link = null; if (!u) { hideBub(); return; } if (!/^https?:\/\//i.test(u)) u = "https://" + u; BUB.r = r; restoreBub(); BUB.ed.snap(); document.execCommand("createLink", false, u); const s = getSelection(); const a = s.anchorNode && (s.anchorNode.nodeType === 1 ? s.anchorNode : s.anchorNode.parentElement).closest("a"); if (a) { a.target = "_blank"; a.rel = "noopener noreferrer"; } BUB.ed.change(); hideBub(); };
  inp.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); apply(); } else if (e.key === "Escape") { BUB.link = null; restoreBub(); hideBub(); } });
  BUB.el.replaceChildren(inp, h("button", { type: "button", class: "bl", onclick: apply }, "넣기"));
  placeBub(r.getBoundingClientRect()); setTimeout(() => inp.focus(), 0);
}
function hideBub() { BUB.link = null; if (BUB.el) BUB.el.remove(); }
document.addEventListener("selectionchange", () => { clearTimeout(BUB.t); BUB.t = setTimeout(() => bubCheck(), 140); if (SL.open && SL.ed) SL.ed.slashUpd(); });
document.addEventListener("pointerdown", (e) => { if (BUB.link && BUB.el && !BUB.el.contains(e.target)) hideBub(); });
document.addEventListener("click", (e) => { const a = e.target.closest && e.target.closest(".bx a[href]"); if (a && (e.ctrlKey || e.metaKey || !a.closest(".bx").isContentEditable)) { e.preventDefault(); window.open(a.href, "_blank", "noopener"); } });
try { document.execCommand("styleWithCSS", false, false); } catch {}

/* ---------- 노트 ---------- */
const N = { id: null, creating: null, saving: false, queued: false, t: 0, text: "", saved: "", view: "note", ink: null, inkT: 0, busy: false, ctl: null };
function newNote() {
  go("note", "new");
  setTimeout(() => { if (N.dom && N.dom.bed) N.dom.bed.focusStart(); }, 30);
}
async function ensureNote() {
  if (N.id) return N.id;
  if (N.creating) return N.creating;
  if (!db || !canWrite) throw new Error(!db ? "nodb" : "ro");
  const tok = N.dom, t0 = N.text;
  N.creating = (async () => {
    const ref = db.collection("meetings").doc(), now = Date.now();
    const m = { title: firstLine(plainMd(N.text)).slice(0, 60) || "새 노트", date: todayStr(), kind: "memo", preview: plainMd(N.text).slice(0, 300), hasTranscript: true, aiDone: false, report: null,
      summary: [], decisions: [], actions: [], issues: [], ideas: [], questions: [], tags: [], createdAt: now, updatedAt: now, by: uid || null };
    await db.doc("transcripts/" + ref.id).set({ text: N.text.slice(0, MAX_TX) });
    await ref.set(m);
    S.tx[ref.id] = t0;
    if (!S.meetings.some(x => x.id === ref.id)) S.meetings.unshift({ id: ref.id, ...m });
    if (N.dom === tok && S.sel === "new") { N.id = ref.id; N.saved = t0; S.sel = ref.id; if (tok) tok.id = ref.id; renderList(); }
    return ref.id;
  })();
  try { return await N.creating; } finally { N.creating = null; }
}
function scheduleSave() { clearTimeout(N.t); N.t = setTimeout(flushNote, 900); }
async function flushNote() {
  flushEds();
  clearTimeout(N.t);
  if (!db || !canWrite) return;
  const text = N.text;
  if (!N.id && !text.trim()) return;
  if (N.id && text === N.saved) return;
  if (N.saving) { N.queued = true; return; }
  N.saving = true;
  try {
    if (!N.id) { await ensureNote(); if (N.id && N.text !== N.saved) scheduleSave(); }
    else {
      await db.doc("transcripts/" + N.id).set({ text: text.slice(0, MAX_TX), truncated: text.length > MAX_TX });
      const patch = { title: firstLine(plainMd(text)).slice(0, 60) || "새 노트", preview: plainMd(text).slice(0, 300), hasTranscript: true, updatedAt: Date.now() };
      await db.doc("meetings/" + N.id).update(patch);
      const m = S.meetings.find(x => x.id === N.id); if (m) Object.assign(m, patch);
      S.tx[N.id] = text; N.saved = text;
    }
  } catch { toast("저장하지 못했습니다. 연결을 확인해 주세요"); }
  finally { N.saving = false; if (N.queued) { N.queued = false; flushNote(); } }
}
function leaveNote() {
  if (S.pane !== "note") return;
  flushNote(); flushInk(); stopPen();
  const id = N.id;
  if (id && !N.text.trim() && !inkHas()) {
    const m = S.meetings.find(x => x.id === id);
    if (m && !m.report && !m.docHtml && db) { db.doc("meetings/" + id).delete().catch(() => {}); db.doc("transcripts/" + id).delete().catch(() => {}); S.meetings = S.meetings.filter(x => x.id !== id); }
  }
  N.id = null; N.text = ""; N.saved = ""; N.ink = null; N.view = "note";
}
async function textOf(m) {
  if (m.id in S.tx) return S.tx[m.id];
  if (m.hasTranscript && db) {
    try { const snap = await db.doc("transcripts/" + m.id).get(); S.tx[m.id] = snap.exists ? (snap.data().text || "") : ""; return S.tx[m.id]; } catch { return ""; }
  }
  return legacyText(m);
}
function legacyText(m) {
  let body = "";
  if (m.docHtml) { const d = new DOMParser().parseFromString(m.docHtml, "text/html"); d.querySelectorAll("script,style,template").forEach(e => e.remove()); d.querySelectorAll("p,li,h1,h2,h3,h4,tr,div,br").forEach(e => e.append("\n")); body = d.body.textContent.replace(/\n{3,}/g, "\n\n").trim(); }
  else body = [arr(m.summary).join("\n"), arr(m.decisions).join("\n")].filter(Boolean).join("\n\n");
  return (m.title ? m.title + "\n" : "") + body;
}
const ALLOWED = new Set("P H1 H2 H3 H4 UL OL LI TABLE THEAD TBODY TR TH TD B STRONG I EM U S CODE PRE BLOCKQUOTE BR HR A SPAN DIV MARK".split(" "));
function sanitizeHtml(html) {
  const doc = new DOMParser().parseFromString(html || "", "text/html");
  const walk = (node) => { for (const el of [...node.children]) {
    if (!ALLOWED.has(el.tagName)) { if (/^(SCRIPT|STYLE|IFRAME|OBJECT|EMBED|SVG|svg|TEMPLATE|IMG)$/.test(el.tagName)) el.remove(); else { walk(el); el.replaceWith(...el.childNodes); } continue; }
    for (const a of [...el.attributes]) if (!(el.tagName === "A" && a.name === "href" && /^https?:/i.test(a.value))) el.removeAttribute(a.name);
    if (el.tagName === "A") { el.target = "_blank"; el.rel = "noopener noreferrer"; }
    walk(el); } };
  walk(doc.body); return doc.body;
}

function renderNote(full) {
  const m = S.sel === "new" ? null : S.meetings.find(x => x.id === S.sel);
  if (S.sel !== "new" && !m) { pane.replaceChildren(h("div", { class: "tb" }, backBtn()), h("div", { class: "blank" }, h("div", {}, h("b", {}, "노트를 찾을 수 없습니다"), "삭제되었을 수 있습니다"))); return; }
  if (!full && N.dom && N.dom.id === S.sel) { patchNote(m); return; }
  N.id = m ? m.id : null; N.text = ""; N.saved = ""; N.ink = null; N.view = m && (m.report) ? N.view : "note";
  const seg = h("div", { class: "seg", role: "group", "aria-label": "보기" });
  const penB = h("button", { class: "ib", type: "button", "aria-label": "펜슬로 쓰기", title: "펜슬로 쓰기", disabled: !canWrite, onclick: () => N.pen ? stopPen() : startPen() }, icon("i-pen"));
  const fileIn = h("input", { type: "file", accept: ".txt,.srt,.vtt,.md,text/plain", hidden: true, onchange: () => loadFile(fileIn) });
  const camB = h("button", { class: "ib", type: "button", "aria-label": "사진 찍기·넣기", title: "사진 찍기·넣기", disabled: !canWrite, onclick: pickPhoto }, icon("i-camera"));
  const clipB = h("button", { class: "ib", type: "button", "aria-label": "대본 파일 넣기", title: "대본 파일 넣기", disabled: !canWrite, onclick: () => fileIn.click() }, icon("i-clip"));
  const moreB = h("button", { class: "ib", type: "button", "aria-label": "더보기", onclick: () => moreMenu(moreB) }, icon("i-more"));
  const orgB = h("button", { class: "ib org", type: "button", "aria-label": "정리", title: "AI로 정리", disabled: !canWrite, onclick: () => orgPop(orgB) }, icon("i-spark"), h("span", { class: "org-l" }));
  const prog = h("div", { class: "prog" });
  const scroll = h("div", { class: "scroll" });
  const paper = h("div", { class: "paper" });
  scroll.append(paper);
  pane.replaceChildren(h("div", { class: "tb" }, backBtn(), seg, h("span", { class: "grow" }), penB, camB, clipB, fileIn, orgB, moreB), prog, scroll);
  N.dom = { id: S.sel, seg, penB, camB, orgB, prog, scroll, paper, key: "" };
  // 편집기
  const date = h("div", { class: "ndate" });
  const bed = blockEd({ title: true, ro: !canWrite, label: "노트", ph: "제목", bodyPh: "내용을 적거나 ‘/’를 눌러 블록을 넣으세요. 회의 대본은 붙여 넣으면 됩니다.",
    extra: canWrite ? [{ label: "펜슬 필기", ic: "✎", kw: "pen pencil ink 펜 필기 손글씨 그리기", run: () => startPen() }, { label: "사진", ic: "📷", kw: "photo image camera 사진 이미지 촬영", run: () => pickPhoto() }, { label: "AI 정리", ic: "✦", kw: "ai organize 정리 요약", run: () => orgPop(N.dom.orgB) }] : [],
    onChange: (v) => { N.text = v; scheduleSave(); } });
  const ed = bed.el; ed.classList.add("ned");
  ed.addEventListener("keydown", (e) => { if ((e.metaKey || e.ctrlKey) && e.key === "Enter") { e.preventDefault(); runOrganize(); } });
  const inkBox = h("div", { class: "ink", hidden: true }, h("span", { class: "lbl" }, "필기"));
  N.dom.date = date; N.dom.ed = ed; N.dom.bed = bed; N.dom.inkBox = inkBox;
  N.dom.noteView = h("div", {}, date, ed, inkBox);
  N.dom.repView = h("div", {});
  paper.append(N.dom.noteView, N.dom.repView);
  paper.addEventListener("click", (e) => { if ((e.target === paper || e.target === N.dom.noteView) && N.view === "note" && canWrite) bed.focusEnd(); });
  if (m) {
    textOf(m).then(t => { if (N.dom && N.dom.id === m.id && !N.text) { N.text = t; N.saved = t; bed.set(t); } });
    loadInk(m);
  } else { N.view = "note"; }
  patchNote(m, true);
}
function patchNote(m, first) {
  const d = N.dom; if (!d) return;
  const kind = m ? (isMeeting(m) ? "회의" : "메모") : ((store.get("mn10.kind") || "memo") === "memo" ? "메모" : "회의");
  d.date.replaceChildren(h("span", { class: "kindlbl" }, "메모"), " · " + fmtFull(m ? m.createdAt : Date.now()), m && m.by && S.names[m.by] ? " · " + S.names[m.by] : "");
  const hasRep = !!(m && (m.report || m.docHtml));
  d.seg.hidden = !hasRep;
  if (!hasRep) N.view = "note"; else if (N.view === "both") N.view = "rep";
  d.seg.replaceChildren(...[["note", "노트"], ["rep", "정리본"]].map(([k, l]) => h("button", { type: "button", "aria-pressed": String(N.view === k), onclick: () => { N.view = k; d.key = ""; patchNote(S.meetings.find(x => x.id === N.id)); } }, l)));
  d.noteView.hidden = N.view !== "note";
  d.repView.hidden = N.view !== "rep";
  d.penB.hidden = N.view !== "note"; if (d.camB) d.camB.hidden = d.penB.hidden;
  const key = JSON.stringify([m && m.report, m && m.docHtml ? m.docHtml.length : 0, N.view]);
  if (N.view === "rep" && key !== d.key) {
    d.key = key;
    if (m.report) d.repView.replaceChildren(reportView(m.report, m), reportTools(m));
    else d.repView.replaceChildren(h("p", { class: "rep note" }, "이전 버전에서 만든 정리본입니다. ✦ 정리를 누르면 지금 정리 기준으로 다시 정리합니다."), h("div", { class: "legacy" }, ...sanitizeHtml(m.docHtml).childNodes));
  }
  d.orgB.disabled = !canWrite || !sample || N.busy;
}
function toggleKind() {
  const m = S.meetings.find(x => x.id === N.id);
  const cur = m ? (isMeeting(m) ? "meeting" : "memo") : (store.get("mn10.kind") || "memo");
  const next = cur === "memo" ? "meeting" : "memo";
  store.set("mn10.kind", next);
  if (m && db) { m.kind = next; db.doc("meetings/" + m.id).update({ kind: next }).catch(() => {}); }
  patchNote(m);
}
function cleanSubs(t) { return t.replace(/\r/g, "").split("\n").filter(l => !/^\d+$/.test(l.trim()) && !/^\d{2}:\d{2}:\d{2}[.,]\d{3}\s*-->/.test(l.trim()) && l.trim() !== "WEBVTT").join("\n").replace(/\n{3,}/g, "\n\n").trim(); }
async function loadFile(input) {
  const f = input.files[0]; input.value = "";
  if (!f) return;
  if (f.size > 3e6) { toast("3MB 이하 텍스트 파일만 넣을 수 있습니다"); return; }
  let t = await f.text(); t = /\.(srt|vtt)$/i.test(f.name) ? cleanSubs(t) : t.replace(/\r/g, "").trim();
  flushEds();
  N.text = N.text.trim() ? N.text.replace(/\s*$/, "\n\n") + t : (f.name.replace(/\.[^.]+$/, "") + "\n" + t);
  N.dom.bed.set(N.text);
  scheduleSave(); patchNote(S.meetings.find(x => x.id === N.id));
  toast("대본을 넣었습니다");
}
function moreMenu(anchor) {
  const m = S.meetings.find(x => x.id === N.id);
  const items = [
    h("button", { type: "button", onclick: () => { closePop(); flushEds(); copyText(N.text); } }, "노트 글 복사"),
    m && m.report ? h("button", { type: "button", onclick: () => { closePop(); copyReport(m); } }, "정리본 복사") : null,
    m && canWrite ? h("button", { type: "button", class: "danger", onclick: (e) => delNote(e.currentTarget, m) }, "노트 삭제") : null,
  ];
  openPop(anchor, items, "menu");
}
function delNote(btn, m) {
  if (btn.dataset.arm !== "1") { btn.dataset.arm = "1"; btn.textContent = "한 번 더 누르면 삭제 (되돌릴 수 없음)"; return; }
  closePop();
  const mine = S.actions.filter(a => a.meetingId === m.id && !a.done && a.auto);
  const ideas = S.ideas.filter(i => i.meetingId === m.id && i.auto && i.x == null);
  (N.ink && N.id === m.id ? Promise.resolve(N.ink.objs) : db.doc("inks/" + m.id).get().then(x => x.exists ? x.data().objs : []).catch(() => [])).then(inkCleanup);
  Promise.all([db.doc("meetings/" + m.id).delete(), db.doc("transcripts/" + m.id).delete(), db.doc("inks/" + m.id).delete(), ...mine.map(a => db.doc("actions/" + a.id).delete()), ...ideas.map(i => db.doc("ideas/" + i.id).delete())])
    .then(() => { N.id = null; N.text = ""; S.meetings = S.meetings.filter(x => x.id !== m.id); go("empty"); toast("삭제했습니다"); }).catch(() => toast("삭제하지 못했습니다"));
}
async function copyText(t) { try { await navigator.clipboard.writeText(t); toast("복사했습니다"); } catch { toast("복사하지 못했습니다"); } }

/* ---------- 필기 (애플 펜슬): 펜 · 형광펜 · 지우개 · 올가미 · 도형 · 표 · 사진 ---------- */
const INK_W = 800;
const INK_COLORS = ["#1c1c1e", "#2f6fde", "#d93025", "#1f9d55", "#8e44ad"];
const HL_COLORS = ["#ffd400", "#7ee081", "#7cc4ff", "#ff9ecb"];
const SIZES = [1.5, 2.5, 4.2], HL_W = [10, 16, 24];
const P = { tool: "pen", color: INK_COLORS[0], hl: HL_COLORS[0], size: 1, seenPen: false, cur: null, scrollY: null, undo: [], sel: null, hold: 0, raf: 0, sc: 1, dpr: 1 };
let assets = null;
const PHOTO = {};
const inkHas = () => !!(N.ink && (N.ink.strokes.length || N.ink.objs.length));
const uidk = () => Math.random().toString(36).slice(2, 9);
function inkDirty() { if (!N.ink) return; N.ink.v = (N.ink.v || 0) + 1; growInk(); queueInk(); }
function inkSnap() {
  const k = N.ink; P.undo.push({ h: k.h, strokes: k.strokes.map(s => ({ ...s, p: s.p.slice() })), objs: JSON.parse(JSON.stringify(k.objs)) });
  if (P.undo.length > 40) P.undo.shift();
}
function inkBottom() {
  let y = 0; const k = N.ink; if (!k) return 0;
  for (const s of k.strokes) for (let i = 1; i < s.p.length; i += 2) if (s.p[i] > y) y = s.p[i];
  for (const o of k.objs) y = Math.max(y, o.y + o.h);
  return y;
}
function growInk() { const need = inkBottom() + 260; if (N.ink.h < need) { N.ink.h = Math.ceil(need / 100) * 100; showInk(); } }

async function loadInk(m) {
  if (!m.hasInk || !db) return;
  try {
    const snap = await db.doc("inks/" + m.id).get();
    if (!snap.exists || !N.dom || N.dom.id !== m.id) return;
    const d = snap.data();
    N.ink = { h: d.h || 600, v: 0, saved: 0,
      strokes: arr(d.strokes).map(s => ({ c: s.c, w: s.w, k: s.k || undefined, s: s.s || undefined, p: String(s.p || "").split(",").map(Number) })).filter(s => s.p.length >= 2),
      objs: arr(d.objs).filter(o => o && (o.t === "img" || o.t === "table")) };
    showInk();
  } catch {}
}
function showInk() {
  const box = N.dom && N.dom.inkBox; if (!box || !N.ink) return;
  box.hidden = false; if (N.dom.ed) N.dom.ed.style.minHeight = "140px";
  let st = $(".stage", box);
  if (!st) { st = h("div", { class: "stage" }, h("div", { class: "under" }), h("canvas"), h("div", { class: "over" })); box.append(st); bindInk($("canvas", st)); }
  const cv = $("canvas", st);
  const cssW = box.clientWidth || 700; P.sc = cssW / INK_W; P.dpr = window.devicePixelRatio || 1;
  st.style.height = cv.style.height = N.ink.h * P.sc + "px";
  cv.width = Math.round(cssW * P.dpr); cv.height = Math.round(N.ink.h * P.sc * P.dpr);
  redraw(); drawObjs();
}
function inkCtx() {
  const cv = N.dom && N.dom.inkBox && $(".stage canvas", N.dom.inkBox); if (!cv) return null;
  const ctx = cv.getContext("2d"); ctx.setTransform(P.dpr * P.sc, 0, 0, P.dpr * P.sc, 0, 0); return ctx;
}
function redraw() {
  const ctx = inkCtx(); if (!ctx || !N.ink) return;
  ctx.clearRect(0, 0, INK_W, N.ink.h);
  const all = P.cur && P.cur.p && !P.cur.erase ? [...N.ink.strokes, P.cur] : N.ink.strokes;
  for (const s of all) if (s.k === "hl") drawStroke(ctx, s);
  for (const s of all) if (s.k !== "hl") drawStroke(ctx, s);
  if (P.cur && P.cur.lasso) {
    ctx.save(); ctx.setLineDash([6, 5]); ctx.strokeStyle = "#8e8e93"; ctx.lineWidth = 1.4; ctx.beginPath();
    const p = P.cur.lasso; ctx.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i], p[i + 1]); ctx.stroke(); ctx.restore();
  }
  if (P.sel) {
    const b = P.sel.b; ctx.save(); ctx.setLineDash([6, 5]); ctx.strokeStyle = "#c98a00"; ctx.lineWidth = 1.5;
    ctx.strokeRect(b.x - 8, b.y - 8, b.w + 16, b.h + 16); ctx.setLineDash([]);
    ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(b.x + b.w + 8, b.y + b.h + 8, 9, 0, 7); ctx.fill(); ctx.stroke(); ctx.restore();
  }
}
function paintSoon() { if (P.raf) return; P.raf = requestAnimationFrame(() => { P.raf = 0; redraw(); }); }
function drawStroke(ctx, s) {
  const p = s.p; if (p.length < 2) return;
  ctx.save();
  ctx.strokeStyle = s.c; ctx.lineWidth = s.w; ctx.lineCap = "round"; ctx.lineJoin = "round";
  if (s.k === "hl") { ctx.globalAlpha = 0.35; ctx.lineCap = "butt"; }
  ctx.beginPath(); ctx.moveTo(p[0], p[1]);
  if (p.length === 2) ctx.lineTo(p[0] + .1, p[1]);
  else if (s.s === "rect" || s.s === "line" || s.s === "tri") for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i], p[i + 1]);
  else {
    for (let i = 2; i < p.length - 2; i += 2) { const mx = (p[i] + p[i + 2]) / 2, my = (p[i + 1] + p[i + 3]) / 2; ctx.quadraticCurveTo(p[i], p[i + 1], mx, my); }
    ctx.lineTo(p[p.length - 2], p[p.length - 1]);
  }
  ctx.stroke(); ctx.restore();
}

/* 사진 · 표 (캔버스 아래·위 HTML) */
function photoSrc(o, img) {
  if (!String(o.src || "").startsWith("db:")) { img.src = o.src || ""; return; }
  const pid = o.src.slice(3);
  if (PHOTO[pid]) { img.src = PHOTO[pid]; return; }
  if (db) db.doc("photos/" + pid).get().then(s => { if (s.exists) { PHOTO[pid] = s.data().data || ""; img.src = PHOTO[pid]; } }).catch(() => {});
}
function drawObjs() {
  const st = N.dom && N.dom.inkBox && $(".stage", N.dom.inkBox); if (!st || !N.ink) return;
  const under = $(".under", st), over = $(".over", st), sc = P.sc, ids = new Set();
  for (const o of N.ink.objs) {
    ids.add(o.id);
    const layer = o.t === "img" ? under : over;
    let el = $(`[data-id="${o.id}"]`, layer);
    if (o.t === "img") {
      if (!el) { el = h("div", { class: "photo", "data-id": o.id }); const img = h("img", { alt: "사진", draggable: "false", onerror: () => el.classList.add("broken") }); el.append(img); photoSrc(o, img); layer.append(el); }
    } else {
      const shape = o.rs.length + "x" + o.cs.length;
      if (!el || el.dataset.shape !== shape) {
        const nel = h("div", { class: "itable", "data-id": o.id, "data-shape": shape });
        for (let r = 0; r < o.rs.length; r++) for (let c = 0; c < o.cs.length; c++) {
          const cell = h("div", { class: "cell", contenteditable: canWrite ? "plaintext-only" : "false", spellcheck: "false", "aria-label": `표 ${r + 1}행 ${c + 1}열` });
          if (cell.contentEditable !== "plaintext-only" && canWrite) cell.contentEditable = "true";
          cell.textContent = (o.cells[r] && o.cells[r][c]) || "";
          cell.addEventListener("input", () => { const t = N.ink.objs.find(x => x.id === o.id); if (!t) return; t.cells[r] = t.cells[r] || []; t.cells[r][c] = cell.innerText.replace(/\n$/, ""); inkDirty(); });
          nel.append(cell);
        }
        if (el) el.replaceWith(nel); else layer.append(nel);
        el = nel;
      }
      el.style.gridTemplateRows = o.rs.map(f => f + "fr").join(" ");
      el.style.gridTemplateColumns = o.cs.map(f => f + "fr").join(" ");
      el.style.fontSize = Math.max(12, 17 * sc) + "px";
    }
    Object.assign(el.style, { left: o.x * sc + "px", top: o.y * sc + "px", width: o.w * sc + "px", height: o.h * sc + "px" });
  }
  for (const el of [...under.children, ...over.children]) if (el.dataset.id && !ids.has(el.dataset.id)) el.remove();
  selBar();
}

/* 도형 인식 (그리고 잠깐 멈추면 반듯하게) */
function geo(p) {
  const n = p.length / 2; let minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9, L = 0;
  for (let i = 0; i < p.length; i += 2) { minX = Math.min(minX, p[i]); maxX = Math.max(maxX, p[i]); minY = Math.min(minY, p[i + 1]); maxY = Math.max(maxY, p[i + 1]); if (i) L += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]); }
  const w = maxX - minX, hh = maxY - minY, diag = Math.hypot(w, hh), d = Math.hypot(p[p.length - 2] - p[0], p[p.length - 1] - p[1]);
  return { n, minX, minY, maxX, maxY, w, h: hh, diag, L, d };
}
function straight(x0, y0, x1, y1) {
  const a = Math.abs(Math.atan2(y1 - y0, x1 - x0) * 180 / Math.PI);
  if (a < 9 || a > 171) return [x0, y0, x1, y0];
  if (Math.abs(a - 90) < 9) return [x0, y0, x0, y1];
  return [x0, y0, x1, y1];
}
function dev(p, g) { if (g.d < 1) return 1e9; let m = 0; for (let i = 0; i < p.length; i += 2) m = Math.max(m, segDist(p[i], p[i + 1], p[0], p[1], p[p.length - 2], p[p.length - 1])); return m; }
function rectFit(p, g) {
  let e = 0; for (let i = 0; i < p.length; i += 2) e += Math.min(Math.abs(p[i] - g.minX), Math.abs(p[i] - g.maxX), Math.abs(p[i + 1] - g.minY), Math.abs(p[i + 1] - g.maxY));
  return e / g.n / g.diag;
}
function recognize(p) {
  const g = geo(p); if (g.n < 4 || g.diag < 24) return null;
  if (g.d / g.L > 0.9 || dev(p, g) <= Math.max(8, g.d * 0.07)) return { s: "line", p: straight(p[0], p[1], p[p.length - 2], p[p.length - 1]) };
  if (g.d > 0.3 * g.diag) return null;
  const cx = (g.minX + g.maxX) / 2, cy = (g.minY + g.maxY) / 2, rx = Math.max(g.w / 2, 1), ry = Math.max(g.h / 2, 1);
  let ee = 0; for (let i = 0; i < p.length; i += 2) ee += Math.abs(Math.hypot((p[i] - cx) / rx, (p[i + 1] - cy) / ry) - 1) * Math.min(rx, ry);
  ee = ee / g.n / g.diag;
  const er = rectFit(p, g);
  if (er < ee && er < 0.07) return { s: "rect", p: [g.minX, g.minY, g.maxX, g.minY, g.maxX, g.maxY, g.minX, g.maxY, g.minX, g.minY] };
  if (ee < 0.09) { const q = []; for (let i = 0; i <= 48; i++) { const t = i / 48 * Math.PI * 2; q.push(Math.round(cx + rx * Math.cos(t)), Math.round(cy + ry * Math.sin(t))); } return { s: "ell", p: q }; }
  // 세모: 꼭짓점 3개
  const corners = cornerPts(p);
  if (corners.length === 3) { const q = []; for (const c of [...corners, corners[0]]) q.push(c[0], c[1]); return { s: "tri", p: q }; }
  return null;
}
function cornerPts(p) {
  const pts = []; for (let i = 0; i < p.length; i += 2) pts.push([p[i], p[i + 1]]);
  const g = geo(p), out = [pts[0]], k = Math.max(2, Math.round(pts.length / 14));
  for (let i = k; i < pts.length - k; i++) {
    const a = pts[i - k], b = pts[i], c = pts[i + k];
    const v1 = [a[0] - b[0], a[1] - b[1]], v2 = [c[0] - b[0], c[1] - b[1]];
    const cos = (v1[0] * v2[0] + v1[1] * v2[1]) / (Math.hypot(...v1) * Math.hypot(...v2) || 1);
    if (cos > -0.5 && Math.hypot(b[0] - out[out.length - 1][0], b[1] - out[out.length - 1][1]) > g.diag / 5) out.push(b);
  }
  return out;
}
function holdSnap() {
  const c = P.cur; if (!c || !c.p || c.s || c.p.length < 8) return;
  const r = recognize(c.p); if (!r) return;
  c.p = r.p; c.s = r.s; c.snapped = true; redraw();
}

/* 표: 네모를 그리고 안에 가로·세로 선을 그으면 표로 바뀜 */
function asLine(s) {
  if (s.k === "hl") return null;
  const p = s.p, g = geo(p);
  if (!(s.s === "line" || (g.d > 40 && (g.d / g.L > 0.93 || dev(p, g) <= Math.max(7, g.d * 0.06))))) return null;
  const x0 = p[0], y0 = p[1], x1 = p[p.length - 2], y1 = p[p.length - 1];
  if (Math.abs(y1 - y0) < Math.abs(x1 - x0) * 0.25) return { hor: true, a: Math.min(x0, x1), b: Math.max(x0, x1), at: (y0 + y1) / 2 };
  if (Math.abs(x1 - x0) < Math.abs(y1 - y0) * 0.25) return { hor: false, a: Math.min(y0, y1), b: Math.max(y0, y1), at: (x0 + x1) / 2 };
  return null;
}
function asRect(s) {
  if (s.k === "hl") return null;
  const g = geo(s.p);
  if (s.s === "rect") return { x: g.minX, y: g.minY, w: g.w, h: g.h };
  if (s.s || g.n < 8 || g.w < 90 || g.h < 50 || g.d > 0.25 * g.diag) return null;
  return rectFit(s.p, g) < 0.07 ? { x: g.minX, y: g.minY, w: g.w, h: g.h } : null;
}
function spans(ln, b) {
  const pad = 14;
  if (ln.hor) return ln.at > b.y + pad && ln.at < b.y + b.h - pad && ln.a < b.x + b.w * 0.3 && ln.b > b.x + b.w * 0.7;
  return ln.at > b.x + pad && ln.at < b.x + b.w - pad && ln.a < b.y + b.h * 0.3 && ln.b > b.y + b.h * 0.7;
}
function splitAt(fr, start, len, at) {
  const tot = fr.reduce((a, b) => a + b, 0); let acc = start;
  for (let i = 0; i < fr.length; i++) {
    const sz = fr[i] / tot * len;
    if (at > acc + 10 && at < acc + sz - 10) { const a = (at - acc) / sz * fr[i]; fr.splice(i, 1, a, fr[i] - a); return i; }
    acc += sz;
  }
  return -1;
}
function tableCheck(st) {
  const ln = asLine(st); if (!ln) return false;
  const k = N.ink;
  for (const o of k.objs) {
    if (o.t !== "table" || !spans(ln, o)) continue;
    if (ln.hor) { const i = splitAt(o.rs, o.y, o.h, ln.at); if (i >= 0) o.cells.splice(i + 1, 0, o.cs.map(() => "")); }
    else { const i = splitAt(o.cs, o.x, o.w, ln.at); if (i >= 0) o.cells.forEach(row => row.splice(i + 1, 0, "")); }
    k.strokes = k.strokes.filter(s => s !== st);
    redraw(); drawObjs(); return true;
  }
  for (let j = k.strokes.length - 1; j >= 0; j--) {
    const r = k.strokes[j]; if (r === st) continue;
    const b = asRect(r); if (!b || !spans(ln, b)) continue;
    const lines = k.strokes.filter(s => s !== r).map(s => [s, asLine(s)]).filter(([, l]) => l && spans(l, b));
    const t = { id: uidk(), t: "table", x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.w), h: Math.round(b.h), rs: [1], cs: [1], cells: [[""]] };
    for (const [, l] of lines.sort((a, c) => a[1].at - c[1].at)) {
      if (l.hor) { const i = splitAt(t.rs, t.y, t.h, l.at); if (i >= 0) t.cells.splice(i + 1, 0, t.cs.map(() => "")); }
      else { const i = splitAt(t.cs, t.x, t.w, l.at); if (i >= 0) t.cells.forEach(row => row.splice(i + 1, 0, "")); }
    }
    const gone = new Set([r, ...lines.map(x => x[0])]);
    k.strokes = k.strokes.filter(s => !gone.has(s));
    k.objs.push(t);
    redraw(); drawObjs();
    toast("표로 바꿨습니다. 펜을 끝내면 칸에 글을 적을 수 있습니다", 3200);
    return true;
  }
  return false;
}
function inkSnapBefore(st) { const k = N.ink; const i = k.strokes.indexOf(st); if (i >= 0) { k.strokes.splice(i, 1); inkSnap(); k.strokes.splice(i, 0, st); } else inkSnap(); }
function addTable() {
  if (!N.ink) N.ink = { h: 700, strokes: [], objs: [], v: 0, saved: 0 };
  inkSnap();
  const y = Math.max(30, Math.round(inkBottom() + 30));
  N.ink.objs.push({ id: uidk(), t: "table", x: 40, y, w: 600, h: 150, rs: [1, 1, 1], cs: [1, 1, 1], cells: [["", "", ""], ["", "", ""], ["", "", ""]] });
  showInk(); inkDirty(); scrollToInkY(y);
}
function scrollToInkY(y) {
  const st = N.dom && $(".stage", N.dom.inkBox); if (!st) return;
  setTimeout(() => { const r = st.getBoundingClientRect(), sr = N.dom.scroll.getBoundingClientRect(); N.dom.scroll.scrollTop += r.top - sr.top + y * P.sc - 120; }, 30);
}

/* 사진 */
let photoIn = null;
function pickPhoto() {
  if (!canWrite) return;
  if (!photoIn) { photoIn = h("input", { type: "file", accept: "image/*", multiple: true, hidden: true, onchange: async () => { const fs = [...photoIn.files]; photoIn.value = ""; for (const f of fs) await addPhoto(f); } }); document.body.append(photoIn); }
  photoIn.click();
}
async function shrink(file, max, q) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const f = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement("canvas"); c.width = Math.round(img.naturalWidth * f); c.height = Math.round(img.naturalHeight * f);
    const ctx = c.getContext("2d"); ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise(r => c.toBlob(r, "image/jpeg", q));
    return { blob, w: c.width, h: c.height, data: q < 0.8 ? c.toDataURL("image/jpeg", q) : "" };
  } finally { URL.revokeObjectURL(url); }
}
async function addPhoto(file) {
  if (!file || !/^image\//.test(file.type || "image/")) return;
  if (!db) { toast("저장소에 연결되지 않았습니다"); return; }
  toast("사진을 넣는 중…", 8000);
  try {
    let src = "", aid = "", w = 0, hh = 0;
    if (assets) {
      try { const r = await shrink(file, 1800, 0.85); const up = await assets.upload(r.blob); src = up.url || ("/_blob/" + up.id); aid = up.id; w = r.w; hh = r.h; } catch { src = ""; }
    }
    if (!src) {
      let r = await shrink(file, 1280, 0.72);
      if (r.data.length > 700000) r = await shrink(file, 900, 0.6);
      if (r.data.length > 700000) { toast("사진이 너무 커서 넣지 못했습니다"); return; }
      const pid = uidk() + uidk();
      await db.doc("photos/" + pid).set({ data: r.data, createdAt: Date.now(), by: uid || "" });
      PHOTO[pid] = r.data; src = "db:" + pid; w = r.w; hh = r.h;
    }
    if (!N.dom) return;
    if (!N.ink) N.ink = { h: 700, strokes: [], objs: [], v: 0, saved: 0 };
    inkSnap();
    const W = Math.min(560, w), H = Math.round(W * hh / w), y = Math.round(inkBottom() + 30);
    N.ink.objs.push({ id: uidk(), t: "img", x: 40, y, w: W, h: H, src, aid });
    showInk(); inkDirty(); flushInk(); scrollToInkY(y);
    toast("사진을 넣었습니다. 위에 펜으로 표시할 수 있습니다");
  } catch { toast("사진을 넣지 못했습니다"); }
}
async function photoBlob(o) {
  try {
    if (String(o.src).startsWith("db:")) { const pid = o.src.slice(3); let d = PHOTO[pid]; if (!d) { const s = await db.doc("photos/" + pid).get(); d = s.exists ? s.data().data : ""; } return d ? await (await fetch(d)).blob() : null; }
    return await (await fetch(o.src)).blob();
  } catch { return null; }
}
function inkCleanup(objs) {
  for (const o of arr(objs)) if (o.t === "img") {
    if (String(o.src).startsWith("db:")) db.doc("photos/" + o.src.slice(3)).delete().catch(() => {});
    else if (o.aid && assets) assets.delete(o.aid).catch(() => {});
  }
}

/* 올가미 선택 */
function inPoly(x, y, poly) {
  let ins = false;
  for (let i = 0, j = poly.length - 2; i < poly.length; j = i, i += 2) {
    const xi = poly[i], yi = poly[i + 1], xj = poly[j], yj = poly[j + 1];
    if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) ins = !ins;
  }
  return ins;
}
function selBox(sel) {
  let minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
  for (const s of sel.strokes) for (let i = 0; i < s.p.length; i += 2) { minX = Math.min(minX, s.p[i]); maxX = Math.max(maxX, s.p[i]); minY = Math.min(minY, s.p[i + 1]); maxY = Math.max(maxY, s.p[i + 1]); }
  for (const o of sel.objs) { minX = Math.min(minX, o.x); minY = Math.min(minY, o.y); maxX = Math.max(maxX, o.x + o.w); maxY = Math.max(maxY, o.y + o.h); }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}
function finishLasso(poly) {
  const k = N.ink;
  const strokes = k.strokes.filter(s => { let n = 0; for (let i = 0; i < s.p.length; i += 2) if (inPoly(s.p[i], s.p[i + 1], poly)) n++; return n >= s.p.length / 4; });
  const objs = k.objs.filter(o => inPoly(o.x + o.w / 2, o.y + o.h / 2, poly) || inPoly(o.x + 10, o.y + 10, poly));
  P.sel = strokes.length || objs.length ? { strokes, objs, b: null } : null;
  if (P.sel) P.sel.b = selBox(P.sel);
  redraw(); selBar();
}
function clearSel() { if (!P.sel) return; P.sel = null; redraw(); selBar(); }
function selBar() {
  const st = N.dom && N.dom.inkBox && $(".stage", N.dom.inkBox); if (!st) return;
  let bar = $(".selbar", st);
  if (!P.sel || !N.pen) { if (bar) bar.remove(); return; }
  if (!bar) { bar = h("div", { class: "selbar" }); st.append(bar); }
  const sel = P.sel, b = sel.b, one = sel.objs.length === 1 && !sel.strokes.length ? sel.objs[0] : null;
  const btn = (t, fn, cls = "") => h("button", { type: "button", class: cls, onclick: (e) => { e.stopPropagation(); fn(); } }, t);
  const kids = [];
  if (sel.strokes.some(s => s.k !== "hl") && sample && canImages) kids.push(btn("글자로", toText));
  if (one && one.t === "table") kids.push(btn("+ 행", () => tableGrow(one, "r")), btn("+ 열", () => tableGrow(one, "c")));
  if (sel.strokes.length) kids.push(...INK_COLORS.map(c => h("button", { type: "button", class: "sdot", style: `background:${c}`, "aria-label": "색 바꾸기", onclick: (e) => { e.stopPropagation(); inkSnap(); sel.strokes.forEach(s => { if (s.k !== "hl") s.c = c; }); redraw(); inkDirty(); } })));
  kids.push(btn("복제", dupSel), btn("삭제", delSel, "danger"));
  bar.replaceChildren(...kids);
  bar.style.left = Math.max(4, (b.x - 8) * P.sc) + "px";
  bar.style.top = Math.max(4, (b.y - 8) * P.sc - 48) + "px";
}
function tableGrow(o, dir) {
  inkSnap();
  if (dir === "r") { const avg = o.rs.reduce((a, b) => a + b, 0) / o.rs.length; o.rs.push(avg); o.h = Math.round(o.h * (o.rs.length) / (o.rs.length - 1)); o.cells.push(o.cs.map(() => "")); }
  else { const avg = o.cs.reduce((a, b) => a + b, 0) / o.cs.length; o.cs.push(avg); o.w = Math.min(INK_W - o.x - 10, Math.round(o.w * o.cs.length / (o.cs.length - 1))); o.cells.forEach(r => r.push("")); }
  P.sel.b = selBox(P.sel); drawObjs(); redraw(); inkDirty();
}
function delSel() {
  const sel = P.sel; if (!sel) return; inkSnap();
  N.ink.strokes = N.ink.strokes.filter(s => !sel.strokes.includes(s));
  N.ink.objs = N.ink.objs.filter(o => !sel.objs.includes(o));
  P.sel = null; redraw(); drawObjs(); inkDirty();
}
function dupSel() {
  const sel = P.sel; if (!sel) return; inkSnap();
  const ns = sel.strokes.map(s => ({ ...s, p: s.p.map((v, i) => v + 24) }));
  const no = sel.objs.map(o => ({ ...JSON.parse(JSON.stringify(o)), id: uidk(), x: o.x + 24, y: o.y + 24 }));
  N.ink.strokes.push(...ns); N.ink.objs.push(...no);
  P.sel = { strokes: ns, objs: no }; P.sel.b = selBox(P.sel); redraw(); drawObjs(); inkDirty();
}
async function toText() {
  const sel = P.sel; if (!sel) return;
  const strokes = sel.strokes.filter(s => s.k !== "hl"), b = selBox({ strokes, objs: [] }), pad = 16, sc = 1.6;
  const c = document.createElement("canvas"); c.width = Math.round((b.w + pad * 2) * sc); c.height = Math.round((b.h + pad * 2) * sc);
  const ctx = c.getContext("2d"); ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height); ctx.setTransform(sc, 0, 0, sc, (pad - b.x) * sc, (pad - b.y) * sc);
  for (const s of strokes) drawStroke(ctx, { ...s, c: "#000" });
  const blob = await new Promise(r => c.toBlob(r, "image/png"));
  toast("글자로 바꾸는 중…", 15000);
  try {
    const r = await sample("이미지는 한국어 손글씨다. 적힌 글자를 그대로 텍스트로 옮겨라. 줄바꿈은 유지하고, 설명·따옴표 없이 옮긴 글만 답한다. 읽을 수 없는 글자는 (?)로 둔다.", { images: [blob], modelTier: "default" });
    const t = String(r && r.text || "").trim();
    if (!t) throw 0;
    inkSnap();
    N.ink.strokes = N.ink.strokes.filter(s => !strokes.includes(s));
    P.sel = null; redraw(); drawObjs(); inkDirty();
    appendText(t);
    toast(M.id && M.id === N.id ? "글자로 바꿔 기타 메모 칸에 넣었습니다" : "글자로 바꿔 노트 끝에 넣었습니다", 3200);
  } catch (e) { toast(e && e.code === "rate_limited" ? "AI 사용량이 잠시 찼습니다. 조금 뒤에 다시 해 주세요" : "글자로 바꾸지 못했습니다"); }
}
function appendText(t) {
  if (M.id && M.id === N.id) {
    flushEds();
    M.data.memo = (M.data.memo.trim() ? M.data.memo.replace(/\s+$/, "") + "\n" : "") + t;
    if (M.dom && M.dom.memoEd && M.dom.memoEd.el.isConnected) M.dom.memoEd.set(M.data.memo);
    schedMeeting();
  } else if (N.dom && N.dom.ed) {
    flushEds(); N.dom.bed.append(t); N.dom.bed.flush();
  }
}

/* 입력 */
function inkPt(cv, e) { const r = cv.getBoundingClientRect(), sc = r.width / INK_W; return [Math.round((e.clientX - r.left) / sc), Math.round((e.clientY - r.top) / sc)]; }
function bindInk(cv) {
  cv.addEventListener("pointerdown", (e) => {
    if (!N.pen) return;
    if (e.pointerType === "pen") P.seenPen = true;
    if (e.pointerType === "touch" && P.seenPen) { P.scrollY = e.clientY; cv.setPointerCapture(e.pointerId); return; }
    e.preventDefault(); cv.setPointerCapture(e.pointerId);
    const [x, y] = inkPt(cv, e);
    if (P.tool === "lasso") {
      const b = P.sel && P.sel.b;
      if (b) {
        const items = { strokes: P.sel.strokes.map(s => s.p.slice()), objs: P.sel.objs.map(o => ({ x: o.x, y: o.y, w: o.w, h: o.h })), b: { ...b } };
        if (Math.hypot(x - (b.x + b.w + 8), y - (b.y + b.h + 8)) < 26) { inkSnap(); P.cur = { scale: true, x0: x, y0: y, orig: items }; return; }
        if (x > b.x - 14 && x < b.x + b.w + 14 && y > b.y - 14 && y < b.y + b.h + 14) { inkSnap(); P.cur = { move: true, x0: x, y0: y, orig: items }; return; }
      }
      P.sel = null; selBar(); P.cur = { lasso: [x, y] }; return;
    }
    if (P.tool === "erase") { P.cur = { erase: true, removed: [] }; inkSnap(); eraseAt(x, y); return; }
    clearSel();
    const hl = P.tool === "hl";
    P.cur = { c: hl ? P.hl : P.color, w: hl ? HL_W[P.size] : SIZES[P.size] * (e.pointerType === "pen" ? 1 : 1.2), k: hl ? "hl" : undefined, p: [x, y] };
  });
  cv.addEventListener("pointermove", (e) => {
    if (P.scrollY != null) { N.dom.scroll.scrollTop -= e.clientY - P.scrollY; P.scrollY = e.clientY; return; }
    const c = P.cur; if (!c) return;
    const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    const list = evs.length ? evs : [e];
    if (c.move || c.scale) {
      const [x, y] = inkPt(cv, list[list.length - 1]), o = c.orig, sel = P.sel;
      if (c.move) {
        const dx = x - c.x0, dy = y - c.y0;
        sel.strokes.forEach((s, i) => { s.p = o.strokes[i].map((v, j) => v + (j % 2 ? dy : dx)); });
        sel.objs.forEach((ob, i) => { ob.x = o.objs[i].x + dx; ob.y = o.objs[i].y + dy; });
      } else {
        const f = Math.min(5, Math.max(0.2, (((x - o.b.x) / Math.max(o.b.w, 1)) + ((y - o.b.y) / Math.max(o.b.h, 1))) / 2));
        sel.strokes.forEach((s, i) => { s.p = o.strokes[i].map((v, j) => j % 2 ? o.b.y + (v - o.b.y) * f : o.b.x + (v - o.b.x) * f); });
        sel.objs.forEach((ob, i) => { const q = o.objs[i]; ob.x = o.b.x + (q.x - o.b.x) * f; ob.y = o.b.y + (q.y - o.b.y) * f; ob.w = q.w * f; ob.h = q.h * f; });
      }
      sel.b = selBox(sel); paintSoon(); drawObjs(); return;
    }
    for (const ev of list) {
      const [x, y] = inkPt(cv, ev);
      if (c.erase) { eraseAt(x, y); continue; }
      if (c.lasso) { c.lasso.push(x, y); continue; }
      const p = c.p, lx = p[p.length - 2], ly = p[p.length - 1];
      if (c.s === "line") { const q = straight(p[0], p[1], x, y); p[2] = q[2]; p[3] = q[3]; continue; }
      if (c.s) continue;
      if (Math.abs(x - lx) + Math.abs(y - ly) < 3) continue;
      if (c.k !== "hl") {
        const ctx = inkCtx(); ctx.strokeStyle = c.c; ctx.lineWidth = c.w; ctx.lineCap = "round";
        ctx.beginPath(); ctx.moveTo(lx, ly); ctx.lineTo(x, y); ctx.stroke();
      }
      p.push(x, y);
      clearTimeout(P.hold); P.hold = setTimeout(holdSnap, 550);
    }
    if (c.lasso || c.k === "hl" || c.s) paintSoon();
  });
  const end = () => {
    clearTimeout(P.hold);
    if (P.scrollY != null) { P.scrollY = null; return; }
    const c = P.cur; P.cur = null; if (!c) return;
    if (c.move || c.scale) { inkDirty(); selBar(); redraw(); return; }
    if (c.lasso) { finishLasso(c.lasso); return; }
    if (c.erase) { if (!c.removed.length) P.undo.pop(); else inkDirty(); return; }
    inkSnap();
    N.ink.strokes.push(c); delete c.snapped;
    if (!tableCheck(c)) redraw();
    inkDirty();
  };
  cv.addEventListener("pointerup", end); cv.addEventListener("pointercancel", end);
}
function eraseAt(x, y) {
  const keep = [];
  for (const s of N.ink.strokes) {
    let hit = false; const r = s.k === "hl" ? 14 : 11;
    for (let i = 0; i < s.p.length; i += 2) if (Math.abs(s.p[i] - x) < r && Math.abs(s.p[i + 1] - y) < r) { hit = true; break; }
    if (!hit && s.s && s.p.length <= 10) for (let i = 2; i < s.p.length; i += 2) if (segDist(x, y, s.p[i - 2], s.p[i - 1], s.p[i], s.p[i + 1]) < 10) { hit = true; break; }
    if (hit) P.cur.removed.push(s); else keep.push(s);
  }
  if (keep.length !== N.ink.strokes.length) { N.ink.strokes = keep; redraw(); }
}
function segDist(px, py, x0, y0, x1, y1) {
  const dx = x1 - x0, dy = y1 - y0, l = dx * dx + dy * dy; let t = l ? ((px - x0) * dx + (py - y0) * dy) / l : 0; t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x0 + t * dx), py - (y0 + t * dy));
}

/* 펜 도구 막대 */
function startPen() {
  if (!canWrite) return;
  if (!N.ink) N.ink = { h: 700, strokes: [], objs: [], v: 0, saved: 0 };
  N.pen = true; P.undo = []; P.sel = null;
  N.dom.inkBox.classList.add("live"); showInk();
  N.dom.penB.classList.add("on");
  const bar = h("div", { class: "pens", id: "pens" });
  const tool = (k, ic, label) => h("button", { class: "ib" + (P.tool === k ? " on" : ""), type: "button", "aria-label": label, title: label, "aria-pressed": String(P.tool === k), onclick: () => { P.tool = k; if (k !== "lasso") clearSel(); paint(); } }, icon(ic));
  const paint = () => {
    const cols = P.tool === "hl" ? HL_COLORS : INK_COLORS, curC = P.tool === "hl" ? P.hl : P.color;
    bar.replaceChildren(
      tool("pen", "i-pen", "펜"), tool("hl", "i-hl", "형광펜"), tool("erase", "i-erase", "지우개"), tool("lasso", "i-lasso", "올가미 (골라서 옮기기·크기·글자로)"),
      h("span", { class: "sep" }),
      ...(P.tool === "pen" || P.tool === "hl" ? [
        ...cols.map(c => h("button", { class: "dot", type: "button", style: `background:${c}`, "aria-label": "색", "aria-pressed": String(curC === c), onclick: () => { if (P.tool === "hl") P.hl = c; else P.color = c; paint(); } })),
        h("button", { class: "ib size", type: "button", "aria-label": "굵기", title: "굵기", onclick: () => { P.size = (P.size + 1) % 3; paint(); } }, h("i", { style: `width:${[5, 8, 12][P.size]}px;height:${[5, 8, 12][P.size]}px` })),
        h("span", { class: "sep" })] : []),
      h("button", { class: "ib", type: "button", "aria-label": "표 넣기", title: "표 넣기", onclick: addTable }, icon("i-table")),
      h("button", { class: "ib", type: "button", "aria-label": "사진 찍기·넣기", title: "사진 찍기·넣기", onclick: pickPhoto }, icon("i-camera")),
      h("button", { class: "ib", type: "button", "aria-label": "되돌리기", title: "되돌리기", onclick: inkUndo }, icon("i-undo")),
      h("span", { class: "sep" }),
      h("button", { class: "tbtn", type: "button", onclick: stopPen }, "완료"));
  };
  paint();
  pane.append(bar);
  if (!store.get("mn11.penTip")) { store.set("mn11.penTip", 1); toast("선을 긋고 잠깐 멈추면 반듯한 선·네모·동그라미가 됩니다. 네모 안에 선을 그으면 표가 됩니다", 6000); }
  setTimeout(() => N.dom.inkBox.scrollIntoView({ behavior: "smooth", block: "start" }), 30);
}
function inkUndo() {
  const u = P.undo.pop(); if (!u) return;
  Object.assign(N.ink, { h: u.h, strokes: u.strokes, objs: u.objs });
  P.sel = null; showInk(); inkDirty();
}
function stopPen() {
  if (!N.pen) return;
  N.pen = false; P.cur = null; P.sel = null;
  const bar = $("#pens"); if (bar) bar.remove();
  if (N.dom) { N.dom.inkBox.classList.remove("live"); N.dom.penB.classList.remove("on"); redraw(); selBar(); if (!inkHas()) { N.dom.inkBox.hidden = true; if (N.dom.ed) N.dom.ed.style.minHeight = ""; } }
  flushInk();
}
function queueInk() { clearTimeout(N.inkT); N.inkT = setTimeout(flushInk, 1500); }
async function flushInk() {
  clearTimeout(N.inkT);
  const ink = N.ink; if (!ink) return;
  const v = ink.v || 0;
  if (ink.saved === v) return;
  if (!v && !inkHas()) return;
  try {
    const id = await ensureNote();
    const data = { h: ink.h, strokes: ink.strokes.map(s => { const o = { c: s.c, w: s.w, p: s.p.map(Math.round).join(",") }; if (s.k) o.k = s.k; if (s.s) o.s = s.s; return o; }), objs: ink.objs.map(o => ({ ...o, x: Math.round(o.x), y: Math.round(o.y), w: Math.round(o.w), h: Math.round(o.h) })) };
    if (JSON.stringify(data).length > 900000) { toast("필기가 너무 많아 저장하지 못했습니다. 새 노트에 이어 쓰세요"); return; }
    await db.doc("inks/" + id).set(data);
    const has = inkHas();
    await db.doc("meetings/" + id).update({ hasInk: has, updatedAt: Date.now() });
    const m = S.meetings.find(x => x.id === id); if (m) m.hasInk = has;
    ink.saved = v;
  } catch { toast("필기를 저장하지 못했습니다"); }
}
function inkTablesText() {
  if (!N.ink) return "";
  return N.ink.objs.filter(o => o.t === "table" && o.cells.some(r => r.some(Boolean))).sort((a, b) => a.y - b.y)
    .map((o, i) => `[필기 표 ${i + 1}]\n` + o.cells.map(r => "| " + r.map(c => String(c || "").replace(/\n/g, " ")).join(" | ") + " |").join("\n")).join("\n\n");
}
async function inkImage() {
  const ink = N.ink; if (!ink || !(ink.strokes.length || ink.objs.some(o => o.t === "table"))) return null;
  const H = Math.min(ink.h, inkBottom() + 40), sc = 1.25;
  const c = document.createElement("canvas"); c.width = INK_W * sc; c.height = H * sc;
  const ctx = c.getContext("2d"); ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height); ctx.scale(sc, sc);
  for (const o of ink.objs) {
    if (o.t === "img") { ctx.fillStyle = "#f2f2f2"; ctx.fillRect(o.x, o.y, o.w, o.h); ctx.fillStyle = "#999"; ctx.font = "14px sans-serif"; ctx.fillText("[사진 · 따로 첨부]", o.x + 10, o.y + 22); continue; }
    ctx.strokeStyle = "#555"; ctx.lineWidth = 1.2; ctx.strokeRect(o.x, o.y, o.w, o.h);
    const R = o.rs.reduce((a, b) => a + b, 0), C = o.cs.reduce((a, b) => a + b, 0);
    let yy = o.y; o.rs.forEach((rf, r) => { let xx = o.x; const rh = rf / R * o.h; o.cs.forEach((cf, ci) => { const cw = cf / C * o.w; ctx.strokeRect(xx, yy, cw, rh); ctx.fillStyle = "#000"; ctx.font = "15px sans-serif"; ctx.fillText(String((o.cells[r] || [])[ci] || "").slice(0, 40), xx + 6, yy + 20); xx += cw; }); yy += rh; });
  }
  for (const s of ink.strokes) if (s.k === "hl") drawStroke(ctx, s);
  for (const s of ink.strokes) if (s.k !== "hl") drawStroke(ctx, { ...s, c: s.c === "#1c1c1e" ? "#000" : s.c });
  return new Promise(r => c.toBlob(r, "image/png"));
}
async function inkPhotos(max) {
  if (!N.ink) return [];
  const out = [];
  for (const o of N.ink.objs.filter(o => o.t === "img").sort((a, b) => a.y - b.y).slice(0, max)) { const b = await photoBlob(o); if (b) out.push(b); }
  return out;
}

/* ---------- 정리하기 ---------- */
function orgPop(anchor) {
  const m = S.meetings.find(x => x.id === N.id);
  const isMeet = !!(M.id && M.id === N.id && M.data), ty = isMeet ? (M.data.mtype || "일반 회의") : "", tr = TYPE_RULES[ty];
  const cur = { style: (tr && tr.style) || (m && m.reportStyle) || defStyle() };
  const typeBox = tr ? h("div", { class: "hint", style: "margin:0 0 4px;padding:8px 10px;border-radius:8px;background:var(--fill);color:var(--fg)" }, h("b", {}, `‘${ty}’ 틀로 정리합니다`), h("br"), tr.brief, h("br"), h("span", { style: "color:var(--muted)" }, "회의 종류는 회의 정보(일시·유형)에서 바꿀 수 있습니다. 아래 방향은 보통 그대로 두면 됩니다")) : null;
  const seg = h("div", { class: "seg" }), hint = h("p", { class: "hint", style: "margin:0" });
  const paint = () => { seg.replaceChildren(...STYLES.map(s => h("button", { type: "button", "aria-pressed": String(cur.style === s.k), onclick: () => { cur.style = s.k; paint(); } }, s.label))); hint.textContent = STYLES.find(s => s.k === cur.style).hint; };
  paint();
  const extra = h("input", { type: "text", placeholder: "이번만 추가 지시 (선택) · 예: CEO 보고용으로", "aria-label": "추가 지시" });
  const go_ = () => { const ex = extra.value.trim(); closePop(); runOrganize(cur.style, ex); };
  extra.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); go_(); } });
  const p = openPop(anchor, [h("h3", {}, tr ? "정리" : "정리 방향"), typeBox, tr ? h("div", { class: "hint", style: "margin:4px 0 0" }, "문체·분량 (선택)") : null, seg, hint, extra,
    inkHas() ? h("p", { class: "hint", style: "margin:0" }, canImages ? "필기·표·사진도 AI가 읽어서 함께 정리합니다." : "이 화면에서는 필기·사진을 AI에 보낼 수 없어 글과 표만 정리합니다.") : null,
    h("div", { style: "display:flex;gap:8px;justify-content:space-between;align-items:center" }, h("button", { class: "tbtn", type: "button", style: "padding:0;font-size:14px;font-weight:500", onclick: () => go("rules") }, "내 정리 기준"), h("button", { class: "btn primary", type: "button", onclick: go_ }, m && m.report ? "다시 정리" : "정리하기"))]);
  setTimeout(() => extra.focus({ preventScroll: true }), 50);
  return p;
}
function organizePrompt(m, text, style, extra, hasImg, meet) {
  return `너는 MBB 출신 전략 컨설턴트이자 사내 기록 정리 담당이다. 아래 원문(${isMeeting(m) ? "회의 기록 또는 대본" : "메모"})을 사용자의 정리 기준에 맞춰 정리하고 JSON 객체 하나로만 답하라.

반드시 지킬 것
- 원문에 없는 사실·숫자·담당·기한은 만들지 않는다. 모르면 "미정"으로 두거나 checks에 적는다.
- 업계에서 영어로 쓰는 약어·용어(예: LTV, CC, CVR, AOV, CAC, ROAS, SEO, KPI, D2C, B2B, MD, SKU)와 브랜드·제품·서비스 이름은 원문 그대로 쓴다. 한글로 번역하거나 풀어 쓰지 않는다. 뜻 설명이 꼭 필요하면 처음 한 번만 괄호로 짧게 붙인다.
- decisions에는 실제로 확정된 것만 넣는다. 의견·제안·보류는 sections나 risks에 넣는다.
- 한국어 개조식(~함, ~임, 명사형 종결). '~다' 서술문, ' / ' 연결, ▶ 기호를 쓰지 않는다.
- 가장 중요한 문장 1~2곳은 ==문장==, 문제·위험 키워드는 !!키워드!!, 방향·해법 키워드는 ^^키워드^^ 로 감싼다. 각각 전체에서 3회 이내.
- 원문이 짧은 메모면 억지로 늘리지 않는다. 해당 없는 항목은 빈 배열로 둔다.
- ideas에는 새로운 시도·개선 아이디어를 빠짐없이 넣는다(아이디어 판에 모인다).${meet ? "\n- 원문은 회의 양식(안건별 논의·결정·할 일)과 녹음 대본이다. 양식에 작성자가 직접 적은 결정·할 일은 확정된 것으로 보고 그대로 반영하고, 대본은 근거로 쓴다. 양식에 적힌 할 일은 actions에 모두 포함한다.\n- actions는 비우지 않는다. 대본에서 누가 하기로 한 일(\"제가 ~할게요\", \"~하기로\", \"다음 회의까지\", 요청·부탁)을 빠짐없이 찾아 넣고, 말한 사람이 분명하면 그 사람을 담당으로 적는다. 명시된 할 일이 없으면 논의 흐름상 바로 이어져야 할 다음 액션 1~3개를 task 앞에 \"(제안) \"을 붙여 넣고 담당·기한은 미정으로 둔다.\n- agenda: 양식의 안건 번호 순서대로, 대본·메모에서 확인되는 그 안건의 결정과 할 일을 적는다. 확인되지 않으면 빈 값으로 둔다." : ""}${hasImg ? "\n- 첨부 이미지는 작성자의 손글씨 필기와 회의 중 찍은 사진(화이트보드·자료 등)이다. 읽어서 원문과 함께 반영하고, 읽기 어려운 부분은 checks에 적는다." : ""}

사용자의 정리 기준 (최우선)
${rulesText()}

이번 정리 방향: ${style.label}
- ${style.rule}${meet && isInterview(M.data) ? interviewPrompt() : style.k === "report" && (text || "").length > 15000 ? "\n- 이번 원문은 긴 회의다. sections는 정확히 6개, 각 section의 points는 정확히 7개로 쓴다. points는 한 줄에 사실·숫자·근거·발언자를 함께 담아 구체적으로 쓴다." : style.k === "report" && (text || "").length > 7000 ? "\n- sections는 정확히 5개, 각 section의 points는 정확히 5개로 쓴다." : ""}${meet && TYPE_RULES[M.data.mtype] ? `

회의 종류별 정리 방식 (${M.data.mtype})
- ${TYPE_RULES[M.data.mtype].rule}` : ""}
${extra ? `\n이번만 추가 지시 (정리 기준보다 우선)\n- ${extra}\n` : ""}
출력 형식
{"title":"명사형 짧은 제목, 25자 안팎",
"summary":{"task":"이 기록이 다루는 핵심 질문 1줄","conclusion":"무슨 일이 있었고 이제 무엇을 해야 하는지 1~2줄","findings":["검토 결과 (개수는 이번 정리 방향을 따름, 없으면 2~4개)"],"next":["향후 과제 1~3개"]},
"sections":[{"head":"현황·쟁점·대안·실행 같은 주제어","message":"결론 문장 30자 안팎","points":["개조식 한 줄. 개수는 위 '이번 정리 방향'에서 정한 개수를 반드시 채운다"]}],
"decisions":[{"what":"확정된 것","why":"이유 또는 원문 근거"}],
"actions":[{"task":"무엇을 (동사로 끝냄)","owner":"담당 또는 미정","due":"기한 또는 미정","decider":"담당이나 기한이 미정이면 누가 정해야 하는지, 아니면 빈 문자열","quad":"q1|q2|q3|q4","why":"그 사분면인 이유 한 줄"}],
"risks":[{"issue":"리스크·쟁점","watch":"무엇이 확인되면 판단이 바뀌는지"}],
"checks":[{"item":"확인이 필요한 것","type":"사실 확인|가정|결정 필요","who":"확인할 사람 또는 미정"}],
"ideas":[{"title":"아이디어 한 줄","detail":"보충 한 줄 또는 빈 문자열"}],
"share":"메신저에 바로 붙일 3~5줄 요약. 줄마다 \\n. 강조 기호 없이"${meet ? ',\n"agenda":[{"no":1,"decision":"그 안건의 결정 한 줄 또는 빈 문자열","todos":[{"task":"할 일","owner":"담당 또는 미정","due":"기한 또는 미정"}]}]' : ""}}
quad 기준: q1 긴급·임팩트 큼(지금), q2 덜 긴급·임팩트 큼(계획), q3 긴급·임팩트 작음(빨리 처리·위임), q4 덜 긴급·임팩트 작음(보류).

기록 정보
- 종류: ${meet ? "회의 (" + (M.data.mtype || "일반 회의") + ")" : "메모"}
- 날짜: ${m.date || todayStr()}

원문
${text || "(글 없음. 첨부 필기만 있음)"}`;
}
function normIvForm(f) {
  const o = (x) => (x && typeof x === "object") ? x : {}, pick = (x, ok, d) => ok.includes(x) ? x : d;
  const cr = arr(f.criteria), rf = arr(f.redFlags), c6 = o(f.change6m);
  const at = (xs, i) => xs.find(x => Math.round(+o(x).no) === i + 1) || (xs[i] && !o(xs[i]).no ? xs[i] : {});
  return {
    stage: pick(f.stage, ["1차", "2차", "과제", "최종"], "미정"),
    change6m: { result: str(c6.result), way: str(c6.way), team: str(c6.team) },
    criteria: COMPANY_CRITERIA.map((name, i) => { const x = o(at(cr, i)); return { no: i + 1, name, verdict: pick(x.verdict, ["YES", "PARTIAL", "NO"], "미확인"), evidence: str(x.evidence) }; }),
    skills: arr(f.skills).map(x => ({ name: str(o(x).name), level: pick(o(x).level, ["상", "중", "하"], "미확인"), evidence: str(o(x).evidence) })).filter(x => x.name).slice(0, 5),
    readyNow: str(f.readyNow), develop: str(f.develop),
    redFlags: RED_FLAGS.map((name, i) => { const x = o(at(rf, i)); return { no: i + 1, name, hit: x.hit === true || x.hit === "true", evidence: str(x.evidence) }; }),
    growth: pick(f.growth, ["상", "중", "하"], "미확인"), fitType: pick(f.fitType, ["즉시 전력감", "육성형", "미스핏"], "미확인"), watch: str(f.watch),
    recommend: pick(f.recommend, ["채용 강력 추천", "조건부 추천", "채용 보류", "채용 비추천"], "판단 보류"), reason: str(f.reason),
  };
}
function normInterview(v) {
  const o = (x) => (x && typeof x === "object") ? x : {}, FIT = ["충족", "부분", "미흡", "미확인"], MATCH = ["일치", "불일치", "확인 필요"];
  const vals = arr(v.values).map(x => ({ no: Math.round(+o(x).no) || 0, score: Math.max(0, Math.min(5, Math.round(+o(x).score) || 0)), evidence: str(o(x).evidence) }));
  return {
    candidate: str(v.candidate, "미정"), role: str(v.role, "미정"),
    jd: arr(v.jd).map(x => ({ req: str(o(x).req), fit: FIT.includes(o(x).fit) ? o(x).fit : "미확인", resume: str(o(x).resume), answer: str(o(x).answer) })).filter(x => x.req),
    values: CONSTANT_WAYS.map((w, i) => { const f = vals.find(x => x.no === i + 1) || (vals[i] && !vals[i].no ? vals[i] : {}); return { no: i + 1, name: w[0], score: f.score || 0, evidence: f.evidence || "" }; }),
    consistency: arr(v.consistency).map(x => ({ topic: str(o(x).topic), resume: str(o(x).resume), answer: str(o(x).answer), match: MATCH.includes(o(x).match) ? o(x).match : "확인 필요" })).filter(x => x.topic),
    form: normIvForm(o(v.form)),
    calib: (() => { const cs = arr(v.calib).map(x => ({ no: Math.round(+o(x).no) || 0, score: Math.max(0, Math.min(5, Math.round(+o(x).score) || 0)), evidence: str(o(x).evidence) })); return CALIB.map((c, i) => { const f = cs.find(x => x.no === i + 1) || (cs[i] && !cs[i].no ? cs[i] : {}); return { no: i + 1, name: c[0], w: c[1], score: f.score || 0, evidence: f.evidence || "" }; }); })(),
    star: arr(v.star).map(x => ({ claim: str(o(x).claim), s: str(o(x).s), t: str(o(x).t), a: str(o(x).a), r: str(o(x).r), own: ["본인 몫 명확", "불명확"].includes(o(x).own) ? o(x).own : "불명확", verdict: ["검증됨", "부분", "미검증"].includes(o(x).verdict) ? o(x).verdict : "미검증" })).filter(x => x.claim).slice(0, 4),
    signals: arr(v.signals).map(x => ({ kind: o(x).kind === "light" ? "light" : "red", quote: str(o(x).quote), meaning: str(o(x).meaning) })).filter(x => x.quote).slice(0, 8),
    asked: arr(v.asked).map(x => ({ q: str(o(x).q), status: ["답변함", "일부", "미질문"].includes(o(x).status) ? o(x).status : "미질문" })).filter(x => x.q).slice(0, 30),
    strengths: arr(v.strengths).map(String).filter(Boolean), concerns: arr(v.concerns).map(String).filter(Boolean), followups: arr(v.followups).map(String).filter(Boolean), overall: str(v.overall),
  };
}
function normReport(j) {
  const o = (x) => (x && typeof x === "object") ? x : {};
  const sm = o(j.summary), qk = (q) => /^q[1-4]$/.test(q) ? q : "q2";
  const dh = (s, head) => str(s).replace(new RegExp("^\\s*" + head + "\\s*[:：]\\s*"), "");
  return {
    title: str(j.title),
    summary: { task: dh(sm.task, "검토 과제"), conclusion: dh(sm.conclusion, "결론"), findings: arr(sm.findings).map(String), next: arr(sm.next).map(String) },
    sections: arr(j.sections).map(s => ({ head: str(o(s).head), message: str(o(s).message), points: arr(o(s).points).map(String) })).filter(s => s.head || s.message),
    decisions: arr(j.decisions).map(d => ({ what: str(o(d).what, typeof d === "string" ? d : ""), why: str(o(d).why) })).filter(d => d.what),
    actions: arr(j.actions).map(a => ({ task: str(o(a).task, typeof a === "string" ? a : ""), owner: str(o(a).owner, UNDEF), due: str(o(a).due, UNDEF), decider: str(o(a).decider), quad: qk(o(a).quad), why: str(o(a).why) })).filter(a => a.task),
    risks: arr(j.risks).map(r => ({ issue: str(o(r).issue, typeof r === "string" ? r : ""), watch: str(o(r).watch) })).filter(r => r.issue),
    checks: arr(j.checks).map(c => ({ item: str(o(c).item, typeof c === "string" ? c : ""), type: str(o(c).type), who: str(o(c).who, UNDEF) })).filter(c => c.item),
    ideas: arr(j.ideas).map(i => ({ title: str(o(i).title, typeof i === "string" ? i : ""), detail: str(o(i).detail) })).filter(i => i.title),
    share: str(j.share),
    interview: j.interview && typeof j.interview === "object" ? normInterview(o(j.interview)) : null,
    agenda: arr(j.agenda).map(a => ({ no: +o(a).no || 0, decision: str(o(a).decision), todos: arr(o(a).todos).map(t => ({ task: str(o(t).task), owner: str(o(t).owner, UNDEF), due: str(o(t).due, UNDEF) })).filter(t => t.task) })),
  };
}
async function runOrganize(styleKey, extra = "") {
  if (N.busy) return;
  flushEds();
  if (!sample) { toast("AI를 쓸 수 없는 화면입니다 (claude.ai에서 열어 주세요)"); return; }
  const hasInk = inkHas(), meet = !!(M.id && M.id === N.id);
  const tbl = inkTablesText();
  const content = (meet ? meetingDigest() : N.text) + (tbl ? "\n\n" + tbl : "");
  if (meet ? (!M.data.title.trim() && !M.tx.trim() && !M.data.memo.trim() && M.data.agenda.every(a => !a.title && !a.discuss && !a.decision && !a.todos.length) && !hasInk) : (!N.text.trim() && !hasInk)) { toast("먼저 내용을 적어 주세요"); return; }
  let id;
  try { if (meet) { await flushMeeting(); await flushTx(); } else await flushNote(); await flushInk(); id = await ensureNote(); } catch { toast("저장소에 연결되지 않았습니다"); return; }
  const m = S.meetings.find(x => x.id === id); if (!m) return;
  const style = STYLES.find(s => s.k === (styleKey || m.reportStyle || defStyle())) || STYLES[0];
  N.busy = true; N.ctl = new AbortController();
  const d = N.dom; d.prog.replaceChildren(h("i")); d.orgB.disabled = true;
  d.orgB.lastChild.textContent = "정리 중…";
  try {
    const imgs = [];
    if (hasInk && canImages) { const a = await inkImage(); if (a) imgs.push(a); imgs.push(...await inkPhotos(4)); }
    const opts = { signal: N.ctl.signal, modelTier: "complex" };
    if (imgs.length) opts.images = imgs;
    const j = await sample.json(organizePrompt(m, content.slice(0, MAX_TX + 20000), style, extra, imgs.length > 0, meet), opts);
    const r = normReport(j || {});
    if (!r.summary.conclusion && !r.sections.length && !r.actions.length) throw { code: "empty" };
    const patch = { report: r, reportStyle: style.k, reportAt: Date.now(), aiDone: true,
      summary: [strip(r.summary.conclusion), ...r.summary.findings.map(strip)].filter(Boolean),
      decisions: r.decisions.map(x => strip(x.what)), actions: r.actions.map(a => ({ task: strip(a.task), owner: a.owner, due: a.due })),
      issues: r.risks.map(x => strip(x.issue)), ideas: r.ideas, questions: r.checks.map(c => strip(c.item)) };
    if (meet && !M.data.title.trim() && r.title) { patch.title = strip(r.title); M.data.title = patch.title; }
    if (JSON.stringify(patch).length > 400000) throw { code: "too_big" };
    await db.doc("meetings/" + id).update(patch);
    Object.assign(m, patch);
    const na = await syncActions(m, r.actions), ni = await syncIdeas(m, r.ideas);
    if (meet && M.id === id) fillAgenda(r);
    if (N.dom && N.dom.id === S.sel && N.id === id) { N.view = meet && store.get("mn.mview") === "both" && !narrow() ? "both" : "rep"; N.dom.key = ""; (meet ? patchMeeting : patchNote)(m); N.dom.scroll.scrollTop = 0; }
    toast(["정리했습니다", na ? `할 일 ${na}건` : "", ni ? `아이디어 ${ni}건` : ""].filter(Boolean).join(" · "), 3200);
  } catch (e) {
    toast((e && e.name === "AbortError") ? "중지했습니다" : e && e.code === "not_granted" ? "AI 사용이 허용되지 않았습니다" : e && e.code === "rate_limited" ? "AI 사용량이 많습니다. 잠시 뒤 다시 눌러 주세요" : e && e.code === "too_big" ? "정리 결과가 너무 큽니다. ‘짧게’로 다시 시도해 주세요" : "정리하지 못했습니다. 다시 눌러 주세요", 3600);
  } finally {
    N.busy = false; N.ctl = null;
    if (N.dom) { N.dom.prog.replaceChildren(); N.dom.orgB.lastChild.textContent = ""; N.dom.orgB.disabled = !canWrite; }
  }
}
async function syncActions(m, list) {
  for (const a of S.actions.filter(a => a.meetingId === m.id && !a.done && a.auto)) { try { await db.doc("actions/" + a.id).delete(); } catch {} }
  let n = 0;
  for (const a of list) { try { await db.collection("actions").add({ task: strip(a.task), owner: a.owner, due: a.due, decider: a.decider, quad: a.quad, why: a.why, done: false, auto: true, meetingId: m.id, meetingTitle: strip(m.title), date: m.date, createdAt: Date.now(), by: uid || null }); n++; } catch {} }
  return n;
}
async function syncIdeas(m, list) {
  for (const i of S.ideas.filter(i => i.meetingId === m.id && i.auto && i.x == null)) { try { await db.doc("ideas/" + i.id).delete(); } catch {} }
  const placed = new Set(S.ideas.filter(i => i.meetingId === m.id && i.x != null).map(i => i.title));
  let n = 0;
  for (const i of list) { if (placed.has(strip(i.title))) continue; try { await db.collection("ideas").add({ title: strip(i.title), detail: strip(i.detail), source: "note", auto: true, meetingId: m.id, meetingTitle: strip(m.title), x: null, y: null, c: 1, quadrant: null, createdAt: Date.now(), by: uid || null }); n++; } catch {} }
  return n;
}

/* ---------- 정리본 ---------- */
function rich(text) {
  const f = document.createDocumentFragment(), re = /==(.+?)==|!!(.+?)!!|\^\^(.+?)\^\^/g, s = String(text || "");
  let last = 0, mm;
  while ((mm = re.exec(s))) { if (mm.index > last) f.append(s.slice(last, mm.index)); f.append(h("span", { class: mm[1] != null ? "hl" : mm[2] != null ? "neg" : "pos" }, mm[1] ?? mm[2] ?? mm[3])); last = re.lastIndex; }
  if (last < s.length) f.append(s.slice(last));
  return f;
}
const td = (v, cls) => { const und = !v || v === UNDEF; return h("td", { class: [cls, und ? "undef" : ""].filter(Boolean).join(" ") }, und ? UNDEF : rich(v)); };
function interviewView(v, table) {
  const chip = (t, k) => h("span", { class: "ivc " + k }, t);
  const fitK = { "충족": "ok", "부분": "mid", "미흡": "bad", "미확인": "unk" }, mK = { "일치": "ok", "불일치": "bad", "확인 필요": "unk" };
  const met = v.jd.filter(x => x.fit === "충족").length, part = v.jd.filter(x => x.fit === "부분").length;
  const sc = v.values.filter(x => x.score > 0), avg = sc.length ? (sc.reduce((a, x) => a + x.score, 0) / sc.length) : 0;
  const box = h("div", { class: "iv" });
  box.append(h("div", { class: "iv-head" },
    h("div", {}, h("b", {}, strip(v.candidate)), h("span", { class: "iv-role" }, strip(v.role))),
    h("div", { class: "iv-kpis" },
      h("div", { class: "iv-kpi" }, h("i", {}, "JD 요건 충족"), h("b", {}, v.jd.length ? `${met}/${v.jd.length}` : "-"), part ? h("small", {}, `부분 ${part}`) : null),
      h("div", { class: "iv-kpi" }, h("i", {}, "회사 핏 평균"), h("b", {}, sc.length ? avg.toFixed(1) : "-"), h("small", {}, `/5 · 근거 ${sc.length}/8`)),
      h("div", { class: "iv-kpi" }, h("i", {}, "이력서 불일치"), h("b", {}, String(v.consistency.filter(x => x.match === "불일치").length)), h("small", {}, `확인 필요 ${v.consistency.filter(x => x.match === "확인 필요").length}`)))));
  if (v.calib && v.calib.some(x => x.score)) {
    const cs = calibScore(v.calib), vk = { "합격 의견": "ok", "조건부": "mid", "불합격 의견": "bad", "판단 불가": "unk" };
    box.append(h("h4", {}, "HR 캘리브레이션 6항목 (가중 총점)"), h("div", { class: "iv-cal-sum" },
      h("b", {}, cs.total.toFixed(2)), h("span", {}, " / 5.0"), chip("판정 참고: " + cs.verdict, vk[cs.verdict]),
      cs.low ? chip(`3점 미만 ${cs.low}개 — 가이드 기준 n 미정, 디브리핑 논의`, "bad") : null,
      h("small", {}, cs.n < 6 ? ` N/A ${6 - cs.n}개 제외, 가중치 ${Math.round(cs.w * 100)}%로 다시 나눔` : "")),
      h("div", { class: "iv-bars" }, ...v.calib.map(x => h("div", { class: "iv-bar" + (x.score ? "" : " none") },
        h("span", { class: "iv-n" }, `${"①②③④⑤⑥"[x.no - 1]} ${x.name} ${Math.round(x.w * 100)}%`),
        h("span", { class: "iv-track", title: x.score ? `${x.score}/5` : "N/A" }, h("span", { class: "iv-fill s" + x.score, style: `width:${x.score * 20}%` })),
        h("span", { class: "iv-s" }, x.score ? String(x.score) : "N/A"),
        h("span", { class: "iv-e" }, x.evidence ? rich(x.evidence) : "관찰 기회 없음")))),
      h("p", { class: "note" }, "참고 · 채용 판단은 면접관이 합니다. 판정 규칙: 4.0 이상·미달 없음 → 합격 의견 / 3.2~4.0 → 조건부 / 3.2 미만 → 불합격 의견"));
  }
  if (v.star && v.star.length) { const sk = { "검증됨": "ok", "부분": "mid", "미검증": "bad" };
    box.append(h("h4", {}, "STAR 검증 (핵심 경험)"), table(["경험", "상황·과제", "본인 행동", "결과", "판정"], v.star.map(x => h("tr", {}, h("td", {}, rich(x.claim)), h("td", {}, rich([x.s, x.t].filter(Boolean).join(" / ") || "-")), h("td", {}, rich(x.a || "-")), h("td", {}, rich(x.r || "-")), h("td", { class: "nw" }, chip(x.verdict, sk[x.verdict]), h("br"), h("small", { class: "iv-e" }, x.own)))))); }
  if (v.signals && v.signals.length) box.append(h("h4", {}, "BEI 신호 (Red Flag · Light Signal)"), h("ul", { class: "iv-sig" }, ...v.signals.map(x => h("li", { class: x.kind }, chip(x.kind === "red" ? "Red" : "Light", x.kind === "red" ? "bad" : "ok"), " ", rich(x.quote), x.meaning ? h("span", { class: "iv-e" }, " · " + strip(x.meaning)) : null))));
  if (v.asked && v.asked.length) { const ak = { "답변함": "ok", "일부": "mid", "미질문": "unk" }, done = v.asked.filter(x => x.status !== "미질문").length;
    box.append(h("h4", {}, `준비 질문 체크 (${done}/${v.asked.length} 다룸)`), h("ul", { class: "iv-rf" }, ...v.asked.map(x => h("li", {}, chip(x.status, ak[x.status]), " ", rich(x.q))))); }
  if (v.jd.length) { const cnt = k => v.jd.filter(x => x.fit === k).length, ks = ["충족", "부분", "미흡", "미확인"];
    box.append(h("h4", {}, `JD 요건별 적합도 (${ks.filter(k => cnt(k)).map(k => `${k} ${cnt(k)}`).join(" · ")} / ${v.jd.length})`),
      table(["JD 요건", "이력서 근거", "면접 근거", "판정"], v.jd.map(x => h("tr", {}, h("td", {}, rich(x.req)),
        h("td", {}, x.resume ? rich(x.resume) : h("span", { class: "iv-e" }, "근거 없음")),
        h("td", {}, x.answer ? rich(x.answer) : h("span", { class: "iv-e" }, "근거 없음")),
        h("td", { class: "nw fit-t " + (fitK[x.fit] || "unk") }, x.fit))))); }
  box.append(h("h4", {}, "회사 핏: 콘스탄트 일하는 방식 8원칙"), h("div", { class: "iv-bars" }, ...v.values.map(x => h("div", { class: "iv-bar" + (x.score ? "" : " none") },
    h("span", { class: "iv-n" }, `${x.no}. ${x.name}`),
    h("span", { class: "iv-track", title: x.score ? `${x.score}/5` : "근거 없음" }, h("span", { class: "iv-fill s" + x.score, style: `width:${x.score * 20}%` })),
    h("span", { class: "iv-s" }, x.score ? String(x.score) : "?"),
    h("span", { class: "iv-e" }, x.evidence ? rich(x.evidence) : "근거 없음 · 다음 전형에서 확인")))));
  if (v.consistency.length) box.append(h("h4", {}, "이력서 ↔ 면접 답변 대조"), table(["항목", "이력서", "면접 답변", "대조"], v.consistency.map(x => h("tr", {}, h("td", { class: "nw" }, rich(x.topic)), h("td", {}, rich(x.resume || "-")), h("td", {}, rich(x.answer || "-")), h("td", { class: "nw" }, chip(x.match, mK[x.match]))))));
  if (v.strengths.length || v.concerns.length) box.append(h("div", { class: "iv-two" },
    h("div", { class: "iv-col ok" }, h("h4", {}, "강점"), h("ul", {}, ...v.strengths.map(x => h("li", {}, rich(x))))),
    h("div", { class: "iv-col bad" }, h("h4", {}, "우려 · 리스크"), h("ul", {}, ...v.concerns.map(x => h("li", {}, rich(x)))))));
  if (v.followups.length) box.append(h("h4", {}, "다음 전형에서 확인할 질문"), h("ol", { class: "iv-q" }, ...v.followups.map(x => h("li", {}, rich(x)))));
  if (v.overall) box.append(h("div", { class: "iv-overall" }, h("b", {}, "판단 근거 종합 "), rich(v.overall)));
  const f = v.form;
  if (f) {
    const vK = { YES: "ok", PARTIAL: "mid", NO: "bad", "미확인": "unk" }, lK = { "상": "ok", "중": "mid", "하": "bad", "미확인": "unk" };
    const rfHit = f.redFlags.filter(x => x.hit);
    const fb = h("details", { class: "iv-form" }, h("summary", {}, h("b", {}, "회사 면접 평가표 초안"), h("span", { class: "iv-role" }, ` ${f.stage} · 전사 기준 YES ${f.criteria.filter(x => x.verdict === "YES").length}/6 · Red Flag ${rfHit.length}건 · ${f.recommend}`)));
    if (f.change6m.result || f.change6m.way || f.change6m.team) fb.append(h("h4", {}, "6개월 변화 예측"), table(["구분", "예측"], [["결과", f.change6m.result], ["일하는 방식·판단 기준", f.change6m.way], ["팀·조직 영향", f.change6m.team]].map(([a, b]) => h("tr", {}, h("td", { class: "nw" }, a), h("td", {}, rich(b || "-"))))));
    fb.append(h("h4", {}, "전사 채용 기준"), table(["기준", "판정", "근거 사례"], f.criteria.map(x => h("tr", {}, h("td", {}, `${x.no}. ${x.name}`), h("td", { class: "nw" }, chip(x.verdict, vK[x.verdict])), h("td", {}, rich(x.evidence || "-"))))));
    if (f.skills.length) fb.append(h("h4", {}, "직무 역량"), table(["역량", "수준", "근거"], f.skills.map(x => h("tr", {}, h("td", { class: "nw" }, rich(x.name)), h("td", { class: "nw" }, chip(x.level, lK[x.level])), h("td", {}, rich(x.evidence || "-"))))));
    if (f.readyNow || f.develop) fb.append(table(["즉시 투입 가능", "보완 필요 · 육성 방안"], [h("tr", {}, h("td", {}, rich(f.readyNow || "-")), h("td", {}, rich(f.develop || "-")))]));
    fb.append(h("h4", {}, "위험 신호 (Red Flag)"), h("ul", { class: "iv-rf" }, ...f.redFlags.map(x => h("li", { class: x.hit ? "hit" : "" }, (x.hit ? "☑ " : "☐ ") + x.name, x.hit && x.evidence ? h("span", { class: "iv-e" }, " · " + strip(x.evidence)) : null))));
    fb.append(h("h4", {}, "종합 판단"), table(["잘 클 가능성", "유형", "최종 추천 (초안)"], [h("tr", {}, h("td", {}, chip(f.growth, lK[f.growth])), h("td", {}, f.fitType), h("td", {}, h("b", {}, f.recommend)))]),
      f.watch ? h("p", {}, h("b", {}, "주의 · 관리 포인트 "), rich(f.watch)) : null, f.reason ? h("p", {}, h("b", {}, "사유 "), rich(f.reason)) : null);
    box.append(fb);
  }
  box.append(h("p", { class: "note" }, "AI가 대본·이력서에서 근거를 모은 것입니다. 점수는 참고용이고, 채용 판단은 면접관이 합니다."));
  return box;
}
function reportView(r, m) {
  const out = h("div", { class: "rep" });
  out.append(h("h2", { class: "rep-title" }, strip(r.title || m.title)));
  const s = r.summary, ul = (xs) => h("ul", {}, ...xs.map(x => h("li", {}, rich(x))));
  const o = (label, content) => h("div", { class: "o" }, h("div", {}, h("b", {}, label), content));
  out.append(h("div", { class: "rep-sum" }, s.task ? o("검토 과제", rich(s.task)) : null, s.conclusion ? o("결론", rich(s.conclusion)) : null,
    s.findings.length ? o("검토 결과", ul(s.findings)) : null, s.next.length ? o("향후 과제", ul(s.next)) : null));
  let no = 0;
  const sec = (title, ...kids) => h("section", {}, h("h3", {}, h("span", { class: "no" }, ++no + "."), title), ...kids);
  const table = (heads, rows) => h("table", {}, h("thead", {}, h("tr", {}, ...heads.map(x => h("th", {}, x)))), h("tbody", {}, ...rows));
  if (r.interview) out.append(interviewView(r.interview, table));
  for (const x of r.sections) out.append(sec(x.head && x.message ? `${strip(x.head)}: ${strip(x.message)}` : strip(x.head || x.message), x.points.length ? ul(x.points) : null));
  if (r.decisions.length) out.append(sec("결정 사항", table(["결정", "이유"], r.decisions.map(d => h("tr", {}, h("td", {}, rich(d.what)), h("td", {}, rich(d.why)))))));
  if (r.actions.length) {
    const ord = { q1: 0, q2: 1, q3: 2, q4: 3 }, acts = [...r.actions].sort((a, b) => ord[a.quad] - ord[b.quad]), und = acts.filter(a => a.decider);
    out.append(sec("다음 할 일", table(["할 일", "담당", "기한", "우선순위"], acts.map(a => h("tr", {}, h("td", {}, rich(a.task)), td(a.owner, "nw"), td(a.due, "nw"),
      h("td", { class: "nw", title: a.why || "" }, h("span", { class: "qtag", style: `color:var(--${a.quad})` }, QUADS[a.quad].name))))),
      und.length ? h("p", { class: "note", style: "margin:6px 0 0" }, "미정 항목 결정 필요: " + und.map(a => `${strip(a.task).slice(0, 18)} → ${a.decider}`).join(", ")) : null));
  }
  if (r.risks.length) out.append(sec("리스크와 판단 변경 조건", table(["리스크 · 쟁점", "판단이 바뀌는 조건"], r.risks.map(x => h("tr", {}, h("td", {}, rich(x.issue)), h("td", {}, rich(x.watch)))))));
  if (r.checks.length) out.append(sec("확인 필요 사항", table(["확인할 것", "구분", "확인자"], r.checks.map(c => h("tr", {}, h("td", {}, rich(c.item)), h("td", { class: "nw" }, c.type || "-"), td(c.who, "nw"))))));
  if (r.ideas.length) out.append(sec("아이디어", ul(r.ideas.map(i => i.detail ? `${i.title}: ${i.detail}` : i.title))));
  if (r.share) out.append(sec("공유용 요약", h("div", { class: "share" }, strip(r.share))));
  out.append(h("p", { class: "note" }, `AI 정리 · ${(STYLES.find(x => x.k === m.reportStyle) || STYLES[0]).label}${m.reportAt ? " · " + fmtFull(m.reportAt) : ""} · 원문에 없는 내용이 있는지 확인 후 사용하세요`));
  return out;
}
function reportText(r, m) {
  const L = [strip(r.title || m.title), ""], s = r.summary;
  if (s.task) L.push("○ 검토 과제: " + strip(s.task));
  if (s.conclusion) L.push("○ 결론: " + strip(s.conclusion));
  if (s.findings.length) { L.push("○ 검토 결과"); s.findings.forEach(x => L.push("  - " + strip(x))); }
  if (s.next.length) { L.push("○ 향후 과제"); s.next.forEach(x => L.push("  - " + strip(x))); }
  let no = 0;
  for (const x of r.sections) { L.push("", `${++no}. ${strip(x.head)}${x.message ? ": " + strip(x.message) : ""}`); x.points.forEach(p => L.push("  - " + strip(p))); }
  if (r.decisions.length) { L.push("", `${++no}. 결정 사항`); r.decisions.forEach(d => L.push(`  - ${strip(d.what)}${d.why ? " (" + strip(d.why) + ")" : ""}`)); }
  if (r.actions.length) { L.push("", `${++no}. 다음 할 일`); r.actions.forEach(a => L.push(`  - [${QUADS[a.quad].name}] ${strip(a.task)} · ${a.owner} · ${a.due}`)); }
  if (r.risks.length) { L.push("", `${++no}. 리스크와 판단 변경 조건`); r.risks.forEach(x => L.push(`  - ${strip(x.issue)}${x.watch ? " → " + strip(x.watch) : ""}`)); }
  if (r.checks.length) { L.push("", `${++no}. 확인 필요 사항`); r.checks.forEach(c => L.push(`  - ${strip(c.item)} (${c.type || "-"}, ${c.who})`)); }
  if (r.interview) { const v = r.interview; L.push("", `${++no}. 면접 평가 근거 (${strip(v.candidate)} · ${strip(v.role)})`);
    v.jd.forEach(x => L.push(`  - [JD ${x.fit}] ${strip(x.req)}`)); v.values.forEach(x => L.push(`  - [핏 ${x.score || "?"}/5] ${x.name}${x.evidence ? ": " + strip(x.evidence) : ""}`));
    if (v.calib && v.calib.some(x => x.score)) { const cs = calibScore(v.calib); L.push(`  - [캘리브레이션] 가중 총점 ${cs.total.toFixed(2)}/5 · 판정 참고 ${cs.verdict}${cs.low ? ` · 3점 미만 ${cs.low}개` : ""}`); v.calib.forEach(x => L.push(`  - [${x.name} ${Math.round(x.w * 100)}%] ${x.score || "N/A"}${x.evidence ? ": " + strip(x.evidence) : ""}`)); }
    (v.star || []).forEach(x => L.push(`  - [STAR ${x.verdict}] ${strip(x.claim)}${x.a ? " / 행동: " + strip(x.a) : ""}${x.r ? " / 결과: " + strip(x.r) : ""}`));
    (v.signals || []).forEach(x => L.push(`  - [${x.kind === "red" ? "Red Flag" : "Light Signal"}] ${strip(x.quote)}`));
    v.followups.forEach(x => L.push("  - [확인 질문] " + strip(x))); }
  return L.join("\n");
}
const EXPORT_CSS = `@font-face{font-family:"KoPub";src:local("KoPubWorldDotum Medium"),url("https://cdn.jsdelivr.net/gh/projectnoonnu/noonfonts_two@1.0/KoPubDotumMedium.woff") format("woff")}body{font-family:"KoPub","KoPubWorld Dotum",-apple-system,"Apple SD Gothic Neo","Malgun Gothic",sans-serif;max-width:760px;margin:40px auto;padding:0 20px;color:#1c1c1e;line-height:1.7;font-size:14.5px}
.rep{display:grid;gap:24px}.rep-title{font-size:24px;margin:0}.rep-sum{border:1px solid #1c1c1e;border-radius:6px;padding:14px 18px;display:grid;gap:8px}.o{display:grid;grid-template-columns:18px 1fr}.o::before{content:"○"}.o b{margin-right:6px}
h3{font-size:16px;margin:0 0 8px}h3 .no{color:#1f3f8f;margin-right:6px}ul{list-style:none;padding:0;margin:2px 0 0}li{padding-left:14px;position:relative}li::before{content:"-";position:absolute;left:2px;color:#6e6e73}
table{width:100%;border-collapse:collapse;font-size:13.5px}th{text-align:left;color:#6e6e73;font-size:12.5px;border-bottom:1px solid #1c1c1e}th,td{padding:7px 10px 7px 0;vertical-align:top}td{border-bottom:1px solid #e6e6e3}
.nw{white-space:nowrap}.undef{color:#c98a00}.note{font-size:12.5px;color:#a1a1a6}.share{white-space:pre-wrap;background:#f7f7f5;border-radius:8px;padding:12px 14px}.qtag{font-weight:600}
.hl{color:#1f3f8f;font-weight:700;text-decoration:underline}.neg{color:#b3261e;background:#fbe4e1;font-weight:700}.pos{color:#1d4fb8;background:#e1eafb;font-weight:700}`;
async function copyReport(m) {
  const html = `<style>${EXPORT_CSS}</style>` + reportView(m.report, m).outerHTML, text = reportText(m.report, m);
  try {
    if (window.ClipboardItem && navigator.clipboard.write) await navigator.clipboard.write([new ClipboardItem({ "text/html": new Blob([html], { type: "text/html" }), "text/plain": new Blob([text], { type: "text/plain" }) })]);
    else await navigator.clipboard.writeText(text);
    toast("정리본을 복사했습니다. 노션 · 메일에 붙여 넣으세요");
  } catch { copyText(text); }
}
/* 면접 결과(제목~판단 근거 종합)만 떼어 이미지·HTML로 (2026-12-11) */
function ivSnap(m) {
  const full = reportView(m.report, m), out = h("div", { class: "rep ivsnap" });
  for (const c of [...full.children]) { out.append(c); if (c.classList.contains("iv")) break; }
  const iv = out.querySelector(".iv"); if (iv) iv.querySelectorAll("details.iv-form, p.note").forEach(x => x.remove());
  return out;
}
let H2C = null;
const loadH2C = () => H2C || (H2C = new Promise((ok, no) => { const sc = document.createElement("script"); sc.src = "https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js"; sc.onload = () => ok(window.html2canvas); sc.onerror = () => { H2C = null; no(new Error("이미지 도구를 불러오지 못했습니다")); }; document.head.append(sc); }));
async function ivPng(m) {
  const [h2c] = await Promise.all([loadH2C(), document.fonts ? document.fonts.ready : null]);
  const host = h("div", { style: "position:fixed;left:-12000px;top:0;width:880px;padding:28px 32px;background:#fff;color:#1c1c1e" }, ivSnap(m));
  document.body.append(host);
  try { const cv = await h2c(host, { scale: 2, backgroundColor: "#ffffff", useCORS: true, logging: false }); return await new Promise(r => cv.toBlob(r, "image/png")); }
  finally { host.remove(); }
}
function ivCopyImage(m) {
  const p = ivPng(m);
  if (window.ClipboardItem && navigator.clipboard && navigator.clipboard.write) {
    toast("이미지를 만드는 중…", 3000);
    navigator.clipboard.write([new ClipboardItem({ "image/png": p })]).then(() => toast("면접 결과를 이미지로 복사했습니다. 노션에 붙여 넣으세요 (Ctrl+V)", 5000))
      .catch(async () => { try { const b = await p; if (dl) { await dl.save({ filename: ivName(m) + ".png", data: b }); toast("복사가 막혀 PNG 파일로 내려받았습니다. 노션에 끌어다 넣으세요", 6000); } else toast("이미지 복사가 막혔습니다", 5000); } catch (e) { toast((e && e.message) || "이미지를 만들지 못했습니다", 6000); } });
  } else p.then(b => dl && dl.save({ filename: ivName(m) + ".png", data: b })).catch(e => toast((e && e.message) || "이미지를 만들지 못했습니다", 6000));
}
const ivName = (m) => (strip(m.report.title || m.title) || "면접 결과").replace(/[\\/:*?"<>|]/g, " ").slice(0, 60).trim();
async function ivSaveHtml(m) {
  const css = [...document.querySelectorAll("style")].map(x => x.textContent).join("\n");
  const doc = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escHtml(ivName(m))}</title><style>${css}\nbody{background:#fff;overflow:auto;height:auto}.ivsnap{max-width:880px;margin:32px auto;padding:0 24px}</style></head><body>${ivSnap(m).outerHTML}</body></html>`;
  try { await dl.save({ filename: ivName(m) + ".html", data: new Blob([doc], { type: "text/html" }) }); toast("면접 결과를 HTML로 내려받았습니다. 브라우저로 열면 한 화면에 보입니다", 5000); } catch (e) { if (!(e && (e.code === "dismissed" || e.code === "declined"))) toast("내려받지 못했습니다"); }
}
function reportTools(m) {
  const save = async () => {
    const doc = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escHtml(strip(m.report.title || m.title))}</title><style>${EXPORT_CSS}</style></head><body>${reportView(m.report, m).outerHTML}</body></html>`;
    const name = (strip(m.report.title || m.title) || "정리본").replace(/[\\/:*?"<>|]/g, " ").slice(0, 60).trim() + ".html";
    try { await dl.save({ filename: name, data: new Blob([doc], { type: "text/html" }) }); toast("내려받았습니다. 열어서 PDF로 인쇄할 수 있습니다"); } catch (e) { if (!(e && (e.code === "dismissed" || e.code === "declined"))) toast("내려받지 못했습니다"); }
  };
  return h("div", { class: "rtools", style: "margin-top:24px" },
    h("button", { class: "btn", type: "button", onclick: () => copyReport(m) }, "정리본 복사"),
    m.report.share ? h("button", { class: "btn", type: "button", onclick: () => copyText(strip(m.report.share)) }, "공유용 요약 복사") : null,
    dl ? h("button", { class: "btn", type: "button", onclick: save }, "파일로 내려받기") : null,
    m.report.interview ? h("button", { class: "btn", type: "button", title: "제목부터 판단 근거 종합까지를 이미지로 복사합니다. 노션에 그대로 붙습니다", onclick: () => ivCopyImage(m) }, "면접 결과 이미지 복사") : null,
    m.report.interview && dl ? h("button", { class: "btn", type: "button", title: "제목부터 판단 근거 종합까지를 한 장짜리 HTML로 내려받습니다", onclick: () => ivSaveHtml(m) }, "면접 결과 HTML") : null);
}

/* ---------- 할 일 ---------- */
const saveAction = (a, patch) => { Object.assign(a, patch); return db && db.doc("actions/" + a.id).update(patch).catch(() => toast("저장하지 못했습니다")); };
let openTodo = null;
/* 12/24: 내 할 일 — 담당이 나인 것만 기한순으로. 회의에서 새로 나온 내 일·담당 미정 일은 홈에서 '내 일/남의 일/버리기'로 한 번 고른다 */
const ME_RE = /^(남정수|정수|나|본인)(\s*님)?$/;
const isMine = a => ME_RE.test(String(a.owner || "").trim());
const ownerUnclear = a => !a.owner || a.owner === UNDEF || /^(미정|담당 미정|화자\s*\d+|발화자|발언|각 팀장)$/.test(String(a.owner).trim());
const needsTriage = a => !a.done && !a.triaged && a.auto !== false && (a.createdAt || 0) > Date.now() - 7 * 864e5 && (isMine(a) || ownerUnclear(a));
function dueRank(a) {
  const d = String(a.due || "").trim(), t = todayStr();
  if (/^\d{4}-\d{2}-\d{2}$/.test(d)) return d < t ? 0 : d === t ? 1 : 2 + Math.round((new Date(d) - new Date(t)) / 864e5);
  if (/오늘/.test(d)) return 1; if (/내일/.test(d)) return 3; if (/이번\s*주/.test(d)) return 5; if (/차주|다음\s*주/.test(d)) return 9;
  return 40;
}
const myTodos = () => S.actions.filter(a => !a.done && isMine(a) && !needsTriage(a)).sort((a, b) => dueRank(a) - dueRank(b) || ({ q1: 0, q2: 1, q3: 2, q4: 3 }[a.quad] ?? 1) - ({ q1: 0, q2: 1, q3: 2, q4: 3 }[b.quad] ?? 1));
function renderTodo() {
  const seg = h("div", { class: "seg" }, ...[["mine", "내 일"], ["open", "남은 일"], ["done", "완료"]].map(([k, l]) => h("button", { type: "button", "aria-pressed": String(S.af === k), onclick: () => { S.af = k; renderTodo(); } }, l)));
  const paper = h("div", { class: "paper" });
  const rows = S.af === "mine" ? S.actions.filter(a => !a.done && isMine(a)) : S.actions.filter(a => (S.af === "done") === !!a.done);
  if (!rows.length) paper.append(h("div", { class: "blank", style: "min-height:50vh" }, h("div", {}, h("b", {}, S.af === "done" ? "완료한 일이 없습니다" : "남은 할 일이 없습니다"), "노트를 ✦ 정리하면 할 일이 여기에 모입니다")));
  for (const k of Object.keys(QUADS)) {
    const xs = rows.filter(a => (a.quad || "q2") === k); if (!xs.length) continue;
    paper.append(h("div", { class: "todo-sec" }, h("h2", { style: `color:var(--${k})` }, QUADS[k].name, h("small", {}, QUADS[k].sub + " · " + xs.length)), ...xs.map(todoRow)));
  }
  pane.replaceChildren(h("div", { class: "tb lined" }, backBtn(), h("span", { class: "ttl" }, "할 일"), h("span", { class: "grow" }), seg), h("div", { class: "scroll" }, paper));
}
function todoRow(a) {
  const meta = [a.owner && a.owner !== UNDEF ? a.owner : "담당 미정", a.due && a.due !== UNDEF ? a.due : "기한 미정", a.meetingTitle].filter(Boolean).join(" · ");
  const row = h("div", { class: "trow" + (a.done ? " done" : "") },
    h("button", { class: "chk" + (a.done ? " on" : ""), type: "button", "aria-label": a.done ? "완료 취소" : "완료", disabled: !canWrite, onclick: () => { saveAction(a, { done: !a.done }); renderTodo(); renderList(); } }),
    h("div", {}, h("button", { class: "tt", type: "button", onclick: () => { openTodo = openTodo === a.id ? null : a.id; renderTodo(); } }, h("b", {}, a.task), h("span", {}, meta)),
      openTodo === a.id ? todoEdit(a) : null));
  return row;
}
function todoEdit(a) {
  const f = (k, label) => h("input", { type: "text", value: a[k] && a[k] !== UNDEF ? a[k] : "", placeholder: label + " (미정)", "aria-label": label, disabled: !canWrite, onchange: (e) => saveAction(a, { [k]: e.target.value.trim() || UNDEF, auto: false }) });
  return h("div", { class: "tedit" }, f("owner", "담당"), f("due", "기한"),
    h("div", { class: "full" }, h("select", { "aria-label": "우선순위", disabled: !canWrite, style: "width:auto", onchange: (e) => { saveAction(a, { quad: e.target.value, auto: false }); renderTodo(); } }, ...Object.entries(QUADS).map(([k, q]) => h("option", { value: k, selected: (a.quad || "q2") === k }, q.name))),
      a.decider && (a.owner === UNDEF || a.due === UNDEF) ? h("span", { style: "font-size:13px;color:var(--muted)" }, "정할 사람: " + a.decider) : null,
      h("span", { style: "flex:1" }), a.meetingId ? h("button", { class: "lnk", type: "button", onclick: () => go("note", a.meetingId) }, "노트 열기") : null));
}

/* ---------- 정리 기준 ---------- */
const prefsPath = () => uid ? `data/users/${uid}/prefs/main` : null;
async function loadPrefs() {
  if (!db || !prefsPath()) return;
  try { const snap = await db.doc(prefsPath()).get(); if (snap.exists) { S.prefs = snap.data(); store.set("mn10.prefs", S.prefs); } } catch {}
}
async function savePrefs(p) { S.prefs = { ...(S.prefs || {}), ...p, updatedAt: Date.now() }; store.set("mn10.prefs", S.prefs); if (db && prefsPath()) await db.doc(prefsPath()).set(S.prefs); }
/* 음성 인식 용어집 (12/20): settings/glossary = { text } · 대본 만들 때 Gemini에 같이 보냄 */
const DEFAULT_TERMS = `# 회사 용어집 — 한 줄에 하나. 대본 만들 때 AI가 이 표기대로 받아 적습니다. (# 줄은 무시)
콘스탄트
리필드
리브온
정근식
근식님
남정수
정수님
상현님
빗 형태
부스터
부스터 토닉
이펙터
스팟 앰플
엑소좀 77
CADPR
PDRN
로즈마리
세라마이드
헤어 미스트
헤어 팩
클렌저
드리미
올리브영
무신사
틱톡샵
4050
2030
B&A
USP
SKU
ROAS
CRM
DA
NPD
B2B
D2C
MCN
RS
공구`;
async function loadTerms() { try { const d = await db.doc("settings/glossary").get(); const v = d && d.data ? d.data() : null; return (v && v.text) || DEFAULT_TERMS; } catch { return DEFAULT_TERMS; } }
const meetingCtx = (d) => { if (!d) return ""; const ag = (d.agenda || []).map(a => a && a.title).filter(Boolean).join(" / "); return [d.title && "제목 " + d.title, d.mtype && "유형 " + d.mtype, ag && "안건 " + ag, d.memo && "메모 " + plainMd(d.memo).slice(0, 400)].filter(Boolean).join(" · "); };
const txGaps = (t) => { const xs = []; let prev = null; for (const m of String(t || "").matchAll(/^\[((?:\d+:)?\d{1,2}:\d{2})\]/gm)) { const s = tsSec(m[1]); if (prev != null && s - prev[1] >= 150) xs.push(prev[0] + "~" + m[1]); prev = [m[1], s]; } return xs; };
function renderRules() {
  const seg = h("div", { class: "seg" });
  const paint = () => seg.replaceChildren(...STYLES.map(s => h("button", { type: "button", "aria-pressed": String(defStyle() === s.k), onclick: async () => { try { await savePrefs({ style: s.k }); toast(`처음 선택될 방향: ${s.label}`); } catch { toast("저장하지 못했습니다"); } paint(); } }, s.label)));
  paint();
  const ta = h("textarea", { class: "rules", "aria-label": "내 정리 기준", spellcheck: "false" }); ta.value = rulesText();
  const auto = () => { ta.style.height = "auto"; ta.style.height = ta.scrollHeight + "px"; };
  ta.addEventListener("input", auto);
  const gt = h("textarea", { class: "rules", "aria-label": "음성 인식 용어집", spellcheck: "false" }); gt.value = DEFAULT_TERMS;
  const gauto = () => { gt.style.height = "auto"; gt.style.height = gt.scrollHeight + "px"; };
  gt.addEventListener("input", gauto); loadTerms().then(t => { gt.value = t; gauto(); });
  const saveTerms = async () => { try { await db.doc("settings/glossary").set({ text: gt.value.trim() || DEFAULT_TERMS, updatedAt: Date.now() }); toast("용어집을 저장했습니다. 다음 대본부터 적용됩니다"); } catch { toast("용어집을 저장하지 못했습니다"); } };
  const save = async () => { try { await savePrefs({ rules: ta.value.trim() || DEFAULT_RULES }); toast("저장했습니다. 다음 정리부터 적용됩니다"); } catch { toast("저장하지 못했습니다"); } };
  pane.replaceChildren(h("div", { class: "tb lined" }, backBtn(), h("span", { class: "ttl" }, "정리 기준"), h("span", { class: "grow" }),
    h("button", { class: "tbtn", type: "button", style: "font-weight:500", onclick: () => { ta.value = DEFAULT_RULES; auto(); toast("기본값을 불러왔습니다. 저장을 눌러야 적용됩니다"); } }, "기본값"),
    h("button", { class: "tbtn", type: "button", onclick: save }, "저장")),
    h("div", { class: "scroll" }, h("div", { class: "paper" },
      h("p", { style: "color:var(--muted);font-size:14px;margin:16px 0 0" }, "✦ 정리할 때 AI가 가장 먼저 따르는 기준입니다. 원하는 방향대로 고치세요. 나에게만 적용됩니다."),
      h("div", { class: "sect-t" }, "처음 선택될 정리 방향"), seg,
      h("div", { class: "sect-t" }, "내 정리 기준 · 회사 보고서 작성 지침(07)을 바탕으로 넣어 두었습니다"), ta,
      h("div", { class: "sect-t" }, "음성 인식 용어집 · 사람 이름·제품·성분처럼 자주 틀리는 말을 한 줄에 하나씩 (모두 같이 씀)"), gt,
      h("div", { style: "display:flex;justify-content:flex-end;margin:8px 0 24px" }, h("button", { class: "btn primary", type: "button", disabled: !canWrite, onclick: saveTerms }, "용어집 저장")))));
  setTimeout(auto, 0); setTimeout(gauto, 0);
}

/* ---------- 아이디어 판 ---------- */
const NC = 5;
const B = { x: 60, y: 60, z: 1, sel: null, drag: null, ptrs: new Map(), pinch: null, edit: null, tray: false, lastTap: { id: null, t: 0 }, undo: null, dom: null, fitted: false };
const ideaText = (i) => i.detail ? `${i.title}\n${i.detail}` : (i.title || "");
const placed = () => S.ideas.filter(i => i.x != null && i.y != null);
const unplaced = () => S.ideas.filter(i => (i.x == null || i.y == null) && i.kind !== "group");
function renderBoard(full) {
  if (!full && B.dom && B.dom.root.isConnected) { drawBoard(); return; }
  const vp = h("div", { class: "bvp" }), world = h("div", { class: "bworld" });
  vp.append(world);
  const trayB = h("button", { class: "tbtn", type: "button", onclick: () => { B.tray = !B.tray; drawTray(); } }, icon("i-tray", 20), h("span", {}));
  const addB = h("button", { class: "ib", type: "button", "aria-label": "메모지 추가", title: "메모지 추가", disabled: !canWrite, onclick: () => { const c = viewCenter(); addSticky(c[0] - 90, c[1] - 60, true); } }, icon("i-plus"));
  const aiB = h("button", { class: "tbtn", type: "button", disabled: !canWrite || !sample, onclick: aiGroup }, icon("i-spark", 18), "비슷한 것끼리 묶기");
  const zoom = h("div", { class: "zoom" }, h("button", { type: "button", "aria-label": "축소", onclick: () => zoomBy(1 / 1.25) }, "−"), h("span", {}), h("button", { type: "button", "aria-label": "확대", onclick: () => zoomBy(1.25) }, "+"), h("button", { type: "button", onclick: fitBoard, style: "font-size:13px" }, "전체"));
  const root = h("div", { style: "display:flex;flex-direction:column;flex:1;min-height:0;position:relative" },
    h("div", { class: "tb lined" }, backBtn(), trayB, h("span", { class: "grow" }), h("span", { class: "ttl" }, "아이디어 판"), h("span", { class: "grow" }), addB, aiB), vp, zoom);
  pane.replaceChildren(root);
  B.dom = { root, vp, world, trayB, zoom, items: new Map() };
  vp.addEventListener("pointerdown", bDown); vp.addEventListener("pointermove", bMove); vp.addEventListener("pointerup", bUp); vp.addEventListener("pointercancel", bUp);
  vp.addEventListener("wheel", (e) => { e.preventDefault(); if (e.ctrlKey || e.metaKey) zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY / 300)); else { B.x -= e.deltaX; B.y -= e.deltaY; setView(); } }, { passive: false });
  B.dom.items.clear();
  if (!B.fitted && placed().length) { B.fitted = true; setTimeout(fitBoard, 0); }
  drawBoard(); setView();
}
function toWorld(cx, cy) { const r = B.dom.vp.getBoundingClientRect(); return [(cx - r.left - B.x) / B.z, (cy - r.top - B.y) / B.z]; }
function viewCenter() { const r = B.dom.vp.getBoundingClientRect(); return toWorld(r.left + r.width / 2, r.top + r.height / 2); }
function setView() {
  if (!B.dom) return;
  B.dom.world.style.transform = `translate(${B.x}px,${B.y}px) scale(${B.z})`;
  B.dom.vp.style.backgroundPosition = `${B.x}px ${B.y}px`; B.dom.vp.style.backgroundSize = `${24 * B.z}px ${24 * B.z}px`;
  B.dom.zoom.children[1].textContent = Math.round(B.z * 100) + "%";
  drawSbar();
}
function zoomAt(cx, cy, f) { const r = B.dom.vp.getBoundingClientRect(), z = Math.min(3, Math.max(.25, B.z * f)), px = cx - r.left, py = cy - r.top; B.x = px - (px - B.x) * z / B.z; B.y = py - (py - B.y) * z / B.z; B.z = z; setView(); }
function zoomBy(f) { const r = B.dom.vp.getBoundingClientRect(); zoomAt(r.left + r.width / 2, r.top + r.height / 2, f); }
function fitBoard() {
  const xs = placed(); const r = B.dom.vp.getBoundingClientRect();
  if (!xs.length) { B.x = 60; B.y = 60; B.z = 1; setView(); return; }
  const x0 = Math.min(...xs.map(i => i.x)), y0 = Math.min(...xs.map(i => i.y)), x1 = Math.max(...xs.map(i => i.x + 180)), y1 = Math.max(...xs.map(i => i.y + 130));
  B.z = Math.min(1.2, Math.max(.25, Math.min((r.width - 80) / (x1 - x0), (r.height - 80) / (y1 - y0))));
  B.x = (r.width - (x1 - x0) * B.z) / 2 - x0 * B.z; B.y = (r.height - (y1 - y0) * B.z) / 2 - y0 * B.z; setView();
}
function drawBoard() {
  const d = B.dom; if (!d) return;
  const seen = new Set();
  for (const i of placed()) {
    seen.add(i.id);
    let el = d.items.get(i.id);
    const isG = i.kind === "group";
    if (!el || el.dataset.kind !== (isG ? "g" : "n")) {
      if (el) el.remove();
      el = h("div", { class: isG ? "glabel" : "sticky", "data-id": i.id, "data-kind": isG ? "g" : "n" }, h("div", { class: "stx" }), isG ? null : h("div", { class: "src" }));
      d.world.append(el); d.items.set(i.id, el);
    }
    if (B.drag && B.drag.ids && B.drag.ids.includes(i.id)) continue;
    el.style.left = i.x + "px"; el.style.top = i.y + "px";
    if (!isG) el.style.background = `var(--n${Math.min(NC, Math.max(1, i.c || 1))})`;
    if (B.edit !== i.id) { $(".stx", el).textContent = isG ? (i.title || "") : ideaText(i); }
    if (!isG) $(".src", el).textContent = i.meetingTitle ? "✦ " + i.meetingTitle : "";
    el.classList.toggle("sel", B.sel === i.id);
  }
  for (const [id, el] of d.items) if (!seen.has(id)) { el.remove(); d.items.delete(id); }
  if (B.sel && !seen.has(B.sel)) B.sel = null;
  const n = unplaced().length;
  d.trayB.lastChild.textContent = n ? `새 아이디어 ${n}` : "아이디어 목록";
  drawTray(); drawSbar();
}
function drawTray() {
  const d = B.dom; if (!d) return;
  let t = $(".tray", d.root);
  if (!B.tray) { if (t) t.remove(); return; }
  const xs = unplaced();
  const body = h("div", { class: "tray-b" }, ...(xs.length ? xs.map(i => h("button", { class: "tray-i", type: "button", disabled: !canWrite, style: `background:var(--n${i.c || 1})`, onclick: () => { const c = viewCenter(); placeIdea(i, c[0] - 90 + (Math.random() * 60 - 30), c[1] - 60 + (Math.random() * 60 - 30)); } }, i.title, i.meetingTitle ? h("small", {}, i.meetingTitle) : null))
    : [h("p", { style: "color:var(--faint);font-size:13.5px;padding:8px 4px;margin:0" }, "노트를 ✦ 정리하면 아이디어가 여기에 모입니다. 눌러서 판에 올리세요.")]));
  const nt = h("div", { class: "tray" }, h("div", { class: "tray-h" }, h("span", {}, "판에 올릴 아이디어"), h("div", {},
    xs.length && canWrite ? h("button", { class: "tbtn", type: "button", style: "font-size:14px;padding:4px 8px", onclick: placeAll }, "모두 올리기") : null,
    h("button", { class: "tbtn", type: "button", style: "font-size:14px;padding:4px 8px", onclick: () => { B.tray = false; drawTray(); } }, "닫기"))), body);
  if (t) t.replaceWith(nt); else d.root.append(nt);
}
function upd(i, patch) { Object.assign(i, patch); if (db && canWrite) db.doc("ideas/" + i.id).update(patch).catch(() => toast("저장하지 못했습니다")); }
function placeIdea(i, x, y) { upd(i, { x: Math.round(x), y: Math.round(y), auto: false }); drawBoard(); }
function placeAll() {
  const xs = unplaced(), c = viewCenter(), cols = Math.max(1, Math.ceil(Math.sqrt(xs.length)));
  xs.forEach((i, k) => upd(i, { x: Math.round(c[0] - cols * 100 + (k % cols) * 200), y: Math.round(c[1] - 80 + Math.floor(k / cols) * 150), auto: false }));
  B.tray = false; drawBoard(); setTimeout(fitBoard, 0);
}
async function addSticky(x, y, edit) {
  if (!db || !canWrite) return;
  const d = { title: "", detail: "", source: "board", auto: false, meetingId: null, meetingTitle: "", x: Math.round(x), y: Math.round(y), c: 1, quadrant: null, createdAt: Date.now(), by: uid || null };
  try {
    const ref = await db.collection("ideas").add(d);
    if (!S.ideas.some(i => i.id === ref.id)) S.ideas.unshift({ id: ref.id, ...d });
    B.sel = ref.id; drawBoard();
    if (edit) setTimeout(() => startEditSticky(ref.id), 0);
  } catch { toast("메모지를 만들지 못했습니다"); }
}
function startEditSticky(id) {
  const el = B.dom.items.get(id), i = S.ideas.find(x => x.id === id); if (!el || !i || !canWrite) return;
  B.edit = id; const tx = $(".stx", el);
  tx.contentEditable = "plaintext-only"; if (tx.contentEditable !== "plaintext-only") tx.contentEditable = "true";
  tx.focus();
  const rg = document.createRange(); rg.selectNodeContents(tx); rg.collapse(false); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(rg);
  const done = () => {
    tx.removeEventListener("blur", done); tx.contentEditable = "false"; B.edit = null;
    const t = tx.innerText.replace(/\n+$/, "").trim();
    if (i.kind === "group") upd(i, { title: t || "묶음" });
    else if (!t && !ideaText(i)) { db.doc("ideas/" + id).delete().catch(() => {}); S.ideas = S.ideas.filter(x => x.id !== id); }
    else if (t !== ideaText(i)) { const [a, ...b] = t.split("\n"); upd(i, { title: a.trim(), detail: b.join("\n").trim(), auto: false }); }
    drawBoard();
  };
  tx.addEventListener("blur", done);
  tx.addEventListener("keydown", (e) => { if (e.key === "Escape") tx.blur(); });
  drawSbar();
}
function drawSbar() {
  const d = B.dom; if (!d) return;
  let bar = $(".sbar", d.root);
  const i = B.sel && S.ideas.find(x => x.id === B.sel), el = i && d.items.get(i.id);
  if (!i || !el || B.drag || !canWrite) { if (bar) bar.remove(); return; }
  const r = el.getBoundingClientRect(), rr = d.root.getBoundingClientRect();
  const nb = h("div", { class: "sbar" },
    ...(i.kind === "group" ? [] : Array.from({ length: NC }, (_, k) => h("button", { class: "dot", type: "button", "aria-label": "색", style: `background:var(--n${k + 1})`, onclick: () => { upd(i, { c: k + 1 }); drawBoard(); } }))),
    h("button", { class: "t", type: "button", onclick: () => startEditSticky(i.id) }, "편집"),
    i.meetingId ? h("button", { class: "t", type: "button", onclick: () => go("note", i.meetingId) }, "노트") : null,
    i.kind === "group" ? null : h("button", { class: "t", type: "button", onclick: () => { upd(i, { x: null, y: null }); B.sel = null; drawBoard(); } }, "목록으로"),
    h("button", { class: "t danger", type: "button", onclick: () => { db.doc("ideas/" + i.id).delete().catch(() => {}); S.ideas = S.ideas.filter(x => x.id !== i.id); B.sel = null; drawBoard(); } }, "삭제"));
  nb.style.left = (r.left + r.width / 2 - rr.left) + "px"; nb.style.top = Math.max(60, r.top - rr.top - 10) + "px";
  if (bar) bar.replaceWith(nb); else d.root.append(nb);
}
function bDown(e) {
  if (e.target.closest(".sbar, .tray, .zoom")) return;
  const el = e.target.closest(".sticky, .glabel");
  if (el && B.edit === el.dataset.id) return;
  B.dom.vp.setPointerCapture(e.pointerId);
  B.ptrs.set(e.pointerId, [e.clientX, e.clientY]);
  if (B.ptrs.size === 2) { const [a, b] = [...B.ptrs.values()]; B.pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), z: B.z, mx: (a[0] + b[0]) / 2, my: (a[1] + b[1]) / 2, x: B.x, y: B.y }; B.drag = null; return; }
  if (B.edit) document.activeElement.blur();
  if (el) {
    const id = el.dataset.id, i = S.ideas.find(x => x.id === id); if (!i) return;
    const now = Date.now();
    if (B.lastTap.id === id && now - B.lastTap.t < 380) { B.lastTap = { id: null, t: 0 }; B.drag = null; startEditSticky(id); return; }
    B.lastTap = { id, t: now };
    B.sel = id;
    let ids = [id];
    if (i.kind === "group") { const gx = i.x, gy = i.y; ids = ids.concat(placed().filter(o => o.kind !== "group" && o.x >= gx - 20 && o.x <= gx + 200 && o.y > gy && o.y < gy + 2000 && !placed().some(g => g.kind === "group" && g.id !== id && g.y > gy && g.y < o.y && Math.abs(g.x - gx) < 100)).map(o => o.id)); }
    B.drag = { kind: "move", sx: e.clientX, sy: e.clientY, ids, start: ids.map(k => { const o = S.ideas.find(x => x.id === k); return [o.x, o.y]; }), moved: false };
    drawBoard();
  } else {
    const now = Date.now();
    if (B.lastTap.id === "bg" && now - B.lastTap.t < 380 && Math.hypot(e.clientX - B.lastTap.x, e.clientY - B.lastTap.y) < 30) { B.lastTap = { id: null, t: 0 }; const [x, y] = toWorld(e.clientX, e.clientY); B.drag = null; addSticky(x - 90, y - 60, true); return; }
    B.lastTap = { id: "bg", t: now, x: e.clientX, y: e.clientY };
    B.sel = null; B.drag = { kind: "pan", sx: e.clientX, sy: e.clientY, x: B.x, y: B.y }; drawBoard();
  }
}
function bMove(e) {
  if (!B.ptrs.has(e.pointerId)) return;
  B.ptrs.set(e.pointerId, [e.clientX, e.clientY]);
  if (B.pinch && B.ptrs.size >= 2) {
    const [a, b] = [...B.ptrs.values()], p = B.pinch, dd = Math.hypot(a[0] - b[0], a[1] - b[1]);
    const z = Math.min(3, Math.max(.25, p.z * dd / p.d)), r = B.dom.vp.getBoundingClientRect(), mx = (a[0] + b[0]) / 2 - r.left, my = (a[1] + b[1]) / 2 - r.top, pmx = p.mx - r.left, pmy = p.my - r.top;
    B.z = z; B.x = mx - (pmx - p.x) * z / p.z; B.y = my - (pmy - p.y) * z / p.z; setView(); return;
  }
  const g = B.drag; if (!g) return;
  const dx = e.clientX - g.sx, dy = e.clientY - g.sy;
  if (g.kind === "pan") { B.x = g.x + dx; B.y = g.y + dy; setView(); return; }
  if (!g.moved && Math.abs(dx) + Math.abs(dy) < 4) return;
  g.moved = true; $$(".sbar", B.dom.root).forEach(x => x.remove());
  g.ids.forEach((id, k) => { const el = B.dom.items.get(id); if (el) { el.style.left = g.start[k][0] + dx / B.z + "px"; el.style.top = g.start[k][1] + dy / B.z + "px"; } });
}
function bUp(e) {
  B.ptrs.delete(e.pointerId);
  if (B.pinch) { if (B.ptrs.size < 2) B.pinch = null; return; }
  const g = B.drag; B.drag = null;
  if (g && g.kind === "move" && g.moved) {
    const dx = (e.clientX - g.sx) / B.z, dy = (e.clientY - g.sy) / B.z;
    g.ids.forEach((id, k) => { const i = S.ideas.find(x => x.id === id); if (i) upd(i, { x: Math.round(g.start[k][0] + dx), y: Math.round(g.start[k][1] + dy) }); });
  }
  drawBoard();
}
async function aiGroup() {
  const xs = placed().filter(i => i.kind !== "group" && ideaText(i).trim());
  if (xs.length < 3) { toast(unplaced().length ? "먼저 아이디어를 판에 올려 주세요 (왼쪽 위 목록)" : "메모지가 3개 이상 있어야 묶을 수 있습니다"); return; }
  toast("비슷한 것끼리 묶는 중…", 20000);
  try {
    const j = await sample.json(`아래 아이디어 메모들을 비슷한 주제끼리 묶어라. 묶음은 2~6개, 묶음 이름은 6~12자 명사형. 모든 id는 정확히 한 묶음에 넣는다. JSON으로만 답하라.
형식: {"groups":[{"title":"묶음 이름","ids":["id"]}]}
메모:
${xs.map(i => JSON.stringify({ id: i.id, text: ideaText(i).slice(0, 200) })).join("\n")}`, { modelTier: "default" });
    const groups = arr(j && j.groups).map(g => ({ title: str(g && g.title, "묶음"), ids: arr(g && g.ids).filter(id => xs.some(i => i.id === id)) })).filter(g => g.ids.length);
    if (!groups.length) throw 0;
    const left = xs.filter(i => !groups.some(g => g.ids.includes(i.id))); if (left.length) groups.push({ title: "기타", ids: left.map(i => i.id) });
    B.undo = { moves: xs.map(i => [i.id, i.x, i.y]), made: [] };
    const old = placed().filter(i => i.kind === "group" && i.auto);
    for (const g of old) { await db.doc("ideas/" + g.id).delete().catch(() => {}); B.undo.made.push(null); }
    S.ideas = S.ideas.filter(i => !old.includes(i));
    const x0 = Math.min(...xs.map(i => i.x)), y0 = Math.min(...xs.map(i => i.y));
    for (const [k, g] of groups.entries()) {
      const gx = x0 + k * 220, d = { kind: "group", title: g.title, auto: true, x: gx, y: y0, createdAt: Date.now(), by: uid || null };
      const ref = await db.collection("ideas").add(d); if (!S.ideas.some(i => i.id === ref.id)) S.ideas.unshift({ id: ref.id, ...d }); B.undo.made.push(ref.id);
      g.ids.forEach((id, n) => { const i = S.ideas.find(x => x.id === id); if (i) upd(i, { x: gx, y: y0 + 50 + n * 150 }); });
    }
    drawBoard(); fitBoard();
    $$(".toast").forEach(t => t.remove());
    const t = h("div", { class: "toast", style: "display:flex;gap:12px;align-items:center" }, `${groups.length}개 묶음으로 정리했습니다`, h("button", { type: "button", style: "border:0;background:none;color:var(--accent);font-weight:700", onclick: () => { undoGroup(); t.remove(); } }, "되돌리기"));
    pane.append(t); setTimeout(() => t.remove(), 8000);
  } catch { $$(".toast").forEach(t => t.remove()); toast("묶지 못했습니다. 다시 눌러 주세요"); }
}
function undoGroup() {
  const u = B.undo; if (!u) return; B.undo = null;
  for (const [id, x, y] of u.moves) { const i = S.ideas.find(o => o.id === id); if (i) upd(i, { x, y }); }
  for (const id of u.made) if (id) { db.doc("ideas/" + id).delete().catch(() => {}); S.ideas = S.ideas.filter(i => i.id !== id); }
  drawBoard();
}

/* ---------- 회의 (안건 양식 + 대본 칸) ---------- */
const MTYPES = ["일반 회의", "주간 회의", "아이디어 회의", "보고 · 결재", "외부 미팅", "세미나 · 컨퍼런스", "면접"];
// 회의 종류별로 정리 틀을 바꾼다 (자동 정리 때 style은 종류에 맞춰 고름)
/* 면접: 회사 기준은 노션 '월간리뷰 템플릿'의 콘스탄트 일하는 방식 8원칙(2026)과 '팀 콘스탄트가 일하는 법'의 인재상 */
const CONSTANT_WAYS = [
  ["내가 서는 순간, 여기가 바로 콘스탄트다", "누가 보지 않아도 회사 기준대로 일관되게 행동하는가"],
  ["길을 열든, 어깨를 맞대든, 비켜주든", "리드·협력·양보 중 상황에 맞는 기여 방식을 고르는가"],
  ["나도 알고, 너도 알고, 우리가 알고", "결과뿐 아니라 과정·맥락·의도를 먼저 공유하는가"],
  ["실패를 숨기는 것, 그게 진짜 실패다", "문제·실수를 숨기지 않고 드러내 원인을 분석하는가"],
  ["시간을 세지 않고, 임팩트를 세자", "투입 시간이 아니라 만든 결과와 변화로 기여를 설명하는가"],
  ["완벽보다는, 70% 확신으로 뚫는다", "불확실해도 기한 안에 실행하고 움직이며 개선하는가"],
  ["why me? 보다 why not!", "역할 밖 기회도 스스로 손들고 도전하는가"],
  ["이곳에 조연은 없다", "직급·역할과 무관하게 주인의식으로 팀 성과를 책임지는가"],
];
const CONSTANT_PERSONA = "일을 업으로 여기고 성장 수단으로 삼는 사람 · 스스로 정보를 찾고 모르면 묻고 바로 체화하는 문제해결력 · 모르는 것을 인정하고 자기 성공 경험에 매몰되지 않는 수용력 · 내 업무를 내가 리딩하는 책임감 · 빠른 성장 곡선";
const COMPANY_CRITERIA = ["일을 성장 수단으로 인식하는가", "문제를 만나면 정보 탐색과 구조화를 먼저 하는가", "모르는 것을 인정하고 파고드는 태도가 있는가", "본인 업무에 대한 책임감과 오너십이 있는가", "학습 속도와 성장 곡선이 빠른가", "힘든 상황에서도 회사에 기여하려는 태도가 있는가"];
const RED_FLAGS = ["결과 대비 본인 기여도 불분명", "실패 경험에서 책임 회피", "기준 없는 의사결정", "직무 외 이슈 무관심", "말과 행동의 불일치"];
// HR 1차 인터뷰어 캘리브레이션(장효준님 가이드, 작성 중) — [이름, 가중치, 질문, 1점, 3점, 5점]
const CALIB = [
  ["직무 전문성", 0.25, "자신이 내린 업무적 판단의 근거와 선택하지 않은 대안과의 차이를 말했는가", "개념·도구 이름만 나열, 본인·팀 기여 구분 안 됨", "결정과 이유를 설명하고 대안 1개 이상 언급, 비교 기준은 모호", "대안을 비용·리스크·시간으로 비교하고 부작용까지 인지·대비"],
  ["문제해결·문제정의", 0.25, "요구사항을 넘어 문제를 다시 규정했고 그 판단이 옳았음을 확인했는가", "지시받은 것을 수행한 사례만", "요구사항의 허점을 발견해 제안, 정성적 근거로 설명", "문제를 재정의하고 지표·실험·데이터로 검증, 틀렸을 가능성도 검토"],
  ["학습 민첩성", 0.20, "새로 익힌 것으로 업무 방식을 바꿨거나 실패 후 무엇이 달라졌는가 (툴 사용 자체는 점수 아님)", "배운 것을 못 떠올리거나 실패 원인을 외부로 돌림", "새 지식을 적용해 봤고 실패 책임은 인정하나 변화가 태도 수준", "학습으로 산출물의 질을 바꾼 결과, 실패를 구조적 원인으로 분해해 장치 도입"],
  ["자율성·오너십", 0.15, "지시 없이 스스로 판단해 움직이고 결과 책임을 자기 것으로 말했는가", "시킨 일만, 판단 지점마다 상사에게 위임", "범위 안에서 우선순위를 정해 실행하고 진행 상황 공유", "역할 밖 문제를 자발적으로 맡아 끝까지 책임, 실패 리스크까지 관리"],
  ["협업·소통", 0.10, "대립했던 상대의 논리를 설득력 있게 재구성했는가, 일방적으로 규정했는가", "상대를 비합리·무능으로 규정하거나 회피만", "상대 논리를 요약하고 데이터·제3자 기준으로 합의점", "상대 관점을 재구성하고 자신이 틀린 지점을 특정, 관계·프로세스까지 개선"],
  ["동기·비전 적합성", 0.05, "관심이 행동으로 드러났는가 (제품 사용, 사업 가설, 맞지 않을 지점 인식). 호감·열정은 근거 아님", "조사 흔적 없음, 공고 수준 일반론", "제품을 써봤거나 사업을 조사, 커리어 방향과 연결", "제품·사업에 대한 자기 가설·개선 의견, 우리 방식 중 어려울 지점을 솔직히 짚음"],
];
const BEI_SIGNALS = "Red Flag: 동료 기여 축소·'모두 내 성과', 피드백 준 사람 비난, 힘든 동료를 무능으로 낙인·피해자 강조, 부족한 점 인정 안 함·사소한 기술 문제로 치환, 존경하는 동료를 못 떠올림 / Light Signal: 동료 이름과 구체적 기여 언급, 피드백 정당성 인정과 구체적 변화, 상대 관점을 취함, 강점·약점을 구체적으로 인정, 'We'로 말함·실패를 솔직히 인정(주도성 부족으로 오해하지 말 것)";
function calibScore(c) {
  const on = (c || []).filter(x => x.score > 0), w = on.reduce((a, x) => a + x.w, 0);
  const total = w ? on.reduce((a, x) => a + x.score * x.w, 0) / w : 0, low = on.filter(x => x.score < 3).length;
  const verdict = !on.length ? "판단 불가" : total >= 4 && !low ? "합격 의견" : total >= 3.2 ? "조건부" : "불합격 의견";
  return { total, low, n: on.length, w, verdict };
}
// JD를 '■ 섹션' 단위 카드로 (12/11)
function parseJd(t) {
  const secs = []; let cur = null;
  for (const raw of String(t || "").replace(/\r/g, "").split("\n")) {
    const l = raw.trim(); if (!l) continue;
    const m = l.match(/^(?:■|□|▶|◆|#{1,4})\s*(.+)$/) || l.match(/^[\[【]\s*(.+?)\s*[\]】]$/);
    if (m && m[1].length <= 40) { cur = { title: m[1].replace(/[:：]\s*$/, ""), items: [] }; secs.push(cur); continue; }
    const im = l.match(/^[\[【]\s*([^\]】]{1,24})\s*[\]】]\s*(.+)$/);
    if (im) { cur = { title: im[1], items: im[2].split(/\s+\/\s+|\s*;\s*/).map(x => x.trim()).filter(Boolean) }; secs.push(cur); continue; }
    if (!cur) continue;
    cur.items.push(l.replace(/^(?:[-•·*▪○●]|\d+[.)])\s*/, ""));
  }
  return secs.filter(x => x.items.length);
}
function jdKind(t) { return /비선호|지양|불가|제외|안 맞는/.test(t) ? "minus" : /선호|우대|플러스/.test(t) ? "plus" : /KPI|성과|목표|지표/i.test(t) ? "kpi" : /온보딩|입사 후|90일|기대치/.test(t) ? "onb" : /역량|자격|요건|경험|스킬/.test(t) ? "skill" : /역할|업무|책임|미션|R&R/i.test(t) ? "role" : "etc"; }
function jdCards(t) {
  const secs = parseJd(t); if (!secs.length) return null;
  const note = (String(t || "").match(/^\s*(※[^\n]+)/) || [])[1];
  const v = jdViz(t); if (v) return note ? h("div", {}, h("p", { class: "jd-note" }, note), v) : v;
  const cards = h("div", { class: "jd-cards" }, ...secs.map(x => h("div", { class: "jd-card " + jdKind(x.title) }, h("h5", {}, x.title),
    h("div", { class: "jd-chips" }, ...x.items.slice(0, 14).map(i => h(i.length > 46 ? "p" : "span", { class: i.length > 46 ? "jd-li" : "jd-chip" }, i))))));
  return note ? h("div", {}, h("p", { class: "jd-note" }, note), cards) : cards;
}
// 실시간 확인: 안건의 서류 확인 포인트·준비 질문을 체크 목록으로 (12/11)
const lvKey = (t) => { let x = 5381; for (const c of t) x = ((x << 5) + x + c.charCodeAt(0)) | 0; return (x >>> 0).toString(36); };
function liveItems(d) {
  const out = [];
  for (const a of arr(d.agenda)) {
    const tt = str(a.title); if (/금지/.test(tt)) continue;
    const doc = /서류 확인/.test(tt), items = [];
    for (const raw of String(a.discuss || "").split("\n")) {
      if (!doc && /^\s{2,}/.test(raw)) continue; // 들여쓴 줄(꼬리 질문·들을 것)은 목록에 넣지 않음
      let l = raw.replace(/^\s*(?:[-•·]\s+|\*\s+)?/, "").trim();
      if (!l || /^>|^└|^볼 신호|^꼬리|^말하기|^넘어가기|^들을 것/.test(l)) continue;
      l = l.replace(/\*\*|==/g, "").replace(/^\*(.+)\*$/, "$1").trim();
      if (doc || /^Q\d/.test(l) || /^주장\s*[:：]/.test(l) || /[?？]\s*(\[[^\]]*\])?$/.test(l)) items.push(l.replace(/^Q\d+[.)]?\s*/, "").replace(/^\[[^\]]*\]\s*/, ""));
    }
    if (!items.length && tt && !doc) items.push(tt);
    if (items.length) out.push({ sec: tt || "안건", items: items.map(t => ({ t, k: lvKey(t) })) });
  }
  return out;
}
const LV_STOP = new Set("그때 어떻게 무엇을 했는지 본인 경험 말씀 해주세요 있나요 어떤 대해 가장 그리고 있는 하는 했던 이력서 당시 실제로 구체적으로 사례 무엇 어떤 있었나요 했나요 인가요 입니까 주세요 부탁 정도 관련 위해 통해 어떤가요".split(" "));
function lvMentioned(t, tx) {
  const toks = [...new Set((t.replace(/\[[^\]]*\]/g, "").match(/[\p{L}\p{N}]{2,}/gu) || []).filter(w => !LV_STOP.has(w)))];
  if (toks.length < 3) return false;
  const hit = toks.filter(w => tx.includes(w.length > 2 ? w.slice(0, w.length - 1) : w)).length;
  return hit >= Math.max(2, Math.ceil(toks.length * 0.4));
}
function liveBox() {
  const d = M.data; if (!M.dom || !M.dom.wrap) return;
  let el = M.dom.live;
  if (!d || !isInterview(d)) { if (el) el.remove(); M.dom.live = null; return; }
  const segs = ivSegs(d).filter(x => x.qs.length);
  if (!segs.length) { if (el) el.remove(); M.dom.live = null; return; }
  if (!el || !el._ui) {
    if (el) el.remove();
    el = h("aside", { class: "lvchk lvq" + (LV.on ? " open" : "") }); M.dom.wrap.append(el); M.dom.live = el;
    const head = h("button", { type: "button", class: "lvchk-h", onclick: () => { el.classList.toggle("open"); liveBox(); } });
    const sugBtn = h("button", { type: "button", class: "lvq-ai" }, "추천 질문 뽑기");
    const sugList = h("div", { class: "lvq-sug" }, h("p", { class: "note" }, "JD·이력서·지금까지 답변(받아쓰기·메모)을 보고 다음에 물을 질문을 추천합니다."));
    const sel = h("select", { class: "lvq-sel", "aria-label": "넣을 영역" });
    const inp = h("textarea", { class: "lvq-in", rows: 2, placeholder: "직접 한 질문 적기 → Enter", "aria-label": "추가 질문 입력" });
    const add = (q, ai) => { const k = ai != null ? ai : +sel.value, a = d.agenda[k]; if (!a || !q.trim()) return; ivAddXq(a, q.trim()); buildForm(); liveBox(); };
    inp.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); add(inp.value); inp.value = ""; } });
    sugBtn.onclick = () => lvSuggest(d, sugBtn, sugList, add);
    el._ui = { head, sel };
    el.append(head, h("div", { class: "lvchk-b" }, sample ? sugBtn : h("p", { class: "note" }, "이 화면에서는 AI를 쓸 수 없습니다."), sugList,
      h("div", { class: "lvq-own" }, h("div", { class: "lvq-row" }, h("span", {}, "직접 적기"), sel), inp)));
  }
  const u = el._ui;
  const cur = segs.some(x => x.i === M.sel) ? M.sel : (segs.some(x => String(x.i) === u.sel.value) ? +u.sel.value : segs[0].i);
  if (document.activeElement !== u.sel) u.sel.replaceChildren(...segs.map(x => h("option", { value: String(x.i), selected: x.i === cur }, ivShortT(d.agenda[x.i].title))));
  const nx = d.agenda.reduce((n, a) => n + arr(a.xq).length, 0);
  u.head.setAttribute("aria-expanded", String(el.classList.contains("open")));
  u.head.replaceChildren(h("b", {}, "AI 추천 질문"), h("span", {}, nx ? ` · 추가한 질문 ${nx}개` : ""));
}
const ivShortT = (t) => str(t).replace(/\s*\[[^\]]*\]\s*/g, " ").replace(/\s*\(\d+분\)/, "").trim().slice(0, 28);
async function lvSuggest(d, btn, list, add) {
  if (!sample || btn.disabled) return;
  const segs = ivSegs(d).filter(x => x.qs.length);
  const blocks = segs.map(x => { const a = d.agenda[x.i];
    const qs = String(a.discuss || "").split("\n").map(l => { const q = ivQ(l); return q && [0, q.n, q.txt]; }).filter(Boolean).map(m => `  Q${m[1]}. ${m[2]}${a.ans && a.ans[lvKey(m[2])] ? "\n    → 메모: " + a.ans[lvKey(m[2])].trim().replace(/\n/g, " / ") : ""}`);
    const xq = arr(a.xq).filter(x => x.q.trim()).map(x => `  추가 Q. ${x.q}${x.m.trim() ? "\n    → 메모: " + x.m.trim().replace(/\n/g, " / ") : ""}`);
    return `[영역 ${x.i}] ${ivShortT(a.title)}\n${qs.concat(xq).join("\n")}`; }).join("\n");
  const tx = ((M.tx || "").slice(-5000) + " " + (LV.partial || "")).trim(), ok0 = new Set(segs.map(x => x.i));
  if (tx.length < 80 && !/→ 메모:/.test(blocks)) { list.replaceChildren(h("p", { class: "note" }, "아직 답변이 없습니다. 녹음을 켜거나 답변 메모를 적으면, 그 답을 파고드는 질문을 추천합니다. (시작 전에 물을 질문은 대본에 있어야 합니다)")); return; }
  btn.disabled = true; btn.textContent = "뽑는 중…";
  try {
    const curA = d.agenda[M.sel] && ok0.has(M.sel) ? ivShortT(d.agenda[M.sel].title) : "";
    const j = await sample.json(`너는 경력 20년 차 헤드헌터 겸 면접관이다. 지금 [${str(d.title)}] 면접이 진행 중이고, 옆에 앉은 면접관에게 '지금 바로 이어서 던질 꼬리 질문'을 쪽지로 건넨다.
${curA ? "지금 진행 중인 영역: " + curA + "\n" : ""}
[JD 요약 재료]
${(d.jd || "(없음)").slice(0, 2500)}

[이력서 재료]
${(d.resume || "(없음)").slice(0, 3500)}

[영역별 준비 질문과 면접관 답변 메모 — 메모가 후보자가 실제로 한 답]
${blocks}

[최근 대화 받아쓰기 — 끝이 가장 최근]
${tx || "(받아쓰기 없음)"}

만드는 방법 (순서대로 생각하고, 결과만 JSON으로)
1. 후보자의 최근 답(메모·받아쓰기 끝부분 우선)에서 '검증 안 된 주장'을 골라낸다: 큰 숫자, "제가 했다", "성공했다", 이력서와 다른 말, 얼버무린 부분.
2. 주장마다 진짜 본인이 한 일인지 가르는 질문을 하나씩 만든다. 쓰는 기술:
   - 숫자 해부: "(후보자가 말한 숫자) 중 본인 결정으로 늘어난 몫은 얼마로 보세요?" / 기준선·기간·비교 대상
   - 본인 몫 분리: "그때 팀장님이 아니라 본인이 직접 정한 건 뭐였어요?"
   - 갈림길: "다른 선택지는 뭐가 있었고 왜 버렸어요?"
   - 반대 증거: "그 방식이 안 먹힌 채널은 어디였어요?"
   - 재현: "리필드에서 똑같이 하면 첫 달에 뭐부터 하시겠어요?"(과거 사례를 들은 뒤에만)
3. 후보자의 말을 짧게 인용해 시작한다. 예: "아까 '(후보자 말)'라고 하셨는데, …"

질문 문장 규칙
- 말로 바로 읽는 한국어 존댓말, 한 번에 하나만 묻는다(‘~와 ~를’ 두 개 묶기 금지), 60자 안.
- "구체적으로 말씀해 주세요", "어떻게 생각하세요", "본인의 강점은" 같은 일반 질문 금지.
- 준비 질문·이미 한 추가 질문과 같은 내용 금지.
- 브랜드 마케팅 역량은 이 포지션 평가 대상이 아니므로 묻지 않는다.
- 나이·성별·결혼·가족·건강·출신 등 직무와 무관한 개인 정보는 묻지 않는다.
- 답이 적어 근거가 약하면 2개만 내도 된다. 억지로 채우지 않는다.

JSON만: {"qs":[{"q":"질문","why":"어느 답의 어떤 빈 곳인지 30자 안","listen":"좋은 답이면 들릴 것 20자 안","area":n}]}  — area는 [영역 n]의 n, 지금 영역 우선, 급한 순서로 최대 4개.`, { modelTier: "default", cache: false });
    const ok = new Set(segs.map(x => x.i)), qs = arr(j && j.qs).filter(x => x && x.q).slice(0, 8);
    list.replaceChildren(...(qs.length ? qs.map(x => { const ai = ok.has(+x.area) ? +x.area : null;
      return h("div", { class: "lvq-s" }, h("div", {}, h("div", { class: "lvq-q" }, str(x.q)), h("div", { class: "lvq-w" }, [ai != null ? ivShortT(d.agenda[ai].title) : "", str(x.why || "")].filter(Boolean).join(" · ")), x.listen ? h("div", { class: "lvq-w" }, "좋은 답: " + str(x.listen)) : null),
        h("button", { type: "button", title: "이 질문을 해당 영역 표에 넣고 답변 메모 칸을 만듭니다", onclick: (e) => { add(str(x.q), ai); e.currentTarget.textContent = "넣음"; e.currentTarget.disabled = true; } }, "물어봄")); })
      : [h("p", { class: "note" }, "뽑힌 질문이 없습니다.")]));
  } catch (e) { list.replaceChildren(h("p", { class: "note" }, e && e.code === "not_granted" ? "AI 사용 권한이 꺼져 있습니다." : "지금은 뽑지 못했습니다. 잠시 뒤 다시 눌러 주세요.")); }
  finally { btn.disabled = false; btn.textContent = "다시 뽑기"; }
}
setInterval(() => { if (M.dom && M.dom.live && M.dom.live.classList.contains("open") && (LV.on || document.visibilityState === "visible")) liveBox(); }, 4000);
const isInterview = (m) => !!m && (m.mtype || "") === "면접";
function interviewPrompt() {
  return `
면접 정리 추가 규칙 (이 기록은 채용 면접이다)
- 원문 앞부분의 'JD'와 '이력서' 칸, 첨부 이미지, 녹음 대본을 함께 본다. JD·이력서가 비어 있으면 대본에서 확인되는 것만 쓰고 checks에 'JD·이력서 미첨부'를 적는다.
${/국내\s*총괄|본부장/.test(str(M.data && M.data.title)) ? "- 이 포지션(국내 총괄 본부장)은 브랜드 마케팅·마케팅 역량을 평가하지 않는다. calib·jd·values 점수와 strengths·risks·결론에 반영하지 말고, 관련 관찰은 checks에 '참고(점수 미반영): …'로만 적는다. JD에 마케팅 요건이 있으면 그 행 fit은 '미확인'으로 두고 evidence에 '평가 미반영'이라 쓴다.\n" : ""}- 목적은 채용 판단 근거 정리다. 채용·불합격을 단정하지 않는다. 최종 판단은 면접관이 한다.
- 나이·성별·혼인·임신·출산·가족·출신 지역·신체 조건·종교·정치 성향 등 직무와 무관한 개인 정보는 평가하지 않고 기록하지도 않는다.
- 점수는 대본·이력서에 근거가 있을 때만 준다. 근거가 없으면 0(근거 없음)으로 두고 followups에 확인 질문을 넣는다.
- 회사 일하는 방식 8원칙 (values의 no 순서):
${CONSTANT_WAYS.map((w, i) => `  ${i + 1}. ${w[0]}: ${w[1]}`).join("\n")}
- 회사 인재상: ${CONSTANT_PERSONA}
- sections는 '후보자 개요 → 직무 역량(JD) → 회사 핏 → 강점 → 우려 → 다음 전형 확인 사항' 흐름으로 4~6개.
- decisions는 면접 자리에서 실제로 정한 것(다음 전형 일정 등)만. actions는 면접 자리에서 실제로 말한 후속 조치만(예: 결과 통보 일정). 과제 부여·레퍼런스 체크·2차 전형 같은 전형 단계는 대본에 나온 경우에만 쓴다. 대본에 없으면 summary 결론·향후 과제·공유용 요약·종합 판단에도 '과제 검증/평판 조회 후 결정' 같은 문장을 넣지 않는다.
- 출력 JSON에 아래 "interview" 필드를 반드시 추가한다:
"interview":{"candidate":"후보자 이름 또는 미정","role":"지원 포지션 또는 미정",
"jd":[{"req":"JD 요건 한 줄","fit":"충족|부분|미흡|미확인","resume":"이력서 근거 한 줄 또는 빈 문자열","answer":"면접 답변 근거 한 줄 또는 빈 문자열"}],
"values":[{"no":1,"score":0,"evidence":"그 점수의 근거가 된 답변·사례 한 줄 또는 빈 문자열"}],
"consistency":[{"topic":"대조 항목","resume":"이력서 내용","answer":"면접 답변","match":"일치|불일치|확인 필요"}],
"strengths":["강점 한 줄 (근거 포함)"],"concerns":["우려·리스크 한 줄 (근거 포함)"],
"followups":["다음 전형에서 확인할 질문"],
"overall":"판단 근거 종합 2~3줄. 합격·불합격을 단정하지 않음"}
- 회사 공식 면접 평가표 초안도 같이 채운다. interview 안에 아래 "form" 필드를 넣는다. 추상적 표현("좋아 보인다") 없이 대본·이력서의 구체적 사례로 근거를 적고, 근거가 없으면 '미확인'으로 둔다. 추천 의견은 면접관이 고칠 초안이다.
"form":{"stage":"1차|2차|과제|최종|미정","change6m":{"result":"입사 6개월 뒤 결과 측면 변화(성과 지표·산출물·수치)","way":"일하는 방식·판단 기준 변화","team":"팀·조직에 미치는 영향"},
"criteria":[{"no":1,"verdict":"YES|PARTIAL|NO|미확인","evidence":"근거 사례"}],
"skills":[{"name":"직무 핵심 역량명","level":"상|중|하|미확인","evidence":"근거"}],
"readyNow":"즉시 투입 가능한 역량","develop":"보완이 필요한 역량과 육성 방안",
"redFlags":[{"no":1,"hit":false,"evidence":"해당하면 근거"}],
"growth":"상|중|하|미확인","fitType":"즉시 전력감|육성형|미스핏|미확인","watch":"채용 시 주의·관리 포인트",
"recommend":"채용 강력 추천|조건부 추천|채용 보류|채용 비추천|판단 보류","reason":"추천·비추천 사유"}
- form.criteria는 아래 회사 채용 기준 6개를 순서대로 모두 넣는다:
${COMPANY_CRITERIA.map((c, i) => `  ${i + 1}. ${c}`).join("\n")}
- form.skills는 JD에서 뽑은 핵심 역량 3개(상: 즉시 투입 가능 / 중: 일부 가이드 필요 / 하: 상당한 교육 필요).
- form.redFlags는 아래 5개를 순서대로 모두 넣는다: ${RED_FLAGS.map((x, i) => `${i + 1}. ${x}`).join(" / ")}
- jd는 JD의 주요 요건을 5~10개로 나눈다. values는 8개 모두 넣는다(score 1~5, 근거 없으면 0). consistency는 경력·성과·이직 사유 등 3~6개.
- [HR 가이드] 이 면접은 행동 중심 구조화 인터뷰(BEI)다. 목적은 이력서상 행동·성과(STAR)가 사실인지 검증하는 것이다. 학교·회사 이름·재직 기간은 근거가 아니고, 후보자가 직접 한 행동과 결과만 근거다.
- 회의의 '안건' 칸(안건 제목·논의 내용)은 면접관이 미리 준비한 질문과 메모다. 후보자 답변이 아니다. 답변은 녹음 대본에서만 찾는다. 출력의 agenda[].decision에는 그 안건(질문 묶음)에 대한 후보자 답변 핵심을 대본 근거로 한 줄 적고(다루지 않았으면 빈 문자열), agenda[].todos는 빈 배열로 둔다.
- interview 안에 아래 4개 필드를 추가한다. 문자열은 각각 한 줄(60자 안팎)로 짧게 쓴다.
"calib":[{"no":1,"score":0,"evidence":"그 점수의 근거가 된 행동·답변 한 줄"}]  ← 아래 6개 항목을 순서대로 모두. score 1~5(2·4는 인접 수준 사이), 관찰 기회가 없었으면 0(N/A). 추측 점수 금지, 근거 없는 점수 금지.
${CALIB.map((c, i) => `  ${i + 1}. ${c[0]} (가중치 ${Math.round(c[1] * 100)}%): ${c[2]} — 1점: ${c[3]} / 3점: ${c[4]} / 5점: ${c[5]}`).join("\n")}
"star":[{"claim":"검증한 핵심 경험(이력서 주장) 한 줄","s":"상황","t":"과제","a":"본인 행동","r":"결과(숫자)","own":"본인 몫 명확|불명확","verdict":"검증됨|부분|미검증"}]  ← 면접에서 다룬 핵심 경험 1~3개. 대본에 없는 칸은 빈 문자열.
"signals":[{"kind":"red|light","quote":"대본 속 해당 발언 요약 한 줄","meaning":"왜 그 신호인지 한 줄"}]  ← 아래 기준에 해당하는 발언만 0~5개.
  ${BEI_SIGNALS}
"asked":[{"q":"준비 질문 요약 한 줄","status":"답변함|일부|미질문"}]  ← 안건 칸의 준비 질문 각각이 대본에서 실제로 다뤄졌는지. '면접관 실시간 체크'가 있으면 참고하되 대본 근거가 우선. 안건 칸이 비었으면 빈 배열.
- 판정(합격·불합격)은 쓰지 않는다. 가중 총점과 판정 참고는 앱이 계산한다.`;
}
const TYPE_RULES = {
  "일반 회의": { style: "report", brief: "안건별 논의 → 결정 → 할 일", rule: "안건별로 논의 → 결정 → 할 일 순으로 정리한다." },
  "주간 회의": { style: "action", brief: "사람·프로젝트별 지난주 한 일 / 이번 주 할 일 / 막힌 점", rule: "주간 회의록으로 정리한다. sections는 사람·프로젝트별로 나누고 각 section의 points는 '지난주 한 일 / 이번 주 할 일 / 막힌 점·도움 필요' 순서로 적는다. 담당자별 이번 주 할 일을 actions에 빠짐없이 넣는다." },
  "아이디어 회의": { style: "report", brief: "아이디어 묶음별 장점·우려·검증 방법 → 고른 것·검증할 일", rule: "나온 아이디어를 ideas에 빠짐없이 넣고, sections는 아이디어 묶음(주제)별로 장점·우려·검증 방법을 정리한다. 고른 아이디어는 decisions, 검증·조사할 일은 actions에 넣는다." },
  "보고 · 결재": { style: "report", brief: "보고 안건별 보고 내용 → 피드백·지시 → 결재 결과", rule: "보고 회의록으로 정리한다. sections는 보고 안건별로 '보고 내용 → 받은 피드백·지시 → 결재 결과(승인·보류·수정)'를 적는다. 승인·반려 등 결재 결과는 decisions, 받은 지시와 수정 요청은 actions에 넣는다." },
  "외부 미팅": { style: "report", brief: "상대의 요구·관심사 → 합의 사항 → 양쪽 후속 조치", rule: "외부 미팅록으로 정리한다. 상대 회사·참석자와 그들의 요구·관심사를 먼저 적고, 합의 사항은 decisions에 넣는다. actions는 우리 쪽 후속 조치와 상대가 약속한 것을 구분해 owner에 소속을 밝힌다." },
  "면접": { style: "report", brief: "JD 요건별 적합도 · 회사 핏(일하는 방식 8원칙) · 이력서 대조 · 다음 전형 확인 질문", rule: "채용 면접 기록으로 정리한다. 면접 정리 추가 규칙을 따른다." },
  "세미나 · 컨퍼런스": { style: "detail", brief: "세션별 핵심·인사이트 → 우리 회사에 적용할 점", rule: "세미나·컨퍼런스 참관 기록으로 정리한다. sections는 세션(연사·주제)별로 핵심 내용과 인사이트를 적고, 마지막 section은 '우리 회사에 적용할 점'으로 한다. decisions는 보통 비워 두고, 더 알아볼 자료·적용 검토는 actions에 (제안)으로 넣는다. 연사가 말한 숫자·사례는 원문 그대로 옮긴다. 작성자가 직접 적은 메모의 항목은 하나도 빠뜨리지 말고 모두 반영하고, 대본에서 그 항목을 뒷받침하는 사례·숫자·인용을 찾아 덧붙인다. 대본이 음성 인식 자막이라 오인식이 많으면 메모를 뼈대로 삼고 대본은 확인된 부분만 쓴다." },
};
const nid = () => Math.random().toString(36).slice(2, 9);
const emptyAgenda = () => ({ id: nid(), title: "", discuss: "", decision: "", todos: [] });
const M = { id: null, data: null, t: 0, saving: false, queued: false, panel: false, tx: "", txSaved: "", txEdit: false, sel: 0, dom: null, txQ: "" };
function meetingStatus(m) {
  if (m.report || m.docHtml) return { k: "done", label: "✦ 정리 완료" };
  if (m.txStatus === "waiting" && !m.hasTranscript) return { k: "wait", label: "대본 기다리는 중" };
  if ((m.date || "") > todayStr()) return { k: "plan", label: "예정" };
  if (m.hasTranscript) return { k: "tx", label: "대본 있음 · 정리 전" };
  return { k: "open", label: "정리 전" };
}
const agendaN = (m) => arr(m.agenda).filter(a => a.title || a.discuss || a.decision).length;
function meetingSub(m) {
  if (m.report) return `결정 ${m.report.decisions.length} · 할 일 ${m.report.actions.length}`;
  const parts = []; const n = agendaN(m); if (n) parts.push(`안건 ${n}개`); if (arr(m.people).length) parts.push(`참석 ${m.people.length}명`);
  return parts.join(" · ") || "안건을 적어 두세요";
}
async function newMeeting() {
  if (!db || !canWrite) { toast(!db ? "저장소에 연결되지 않았습니다" : "읽기 전용 권한입니다"); return; }
  closePop();
  const now = Date.now(), d = new Date();
  const m = { kind: "meeting", title: "", date: todayStr(), time: `${pad2(d.getHours())}:${d.getMinutes() < 30 ? "00" : "30"}`, mtype: "일반 회의", people: [], agenda: [emptyAgenda()], memo: "", txStatus: "none",
    hasTranscript: false, aiDone: false, report: null, summary: [], decisions: [], actions: [], issues: [], ideas: [], questions: [], tags: [], fresh: true, createdAt: now, updatedAt: now, by: uid || null };
  try {
    const ref = db.collection("meetings").doc(); await ref.set(m);
    if (!S.meetings.some(x => x.id === ref.id)) S.meetings.unshift({ id: ref.id, ...m });
    go("note", ref.id);
    setTimeout(() => { const t = $(".m-title"); if (t) t.focus(); }, 40);
  } catch { toast("회의를 만들지 못했습니다"); }
}
function editable(m) {
  const ag = arr(m.agenda).map(a => ({ id: a.id || nid(), title: str(a.title), discuss: a.discuss || "", ans: (a.ans && typeof a.ans === "object") ? a.ans : {}, extra: a.extra || "", xq: arr(a.xq).map(x => ({ q: str(x.q), m: x.m || "" })), decision: a.decision || "", todos: arr(a.todos).map(t => ({ t: t.t || "", owner: t.owner || "", due: t.due || "", done: !!t.done })) }));
  return { title: m.title || "", date: m.date || todayStr(), time: m.time || "", mtype: m.mtype || "일반 회의", people: arr(m.people).map(String), agenda: ag, memo: m.memo || "", jd: m.jd || "", resume: m.resume || "", roundUrl: m.roundUrl || "", refs: arr(m.refs).map(r => ({ pid: str(r.pid), cap: str(r.cap) })).filter(r => r.pid), live: { checked: arr(m.live && m.live.checked).map(String) }, txStatus: m.txStatus || (m.hasTranscript ? "done" : "none") };
}
function schedMeeting() { clearTimeout(M.t); M.t = setTimeout(() => { flushMeeting(); if (M.dom && M.dom.live) liveBox(); }, 800); }
async function flushMeeting() {
  flushEds();
  clearTimeout(M.t);
  if (!M.id || !M.data || !db || !canWrite) return;
  if (M.saving) { M.queued = true; return; }
  const id = M.id, d = M.data;
  const patch = { title: d.title.trim(), date: d.date, time: d.time, mtype: d.mtype, people: d.people, agenda: d.agenda, memo: d.memo.slice(0, 30000), jd: (d.jd || "").slice(0, 30000), resume: (d.resume || "").slice(0, 60000), roundUrl: (d.roundUrl || "").slice(0, 600), refs: arr(d.refs).slice(0, 20), live: d.live || { checked: [] }, txStatus: d.txStatus, updatedAt: Date.now(), fresh: false,
    preview: [d.title, ...d.agenda.map(a => [a.title, a.discuss, a.decision].filter(Boolean).join(" ")), d.memo].filter(Boolean).join("\n").slice(0, 300) };
  const m = S.meetings.find(x => x.id === id);
  if (m && JSON.stringify(["title", "date", "time", "mtype", "people", "agenda", "memo", "jd", "resume", "roundUrl", "refs", "live", "txStatus"].map(k => m[k] || "")) === JSON.stringify(["title", "date", "time", "mtype", "people", "agenda", "memo", "jd", "resume", "roundUrl", "refs", "live", "txStatus"].map(k => patch[k] || ""))) return;
  if (JSON.stringify(patch).length > 300000) { toast("회의록이 너무 길어 저장하지 못했습니다"); return; }
  M.saving = true;
  try { await db.doc("meetings/" + id).update(patch); if (m) Object.assign(m, patch); if (M.dom && M.dom.state) M.dom.state.textContent = "저장됨"; }
  catch { toast("저장하지 못했습니다. 연결을 확인해 주세요"); }
  finally { M.saving = false; if (M.queued) { M.queued = false; flushMeeting(); } }
}
async function flushTx() {
  if (!M.id || !db || !canWrite || M.tx === M.txSaved) return;
  const id = M.id, t = M.tx;
  try {
    await db.doc("transcripts/" + id).set({ text: t.slice(0, MAX_TX), truncated: t.length > MAX_TX });
    const patch = { hasTranscript: !!t.trim(), txStatus: t.trim() ? "done" : (M.data.txStatus === "done" ? "none" : M.data.txStatus), updatedAt: Date.now(), fresh: false };
    await db.doc("meetings/" + id).update(patch);
    M.data.txStatus = patch.txStatus; S.tx[id] = t; M.txSaved = t;
    const m = S.meetings.find(x => x.id === id); if (m) Object.assign(m, patch);
  } catch { toast("대본을 저장하지 못했습니다"); }
}
function meetingEmpty(m) {
  const d = M.data; if (!d) return false;
  return !d.title.trim() && !d.memo.trim() && !M.tx.trim() && d.agenda.every(a => !a.title && !a.discuss && !a.decision && !a.todos.length) && !inkHas() && !m.report;
}
function leaveMeeting() {
  if (!M.id) return;
  // 녹음 중인 회의에서 나가도 녹음은 계속한다. 자막은 S.tx 버퍼에 이어 적고 따로 저장한다(2026-12-10)
  const keepLive = LV.on && M.id === LV.mid;
  if (keepLive) { clearTimeout(LV.save); S.tx[M.id] = M.tx; LV.savedAway = null; M.txSaved = M.tx; setTimeout(flushLive, 0); }
  const id = M.id, m = S.meetings.find(x => x.id === id);
  stopPen();
  if (m && m.fresh && !keepLive && meetingEmpty(m) && db) { clearTimeout(M.t); db.doc("meetings/" + id).delete().catch(() => {}); S.meetings = S.meetings.filter(x => x.id !== id); }
  else { flushMeeting(); flushTx(); flushInk(); }
  app.classList.remove("hide-list");
  M.id = null; M.dom = null; M.data = null; M.panel = false; M.txEdit = false; M.tx = ""; M.txSaved = "";
  N.id = null; N.ink = null; N.dom = null; N.text = ""; N.saved = ""; N.view = "note";
}

function renderMeeting(full) {
  const m = S.meetings.find(x => x.id === S.sel);
  if (!full && M.dom && M.dom.id === m.id) { patchMeeting(m); return; }
  M.id = m.id; M.data = editable(m); M.sel = 0; M.tx = ""; M.txSaved = ""; M.txEdit = false; M.panel = false;
  N.id = m.id; N.text = ""; N.saved = ""; N.ink = null; N.view = (m.report || m.docHtml) ? (store.get("mn.mview") || N.view) : "note";
  const seg = h("div", { class: "seg", role: "group", "aria-label": "보기" });
  const txB = h("button", { class: "ib txb", type: "button", "aria-label": "대본", title: "대본 보기·숨기기", onclick: () => togglePanel() }, icon("i-tx"));
  const recB = REC_URL ? h("button", { class: "tbtn recgo", type: "button", title: "녹음 화면을 열거나, 이미 열려 있으면 그 화면으로 갑니다", onclick: openRecorder }, h("span", { class: "rdot" }), recLbl()) : null;
  const pauseB = dict ? h("button", { class: "tbtn pauseb", type: "button", hidden: true, "aria-label": "일시정지", title: "녹음을 잠시 멈춥니다. 다시 누르면 이어서 녹음합니다", onclick: togglePause }, "일시정지") : null;
  const micB = dict ? h("button", { class: "tbtn mic recbtn", type: "button", "aria-label": "녹음 시작", disabled: !canWrite, title: "녹음하면서 말한 내용을 대본 칸에 자막으로 적습니다. 끝내면 녹음 파일을 구글 드라이브에 올립니다", onclick: toggleDictation },
    h("span", { class: "r" }), h("span", { class: "wave", "aria-hidden": "true" }, ...Array.from({ length: 7 }, () => h("i"))), h("span", { class: "t" }, "00:00"), h("span", { class: "lbl" }, "녹음")) : null;
  const penB = h("button", { class: "ib", type: "button", "aria-label": "펜슬로 쓰기", title: "펜슬로 쓰기", disabled: !canWrite, onclick: () => N.pen ? stopPen() : startPen() }, icon("i-pen"));
  const camB = h("button", { class: "ib", type: "button", "aria-label": "사진 찍기·넣기", title: "사진 찍기·넣기", disabled: !canWrite, onclick: pickPhoto }, icon("i-camera"));
  const moreB = h("button", { class: "ib", type: "button", "aria-label": "더보기", onclick: () => meetingMenu(moreB) }, icon("i-more"));
  const orgB = h("button", { class: "ib org", type: "button", "aria-label": "정리", title: "AI로 정리", disabled: !canWrite, onclick: () => orgPop(orgB) }, icon("i-spark"), h("span", { class: "org-l" }));
  const state = h("span", { class: "mstate" });
  const prog = h("div", { class: "prog" });
  const scroll = h("div", { class: "scroll" }), paper = h("div", { class: "paper mpaper" });
  scroll.append(paper);
  const panel = h("aside", { class: "tpanel", hidden: true });
  const wrap = h("div", { class: "mwrap" }, scroll, panel);
  pane.replaceChildren(h("div", { class: "tb" }, backBtn(), seg, h("span", { class: "grow" }), state, recB, pauseB, micB, txB, penB, camB, orgB, moreB), prog, wrap);
  const form = h("div", { class: "mform" }), inkBox = h("div", { class: "ink", hidden: true }, h("span", { class: "lbl" }, "필기"));
  const repView = h("div", {});
  const noteView = h("div", {}, form, inkBox);
  paper.append(noteView, repView);
  M.dom = { id: m.id, seg, txB, micB, pauseB, state, form, panel, wrap };
  N.dom = { id: m.id, seg, penB, camB, orgB, prog, scroll, paper, inkBox, noteView, repView, ed: null, key: "" };
  buildForm();
  M.txLoaded = null;
  textOf(m).then(t => { if (M.id === m.id) { M.tx = m.hasTranscript ? t : ""; M.txSaved = M.tx; M.txLoaded = m.id; if (M.tx && !narrow()) { M.panel = true; } drawPanel(); patchMeeting(S.meetings.find(x => x.id === m.id) || m); setTimeout(() => { if (M.id === m.id && !Q.running) maybeAutoOrg(S.meetings.find(x => x.id === m.id) || m); }, 1200); } });
  loadInk(m);
  patchMeeting(m, true);
}
function patchMeeting(m, first) {
  const d = N.dom; if (!d || !M.dom) return;
  const hasRep = !!(m.report || m.docHtml);
  if (!hasRep) N.view = "note";
  if (N.view === "both" && narrow()) N.view = "rep";
  d.seg.hidden = !hasRep;
  d.seg.replaceChildren(...[["note", "회의록"], ["rep", "정리본"], ...(narrow() ? [] : [["both", "나란히"]])].map(([k, l]) => h("button", { type: "button", "aria-pressed": String(N.view === k), title: k === "both" ? "회의록과 정리본을 한 화면에 나란히 봅니다" : null, onclick: () => { N.view = k; store.set("mn.mview", k); d.key = ""; patchMeeting(S.meetings.find(x => x.id === M.id)); } }, l)));
  const both = N.view === "both";
  d.paper.classList.toggle("split", both);
  d.noteView.hidden = !(N.view === "note" || both); d.repView.hidden = !(N.view === "rep" || both); d.penB.hidden = d.noteView.hidden; if (d.camB) d.camB.hidden = d.penB.hidden;
  const key = JSON.stringify([m.report, m.docHtml ? m.docHtml.length : 0, both ? "rep" : N.view]);
  if (!d.repView.hidden && key !== d.key) {
    d.key = key;
    if (m.report) d.repView.replaceChildren(reportView(m.report, m), reportTools(m));
    else d.repView.replaceChildren(h("p", { class: "rep note" }, "이전 버전에서 만든 정리본입니다. ✦ 정리를 누르면 지금 기준으로 다시 정리합니다."), h("div", { class: "legacy" }, ...sanitizeHtml(m.docHtml).childNodes));
  }
  M.dom.txB.setAttribute("aria-label", M.tx ? (M.panel ? "대본 숨기기" : "대본 보기") : "대본 넣기"); M.dom.txB.title = M.dom.txB.getAttribute("aria-label");
  M.dom.txB.classList.toggle("on", M.panel);
  M.dom.wrap.classList.toggle("panel-on", M.panel);
  app.classList.toggle("hide-list", M.panel && window.innerWidth < 1400);
  M.dom.panel.hidden = !M.panel;
  d.orgB.disabled = !canWrite || !sample || N.busy;
  const rec = $(".recpill", M.dom.form); if (rec) rec.replaceWith(recPill());
}
const REC_URL = "";
let recWin = null;
const recLbl = () => h("span", { class: "rlbl" }, recWin && !recWin.closed ? "녹음 화면으로" : "녹음하기");
function openRecorder() {
  if (!REC_URL || !M.id) return;
  const d = M.data, q = new URLSearchParams({ t: (d.title || "").trim() || "회의", d: d.date || todayStr(), tm: d.time || "" });
  const url = REC_URL + "?" + q.toString(), meta = { type: "rec-meta", t: q.get("t"), d: q.get("d"), tm: q.get("tm") };
  // 녹음 탭을 하나로 유지: 이미 열려 있으면 새로 열지 않고 그 탭으로 옮긴다 (녹음 중인 탭을 새로고침하지 않음)
  let w = recWin && !recWin.closed ? recWin : null;
  if (!w) {
    try { w = window.open("", "meeting-rec"); } catch (e) { w = null; }
    let blank = false;
    try { blank = !!w && (!w.location.href || w.location.href === "about:blank"); } catch (e) { blank = false; }
    if (w && blank) w.location.href = url;
    else if (!w) w = window.open(url, "meeting-rec");
  }
  recWin = w;
  try { w && w.postMessage(meta, "https://kevin-jsnam.github.io"); } catch (e) {}
  try { w && w.focus(); } catch (e) {}
  document.querySelectorAll(".recgo .rlbl").forEach((x) => { x.textContent = "녹음 화면으로"; });
  if (canWrite && !M.tx.trim() && d.txStatus !== "waiting") { d.txStatus = "waiting"; schedMeeting(); patchMeeting(S.meetings.find(x => x.id === M.id)); }
}
function recPill() {
  const d = M.data, has = !!M.tx.trim();
  if (liveHere()) return h("span", { class: "recpill live" }, h("span", { class: "rd" }), "녹음 중");
  if (has) return h("button", { type: "button", class: "recpill link", onclick: () => togglePanel(true) }, `대본 ${M.tx.length.toLocaleString()}자`);
  if (d.txStatus === "waiting") return h("button", { type: "button", class: "recpill link wait", title: "누르면 표시를 끕니다", disabled: !canWrite, onclick: () => { d.txStatus = "none"; schedMeeting(); patchMeeting(S.meetings.find(x => x.id === M.id)); } }, "대본 기다리는 중");
  return h("button", { type: "button", class: "recpill link", disabled: !canWrite, onclick: () => togglePanel(true) }, "대본 넣기");
}
async function dictHelp() {
  const C = window.claude; let st = "확인 불가", P = null;
  try { P = await C.use("permissions"); if (P) st = await P.state("dictation"); } catch (e) { st = "오류 " + (e && (e.code || e.message)); }
  if (P && st === "denied") {
    toast("받아쓰기 권한이 꺼져 있습니다. 열리는 권한 창에서 켜 주세요", 4000);
    try { await P.manage(); st = await P.state("dictation"); } catch { toast("아티팩트 화면 위쪽 메뉴의 권한(Permissions)에서 받아쓰기를 켜 주세요", 5000); return; }
  }
  const why = st === "unavailable" ? "이 계정에서는 앱 안 받아쓰기가 열리지 않습니다. 녹음기 앱으로 녹음 → 구글 드라이브 회의녹음 폴더 → 생긴 대본을 ‘대본 넣기’로 붙여 넣으세요"
    : st === "denied" ? "받아쓰기 권한이 꺼져 있습니다"
    : st === "granted" || st === "prompt" ? "권한은 있습니다. 새로고침 후 다시 열어 보세요" : "원인을 확인하지 못했습니다";
  toast(`${why} (상태: ${st} · 브라우저 언어: ${navigator.language})`, 9000);
}
function autoTA(ta) { const f = () => { ta.style.height = "auto"; ta.style.height = (ta.scrollHeight + 2) + "px"; }; ta.addEventListener("input", f); setTimeout(f, 0); return ta; }
function buildForm(focusSel) {
  flushEds();
  const d = M.data, F = M.dom.form, ro = !canWrite;
  const set = (fn) => (e) => { fn(e.target.value); schedMeeting(); if (M.dom.state) M.dom.state.textContent = "편집 중…"; };
  const title = h("input", { type: "text", class: "m-title", value: d.title, placeholder: "회의 제목", "aria-label": "회의 제목", disabled: ro, oninput: set(v => d.title = v) });
  const date = h("input", { type: "date", value: d.date, "aria-label": "날짜", disabled: ro, onchange: set(v => d.date = v || todayStr()) });
  const time = h("input", { type: "time", value: d.time, "aria-label": "시간", disabled: ro, onchange: set(v => d.time = v) });
  const type = h("select", { "aria-label": "회의 유형", disabled: ro, onchange: set(v => d.mtype = v) }, ...MTYPES.concat(MTYPES.includes(d.mtype) ? [] : [d.mtype]).map(t => h("option", { value: t, selected: t === d.mtype }, t)));
  const pin = h("input", { type: "text", class: "pin", placeholder: d.people.length ? "추가" : "이름 입력 후 Enter", "aria-label": "참석자 추가", disabled: ro });
  const addP = () => { const v = pin.value.split(/[,，、]/).map(s => s.trim()).filter(Boolean); if (!v.length) return; for (const x of v) if (!d.people.includes(x)) d.people.push(x); pin.value = ""; schedMeeting(); buildForm(".pin"); };
  pin.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); addP(); } else if (e.key === "Backspace" && !pin.value && d.people.length) { d.people.pop(); schedMeeting(); buildForm(".pin"); } });
  pin.addEventListener("blur", () => { if (pin.value.trim()) addP(); });
  const people = h("dd", { class: "people" }, ...d.people.map((p, i) => h("button", { type: "button", class: "pchip", title: "누르면 삭제", disabled: ro, onclick: () => { d.people.splice(i, 1); schedMeeting(); buildForm(); } }, p, h("span", { "aria-hidden": "true" }, " ×"))), pin);
  const dline = h("div", { class: "mdate" }, longWhen(d));
  const props = metaLine();
  const _oldProps = h("dl", { class: "props" },
    h("dt", {}, "일시"), h("dd", {}, date, time),
    h("dt", {}, "유형"), h("dd", {}, type),
    h("dt", {}, "참석자"), people,
    h("dt", {}, "녹음"), h("dd", {}, recPill()));
  const agendas = d.agenda.map((a, i) => agendaBlock(a, i, ro));
  const addA = h("button", { type: "button", class: "addrow", disabled: ro, onclick: () => { d.agenda.push(emptyAgenda()); schedMeeting(); buildForm(`.agenda[data-i="${d.agenda.length - 1}"] .a-title`); } }, "안건 추가");
  const memoE = mBed(d.memo, "안건에 넣기 애매한 내용, 회의 중 떠오른 생각 · ‘/’로 블록 넣기", "기타 메모", v => d.memo = v, "", ro);
  M.dom.memoEd = memoE; const memo = memoE.el;
  const ivx = [];
  if (isInterview(d)) {
    const jdBox = h("div", {}, jdCards(d.jd) || "");
    const jdE = mBed(d.jd || "", "채용 공고(JD)를 붙여 넣으세요 · 노션 JD 페이지 내용을 복사해 와도 됩니다 · '■ 역할'처럼 섹션을 나누면 카드로 보여 줍니다", "JD", v => { d.jd = v; clearTimeout(M.jdT); M.jdT = setTimeout(() => jdBox.replaceChildren(jdCards(d.jd) || ""), 600); }, "", ro);
    const cvBox = h("div", {}, careerViz(d.resume) || "");
    const rsE = mBed(d.resume || "", "이력서·경력기술서 내용을 붙여 넣으세요 · 종이 이력서는 사진으로 첨부해도 읽습니다 · '1) 회사 직급 (2020.01~2023.05)' 꼴이면 경력 그림으로 보여 줍니다", "이력서", v => { d.resume = v; clearTimeout(M.cvT); M.cvT = setTimeout(() => cvBox.replaceChildren(careerViz(d.resume) || ""), 600); }, "", ro);
    M.dom.ivEds = [jdE, rsE];
    const raw = (label, el, has) => { const dt = h("details", { class: "ivraw" }, h("summary", {}, label), el); if (!has) dt.open = true; return dt; };
    ivx.push(ivDocBar(ro), ivRefsBox(ro),
      h("div", { class: "msec" }, h("div", { class: "msec-h" }, "경력 한눈에 (이력서 글에서 자동)"), cvBox, raw("이력서 원문 보기·고치기 (AI가 읽는 글 · 나이·성별·연락처는 빼고)", rsE.el, !!careerViz(d.resume))),
      h("div", { class: "msec" }, h("div", { class: "msec-h" }, "JD (직무 기술서)"), jdBox, raw("JD 원문 보기·고치기", jdE.el, !!jdCards(d.jd))));
    const fl = ivFlow(d); if (fl) ivx.push(fl);
  } else M.dom.ivEds = null;
  F.replaceChildren(dline, title, props, ...ivx, ...agendas, addA, h("div", { class: "msec" }, h("div", { class: "msec-h" }, isInterview(d) ? "면접 메모" : "기타 메모"), memo));
  if (focusSel) { const el = $(focusSel, F); if (el) el.focus(); }
  liveBox();
}
const ampm = (t) => { if (!t) return ""; const [hh, mm] = t.split(":").map(Number); if (isNaN(hh)) return t; return `${hh < 12 ? "오전" : "오후"} ${hh % 12 || 12}:${pad2(mm || 0)}`; };
function longWhen(d) { if (!d.date) return ""; const [y, m, dd] = d.date.split("-"); return `${+y}년 ${+m}월 ${+dd}일${d.time ? " " + ampm(d.time) : ""}`; }
function metaLine() {
  const d = M.data, ro = !canWrite;
  const open = (e) => { if (!ro) metaPop(e.currentTarget); };
  return h("div", { class: "mmeta" },
    h("button", { type: "button", class: "mm", onclick: open, title: "일시·유형 고치기" }, icon("i-cal", 16), `${fmtDate(d.date)}${d.time ? " " + ampm(d.time) : ""} · ${d.mtype}`),
    h("button", { type: "button", class: "mm" + (d.people.length ? "" : " ph"), onclick: open, title: "참석자 고치기" }, icon("i-ppl", 16), d.people.length ? d.people.join(", ") : "참석자 추가"),
    recPill());
}
function refreshMeta() { const F = M.dom && M.dom.form; if (!F) return; const a = $(".mmeta", F), b = $(".mdate", F); if (a) a.replaceWith(metaLine()); if (b) b.textContent = longWhen(M.data); }
function metaPop(anchor) {
  const d = M.data;
  const ch = () => { schedMeeting(); refreshMeta(); if (M.dom && M.dom.state) M.dom.state.textContent = "편집 중…"; };
  const date = h("input", { type: "date", value: d.date, "aria-label": "날짜", onchange: (e) => { d.date = e.target.value || todayStr(); ch(); } });
  const time = h("input", { type: "time", value: d.time, "aria-label": "시간", onchange: (e) => { d.time = e.target.value; ch(); } });
  const type = h("select", { "aria-label": "회의 유형", onchange: (e) => { const was = isInterview(d); d.mtype = e.target.value; ch(); if (was !== isInterview(d) && M.dom && M.dom.form) buildForm(); } }, ...MTYPES.concat(MTYPES.includes(d.mtype) ? [] : [d.mtype]).map(t => h("option", { value: t, selected: t === d.mtype }, t)));
  const chips = h("div", { class: "mp-chips" });
  const pin = h("input", { type: "text", class: "mp-pin", placeholder: "이름 입력 후 Enter", "aria-label": "참석자 추가" });
  const draw = () => chips.replaceChildren(...d.people.map((p, i) => h("button", { type: "button", class: "pchip", title: "누르면 삭제", onclick: () => { d.people.splice(i, 1); ch(); draw(); } }, p, h("span", { "aria-hidden": "true" }, " ×"))));
  const add = () => { const v = pin.value.split(/[,，、]/).map(s => s.trim()).filter(Boolean); if (!v.length) return; for (const x of v) if (!d.people.includes(x)) d.people.push(x); pin.value = ""; ch(); draw(); };
  pin.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); add(); } else if (e.key === "Backspace" && !pin.value && d.people.length) { d.people.pop(); ch(); draw(); } });
  pin.addEventListener("blur", add);
  draw();
  openPop(anchor, [h("div", { class: "mp" },
    h("label", { class: "mp-r" }, h("span", {}, "날짜"), date), h("label", { class: "mp-r" }, h("span", {}, "시간"), time), h("label", { class: "mp-r" }, h("span", {}, "유형"), type),
    h("div", { class: "mp-r col" }, h("span", {}, "참석자"), chips, pin))], "metapop");
}
function mBed(val, ph, label, fn, cls, ro) {
  const e = blockEd({ compact: true, ro, ph, label, text: val, onChange: (v) => { fn(v); schedMeeting(); if (M.dom && M.dom.state) M.dom.state.textContent = "편집 중…"; } });
  e.el.classList.add("ta", "mbed"); if (cls) e.el.classList.add(cls);
  return e;
}
// 면접: 이력서 글에서 경력 타임라인, 안건 제목에서 시간 배분 막대 (12/14)
function parseCareer(t) {
  const now = new Date(), nowM = now.getFullYear() * 12 + now.getMonth();
  const rows = []; let cur = null;
  for (const raw of String(t || "").replace(/\r/g, "").split("\n")) {
    const l = raw.trim(); if (!l) continue;
    const m = l.match(/^(?:\d+[.)]\s*)(.+?)\s*\((\d{4})\.(\d{1,2})\s*[~∼\-–]\s*(?:(\d{4})\.(\d{1,2})|현재|재직)/);
    if (m) {
      const a = +m[2] * 12 + (+m[3] - 1), b = m[4] ? +m[4] * 12 + +m[5] : nowM + 1; // 끝난 달까지 포함
      const nm = m[1].replace(/\(주\)|㈜/g, "").replace(/\([^)]*\)|（[^）]*）/g, " ").replace(/\s+/g, " ").trim();
      cur = { name: nm.split(" ")[0], role: nm.split(" ").slice(1).join(" "), a, b: Math.max(a + 1, b), cur: !m[4], nums: 0 };
      rows.push(cur); if (/[0-9][0-9,.]*\s*(%|%p|억|만|명|곳|배)/.test(l.slice(m[0].length))) cur.nums++; continue;
    }
    if (cur && /^[-•·]/.test(l) && /[0-9][0-9,.]*\s*(%|%p|억|만|명|곳|배)/.test(l)) cur.nums++;
  }
  return rows.sort((x, y) => x.a - y.a);
}
function careerViz(t) {
  const rows = parseCareer(t); if (rows.length < 2) return null;
  const lo = rows[0].a, hi = Math.max(...rows.map(r => r.b)), span = Math.max(12, hi - lo);
  const pct = (m) => ((m - lo) / span * 100).toFixed(2) + "%";
  const ym = (m) => `${Math.floor(m / 12)}.${String(m % 12 + 1).padStart(2, "0")}`;
  const dur = (n) => { const y = Math.floor(n / 12), mo = n % 12; return (y ? y + "년" : "") + (mo ? (y ? " " : "") + mo + "개월" : (y ? "" : "1개월 미만")); };
  const gaps = []; for (let i = 1; i < rows.length; i++) { const g = rows[i].a - rows[i - 1].b; if (g >= 3) gaps.push({ a: rows[i - 1].b, b: rows[i].a }); }
  const years = []; for (let y = Math.ceil(lo / 12); y * 12 <= hi; y += (span > 150 ? 2 : 1)) years.push(y);
  const lines = rows.map(r => { const n = r.b - r.a, short = n < 18;
    return h("div", { class: "cv-row" },
      h("div", { class: "cv-lab" }, h("b", {}, r.name), h("span", {}, r.role)),
      h("div", { class: "cv-track" },
        ...gaps.map(g => h("i", { class: "cv-gap", style: `left:${pct(g.a)};width:${pct(lo + g.b - g.a)}` })),
        h("div", { class: "cv-bar" + (short ? " short" : "") + (r.cur ? " cur" : ""), style: `left:${pct(r.a)};width:${pct(lo + n)}`, title: `${ym(r.a)} ~ ${r.cur ? "현재" : ym(r.b)}` },
          h("span", {}, dur(n)))),
      h("div", { class: "cv-num" + (r.nums ? "" : " zero") }, r.nums ? `숫자 ${r.nums}` : "숫자 없음"));
  });
  const axis = h("div", { class: "cv-row cv-axis" }, h("div", {}), h("div", { class: "cv-track" }, ...years.map(y => h("span", { style: `left:${pct(y * 12)}` }, String(y).slice(2) + "년"))), h("div", {}));
  const total = rows.reduce((s, r) => s + (r.b - r.a), 0), shortN = rows.filter(r => r.b - r.a < 18).length;
  const sum = h("div", { class: "cv-sum" },
    h("span", {}, h("b", {}, dur(total)), " 경력"), h("span", {}, h("b", {}, rows.length + "곳")), h("span", {}, "평균 ", h("b", {}, dur(Math.round(total / rows.length)))),
    shortN ? h("span", { class: "warn" }, "1년 반 미만 ", h("b", {}, shortN + "곳")) : null,
    gaps.length ? h("span", { class: "warn" }, "공백 ", h("b", {}, gaps.map(g => dur(g.b - g.a)).join(" · "))) : null);
  const leg = h("div", { class: "cv-leg" }, h("span", {}, h("i", { class: "l-bar" }), "재직"), h("span", {}, h("i", { class: "l-short" }), "1년 반 미만"), h("span", {}, h("i", { class: "l-gap" }), "3개월 이상 공백"), h("span", {}, "오른쪽: 성과 숫자(%·억·명) 적힌 줄 수"));
  return h("div", { class: "cv" }, sum, h("div", { class: "cv-grid" }, ...lines, axis), leg);
}
const IVPAL = ["#1f3f8f"];
// 면접 질문 줄: '**Q1. …**'(앱 형식)과 'Q1 …'(사전 준비 형식) 둘 다 읽음
function ivQ(l) { const m = String(l).match(/^\s*(\*\*)?Q(\d+)(?:[.)]\s*|\s+)(.+?)\s*$/); if (!m) return null; let t = m[3]; if (m[1]) { if (!/\*\*$/.test(t)) return null; t = t.replace(/\*\*$/, "").trim(); } return t ? { n: m[2], txt: t } : null; }
function ivSegs(d) {
  let k = 0; const out = [];
  arr(d.agenda).forEach((a, i) => { const m = str(a.title).match(/\((\d+)\s*분\)/); if (!m) return;
    const qs = []; for (const l of String(a.discuss || "").split("\n")) { const q = ivQ(l); if (q) qs.push(q.txt.replace(/[?？]\s*$/, "")); }
    out.push({ i, k, min: +m[1], color: IVPAL[k++ % IVPAL.length], t: str(a.title).replace(/\s*\(\d+\s*분\).*$/, "").replace(/^\d+\.\s*/, ""), tags: (str(a.title).match(/\[([①-⑩]+)\]/) || [])[1] || "", qs }); });
  return out;
}
const ivShort = (q) => { q = q.replace(/^(?:그럼|그러면|혹시|지금|여러 회사 중에)\s*/, ""); const parts = q.split(/[.!]\s+/); let t = parts[parts.length - 1] || q; if (t.length < 14 && parts.length > 1) t = parts.slice(-2).join(" "); return t.length > 48 ? t.slice(0, 46) + "…" : t; };
function ivFlow(d) {
  const segs = ivSegs(d); if (segs.length < 3) return null;
  const tot = segs.reduce((s, x) => s + x.min, 0), qn = segs.reduce((s, x) => s + x.qs.length, 0); let acc = 0;
  const go = (i) => { const b = $(`.agenda[data-i="${i}"]`, M.dom.form); if (b) b.scrollIntoView({ behavior: "smooth", block: "start" }); };
  const bar = h("div", { class: "ivf-bar" }, ...segs.map(x => { const st = acc; acc += x.min;
    return h("button", { type: "button", class: "ivf-seg", style: `flex:${x.min};background:${x.color}`, title: `${x.t} · ${x.min}분 (${st}~${acc}분)`, onclick: () => go(x.i) }, h("b", {}, x.min + "′")); }));
  acc = 0;
  const map = h("div", { class: "ivq-map" }, ...segs.map((x, n) => { const st = acc; acc += x.min;
    return h("div", { class: "ivq-col", style: `--c:${x.color}` },
      h("button", { type: "button", class: "ivq-h", onclick: () => go(x.i) }, h("span", { class: "ivq-no" }, n + 1), h("span", { class: "ivq-t" }, x.t), h("span", { class: "ivq-m" }, `${st}–${acc}분`)),
      x.qs.length ? h("ol", { class: "ivq-list" }, ...x.qs.map(q => h("li", { title: q }, ivShort(q)))) : h("p", { class: "ivq-empty" }, "말하기만"),
      x.tags ? h("div", { class: "ivq-tag" }, "평가 " + x.tags) : null); }));
  return h("div", { class: "msec ivflow" }, h("div", { class: "msec-h" }, `면접 흐름 · ${tot}분 · 질문 ${qn}개 (누르면 해당 대본으로 이동)`), bar, map);
}
// 서류 확인 포인트: '라벨: 내용' 줄을 판단 카드로
function ivDocViz(t) {
  const rows = []; const kind = (l) => /맞는 점|강점/.test(l) ? "ok" : /주장|확인할/.test(l) ? "claim" : /리더|조직/.test(l) ? "lead" : /경력|이력/.test(l) ? "path" : "risk";
  for (const raw of String(t || "").split("\n")) { const l = raw.replace(/^\s*[-•·]\s*/, "").replace(/\*\*/g, "").trim(); if (!l) continue;
    const m = l.match(/^([^:：]{2,12})[:：]\s*(.+)$/); const lab = m ? m[1] : "주의", body = m ? m[2] : l; const k = m ? kind(lab) : "risk";
    rows.push({ lab, k, items: k === "path" ? body.split(/\s*→\s*/) : body.split(/\s+\/\s+/) }); }
  if (rows.length < 2) return null;
  const order = { path: 0, ok: 1, claim: 2, lead: 3, risk: 4 }; rows.sort((x, y) => order[x.k] - order[y.k]);
  
  return h("table", { class: "ivg" }, h("colgroup", {}, h("col", { class: "g1" }), h("col", {})), h("tbody", {}, ...rows.map(r => h("tr", { class: "k-" + r.k },
    h("th", {}, r.lab === "주의" ? "리스크" : r.lab),
    h("td", {}, r.k === "path" ? h("span", {}, ...r.items.flatMap((x, j) => j ? [h("span", { class: "ivg-arr" }, " ← "), x] : [h("b", {}, x)])) : (r.items.length > 1 ? h("ul", {}, ...r.items.map(x => h("li", {}, x))) : r.items[0]))))));
}
// JD 한 장: 회사·포지션·KPI / 역할 구조 / 역량·조건 / 인재상 / 온보딩 / 동기부여
function jdViz(t) {
  const secs = parseJd(t); if (secs.length < 4) return null;
  const ORDER = [/회사/, /포지션/, /KPI/i, /역할/, /역량/, /필수|선호|자격/, /^잘 맞는/, /안 맞는|비선호/, /온보딩|입사 후/, /동기/];
  const rank = (x) => { const i = ORDER.findIndex(re => re.test(x.title)); return i < 0 ? 99 : i; };
  const lv = (it) => { const m = it.match(/^([^:：]{1,14})[:：]\s*(.+)$/); return m ? [h("b", { class: "ivg-l" }, m[1]), " " + m[2]] : [it]; };
  const body = (x) => { const k = rank(x);
    if (k <= 2) return [h("b", { class: k === 2 ? "red" : "" }, x.items[0]), x.items.length > 1 ? h("div", { class: "ivg-sub" }, x.items.slice(1).join(" · ")) : null];
    return [x.items.length > 1 ? h("ul", {}, ...x.items.map(i => h("li", {}, ...lv(i)))) : h("span", {}, ...lv(x.items[0]))]; };
  return h("table", { class: "ivg" }, h("colgroup", {}, h("col", { class: "g1" }), h("col", {})),
    h("tbody", {}, ...secs.slice().sort((p, q) => rank(p) - rank(q)).map(x => h("tr", { class: /안 맞는|비선호/.test(x.title) ? "k-risk" : "" }, h("th", {}, x.title), h("td", {}, ...body(x))))));
}
// 면접: 라운드HR 이력서·포트폴리오 열기 버튼, 확인할 부분 캡처 (12/14)
function ivOpenDoc() {
  const u = (M.data && M.data.roundUrl || "").trim();
  if (!/^https:\/\//.test(u)) { toast("먼저 라운드 지원자 링크를 넣어 주세요"); return; }
  const w = Math.min(900, Math.round(screen.availWidth * 0.45));
  const win = window.open(u, "ivdoc", `popup=yes,width=${w},height=${screen.availHeight},left=${screen.availWidth - w},top=0`);
  if (!win) window.open(u, "_blank", "noopener");
}
function ivDocBar(ro) {
  const d = M.data;
  const inp = h("input", { type: "url", class: "ivdoc-in", value: d.roundUrl || "", placeholder: "라운드HR 지원자 링크 붙여 넣기", "aria-label": "라운드HR 지원자 링크", disabled: ro,
    oninput: (e) => { d.roundUrl = e.target.value.trim(); schedMeeting(); } });
  return h("div", { class: "ivdoc" }, h("button", { type: "button", class: "ivdoc-b", onclick: ivOpenDoc, title: "옆 창으로 열립니다" }, "이력서·포트폴리오 열기"), inp);
}
let refIn = null;
async function ivAddRef(file) {
  if (!file || !db || !M.data) return;
  let r = await shrink(file, 1600, 0.78);
  if (r.data.length > 700000) r = await shrink(file, 1200, 0.7);
  if (r.data.length > 700000) { toast("이미지가 너무 커서 넣지 못했습니다"); return; }
  const pid = uidk() + uidk();
  await db.doc("photos/" + pid).set({ data: r.data, createdAt: Date.now(), by: uid || "" });
  PHOTO[pid] = r.data;
  const cap = (file.name || "").replace(/\.[a-z0-9]+$/i, "").replace(/^\d+[_\- ]*/, "").replace(/_/g, " ");
  M.data.refs = arr(M.data.refs); M.data.refs.push({ pid, cap: /^(image|screenshot|스크린샷)/i.test(cap) ? "" : cap });
  schedMeeting(); buildForm();
}
function ivZoom(src) {
  const ov = h("div", { class: "ivzoom", onclick: () => ov.remove() }, h("img", { src, alt: "확인할 부분 크게 보기" }));
  document.body.append(ov);
}
function ivRefsBox(ro) {
  const d = M.data; d.refs = arr(d.refs);
  if (!refIn) { refIn = h("input", { type: "file", accept: "image/*", multiple: true, class: "ivref-in", "aria-label": "확인할 부분 캡처 넣기", style: "position:absolute;width:1px;height:1px;opacity:0;pointer-events:none",
    onchange: async () => { const fs = [...refIn.files]; refIn.value = ""; for (const f of fs) await ivAddRef(f); } }); document.body.append(refIn); }
  const items = d.refs.map((r, k) => {
    const parts = String(r.cap || "").split("\n"); const title = parts[0] || ""; const note = parts.slice(1).join("\n");
    const save = (t, n) => { r.cap = n ? t + "\n" + n : t; schedMeeting(); };
    const img = h("img", { alt: title || "캡처", title: "눌러서 크게 보기", onclick: () => ivZoom(img.src) }); photoSrc({ src: "db:" + r.pid }, img);
    const ti = h("input", { type: "text", class: "ivref-t", value: title, placeholder: "어디를 볼지 (제목)", "aria-label": "캡처 제목", disabled: ro, oninput: (e) => save(e.target.value, no.value) });
    const no = h("textarea", { class: "ivref-n", rows: 2, placeholder: "확인할 점 · 물어볼 것", "aria-label": "확인할 점", disabled: ro, oninput: (e) => { e.target.style.height = "auto"; e.target.style.height = e.target.scrollHeight + "px"; save(ti.value, e.target.value); } });
    no.value = note; requestAnimationFrame(() => { no.style.height = "auto"; no.style.height = no.scrollHeight + "px"; });
    return h("figure", { class: "ivref" },
      h("figcaption", {}, h("span", { class: "ivref-no" }, String(k + 1)), h("div", { class: "ivref-tx" }, ti, no),
        ro ? null : h("button", { type: "button", class: "x", "aria-label": "캡처 삭제", onclick: () => { d.refs.splice(k, 1); db && db.doc("photos/" + r.pid).delete().catch(() => {}); schedMeeting(); buildForm(); } }, "×")),
      h("div", { class: "ivref-im" }, img));
  });
  const add = ro ? null : h("button", { type: "button", class: "addrow small", onclick: () => refIn.click() }, "캡처 넣기");
  return h("div", { class: "msec ivrefs" }, h("div", { class: "msec-h" }, `이력서·포트폴리오에서 확인할 부분${d.refs.length ? ` (${d.refs.length})` : ""}`),
    d.refs.length ? h("div", { class: "ivref-grid" }, ...items) : h("p", { class: "iv-e" }, "확인할 부분을 캡처해 넣어 두면 면접 중에 바로 볼 수 있습니다 · 이미지는 AI 정리에 쓰지 않습니다"), d.refs.length ? h("p", { class: "iv-e" }, "노란 음영 = 면접에서 확인할 곳 · 이미지를 누르면 크게 보입니다 · 이미지는 AI 정리에 쓰지 않습니다") : null, add);
}
// 면접 대본 읽기 화면: 질문마다 답변 메모, 영역 끝에 추가 질문 (12/14)
const ivInl = (t) => { const out = []; String(t).replace(/==/g, "").split(/(\*\*[^*]+\*\*|\*[^*]+\*)/).forEach(x => { if (!x) return; if (/^\*\*.+\*\*$/.test(x)) out.push(h("b", {}, x.slice(2, -2))); else if (/^\*.+\*$/.test(x)) out.push(h("i", {}, x.slice(1, -1))); else out.push(x); }); return out; };
const ivGrow = (el) => { el.style.height = "auto"; el.style.height = el.scrollHeight + 2 + "px"; };
// 메모 칸 자동 기호 (노션식): "- "→"• ", "->"→"→", "[] "→"☐ ", 목록에서 Enter면 다음 기호, 빈 기호 줄에서 Enter면 목록 끝 (12/14)
const IV_AUTO = [[/(^|\n)([ \t]*)[-*] $/, "$1$2• "], [/(^|\n)([ \t]*)\[\s?\] $/, "$1$2☐ "], [/(^|\n)([ \t]*)\[[xX]\] $/, "$1$2☑ "], [/->$/, "→"], [/<-$/, "←"], [/=>$/, "⇒"], [/(^|\n)([ \t]*)> $/, "$1$2▸ "], [/\(v\)$/, "✓"]];
function ivAuto(ta, after) {
  ta.addEventListener("input", (e) => {
    if (e.isComposing || ta.selectionStart !== ta.selectionEnd) return;
    const pos = ta.selectionStart, head = ta.value.slice(0, pos);
    for (const [re, rep] of IV_AUTO) { if (re.test(head)) { const nh = head.replace(re, rep); ta.value = nh + ta.value.slice(pos); ta.setSelectionRange(nh.length, nh.length); after(); return; } }
  });
  ta.addEventListener("keydown", (e) => {
    if (e.isComposing) return;
    const pos = ta.selectionStart, v = ta.value, ls = v.lastIndexOf("\n", pos - 1) + 1, line = v.slice(ls, pos);
    if (e.key === "Tab" && /^\s*(•|☐|☑|▸|\d+\.)\s/.test(line)) { e.preventDefault(); const ins = e.shiftKey ? null : "  "; if (ins) { ta.value = v.slice(0, ls) + ins + v.slice(ls); ta.setSelectionRange(pos + 2, pos + 2); } else if (/^ {2}/.test(line)) { ta.value = v.slice(0, ls) + v.slice(ls + 2); ta.setSelectionRange(pos - 2, pos - 2); } after(); return; }
    if (e.key !== "Enter" || e.shiftKey) return;
    const m = line.match(/^(\s*)(•|☐|☑|▸|(\d+)\.)\s(.*)$/); if (!m) return;
    e.preventDefault();
    if (!m[4].trim()) { ta.value = v.slice(0, ls) + v.slice(pos); ta.setSelectionRange(ls, ls); after(); return; }
    const nx = m[3] ? (+m[3] + 1) + "." : (m[2] === "☑" ? "☐" : m[2]), ins = "\n" + m[1] + nx + " ";
    ta.value = v.slice(0, pos) + ins + v.slice(pos); ta.setSelectionRange(pos + ins.length, pos + ins.length); after();
  });
  // ☐/☑ 누르면 토글
  ta.addEventListener("click", () => { const pos = ta.selectionStart, v = ta.value, ch = v[pos] === "☐" || v[pos] === "☑" ? pos : (v[pos - 1] === "☐" || v[pos - 1] === "☑" ? pos - 1 : -1);
    if (ch < 0) return; const ls = v.lastIndexOf("\n", ch - 1) + 1; if (!/^\s*$/.test(v.slice(ls, ch))) return;
    ta.value = v.slice(0, ch) + (v[ch] === "☐" ? "☑" : "☐") + v.slice(ch + 1); ta.setSelectionRange(pos, pos); after(); });
}
function ivMemo(val, ph, label, fn, ro, cls) {
  const ta = h("textarea", { class: "ivs-memo " + (cls || ""), rows: 1, placeholder: ph, "aria-label": label, disabled: ro, oninput: (e) => { ivGrow(e.target); fn(e.target.value); schedMeeting(); if (M.dom.state) M.dom.state.textContent = "편집 중…"; } });
  ta.value = val || ""; requestAnimationFrame(() => ivGrow(ta));
  if (!ro) ivAuto(ta, () => { ivGrow(ta); fn(ta.value); schedMeeting(); });
  return ta;
}
// 면접 중 즉석 추가 질문: 영역마다 질문 줄을 더하고 줄마다 답변 메모 (12/14)
function ivAddXq(a, q) { a.xq = arr(a.xq); a.xq.push({ q: q || "", m: "" }); schedMeeting(); }
function ivXqRows(a, ro) {
  a.xq = arr(a.xq);
  const rows = a.xq.map((x, k) => h("tr", { class: "ivt-x" + (x.m.trim() ? " has" : "") },
    h("td", { class: "ivt-n" }, "추가" + (a.xq.length > 1 ? k + 1 : "")),
    h("td", { class: "ivt-qc" }, h("textarea", { class: "ivs-memo ivx-q", rows: 1, placeholder: "추가 질문 입력", "aria-label": "추가 질문", disabled: ro, oninput: (e) => { ivGrow(e.target); x.q = e.target.value; schedMeeting(); } }, x.q),
      ro ? null : h("button", { type: "button", class: "ivx-del", "aria-label": "추가 질문 삭제", onclick: () => { a.xq.splice(k, 1); schedMeeting(); buildForm(); } }, "삭제")),
    h("td", { class: "ivt-m" }, ivMemo(x.m, "답변 메모", "추가 질문 답변 메모", v => { x.m = v; }, ro, "x"))));
  if ((a.extra || "").trim()) rows.push(h("tr", { class: "ivt-x" }, h("td", { class: "ivt-n" }, "메모"), h("td", { class: "ivt-qc" }, h("div", { class: "ivs-qt" }, "추가로 물어본 것 (이전 메모)")),
    h("td", { class: "ivt-m" }, ivMemo(a.extra, "", "추가 질문 메모", v => { a.extra = v; }, ro, "x"))));
  if (!ro) rows.push(h("tr", { class: "ivt-add" }, h("td", { colspan: 3 }, h("button", { type: "button", class: "ivx-add", onclick: () => { ivAddXq(a, ""); const i = M.data.agenda.indexOf(a); buildForm(`.agenda[data-i="${i}"] tr.ivt-x:last-of-type .ivx-q`); } }, "＋ 추가 질문"))));
  return rows;
}
function ivScript(a, ro) {
  a.ans = (a.ans && typeof a.ans === "object") ? a.ans : {};
  const out = []; let q = null;
  for (const raw of String(a.discuss || "").replace(/\r/g, "").split("\n")) {
    if (!raw.trim()) continue;
    const ind = /^\s{2,}/.test(raw), l = raw.trim();
    const qm = ivQ(l);
    if (qm) { const txt = qm.txt, k = lvKey(txt);
      q = { n: qm.n, txt, k, subs: [] }; out.push(q); continue; }
    if (q && (ind || /^[-•└]\s/.test(l)) && !/^>/.test(l)) { q.subs.push(l.replace(/^[-•·└]\s*/, "")); continue; }
    if (!q && ind) { out.push({ note: l.replace(/^[-•·└]\s*/, "").replace(/^\*\(?|\)?\*$/g, "") }); continue; }
    q = null; out.push({ say: l.replace(/^>\s?/, "").replace(/^말하기\s*[:：]\s*/, ""), quote: /^>/.test(l) });
  }
  const qn = out.filter(x => x.txt).length; if (!qn) return null;
  const rows = out.map(x => {
    if (x.note != null) return h("tr", { class: "ivt-note" }, h("td", { class: "ivt-n" }, "참고"), h("td", { colspan: 2 }, x.note));
    if (x.say != null) return h("tr", { class: "ivt-say" }, h("td", { class: "ivt-n" }, "말하기"), h("td", { colspan: 2 }, ...ivInl(x.say)));
    const subs = x.subs.map(sl => { const hint = sl.match(/^\*?\s*(들을 것|볼 신호)\s*[:：]\s*(.+?)\*?$/);
      if (hint) { const parts = hint[2].split(/\s+\/\s+/), sig = parts.map(p => { const g = /🟢/.test(p), r = /🔴/.test(p); return { g, r, t: p.replace(/🟢|🔴/g, "").trim() }; });
        if (sig.some(x => x.g || x.r)) return h("div", { class: "ivs-hints" }, ...sig.map(x => h("div", { class: "ivs-hint " + (x.r ? "bad" : x.g ? "good" : "") }, h("span", {}, x.r ? "주의" : x.g ? "좋은 신호" : "들을 것"), h("span", {}, ...ivInl(x.t)))));
        return h("div", { class: "ivs-hint" }, h("span", {}, "들을 것"), h("span", {}, ...ivInl(hint[2].replace(/🟢|🔴/g, "")))); }
      const lm = sl.match(/^([^:：]{1,6})[:：]\s*(.+)$/);
      return h("div", { class: "ivs-sub" }, h("span", { class: "ivs-sl" }, lm ? lm[1] : "↳"), h("span", {}, ...ivInl(lm ? lm[2] : sl))); });
    const tr = h("tr", { class: "ivt-q" + (a.ans[x.k] ? " has" : "") },
      h("td", { class: "ivt-n" }, h("span", { class: "ivs-qn" }, "Q" + x.n)),
      h("td", { class: "ivt-qc" }, h("div", { class: "ivs-qt" }, ...ivInl(x.txt)), subs.length ? h("div", { class: "ivs-subs" }, ...subs) : null),
      h("td", { class: "ivt-m" }, ivMemo(a.ans[x.k], "답변 메모 · - 누르면 •, -> 누르면 →", `Q${x.n} 답변 메모`, v => { if (v.trim()) a.ans[x.k] = v; else delete a.ans[x.k]; tr.classList.toggle("has", !!v.trim()); }, ro)));
    return tr;
  });
  return h("table", { class: "ivt" },
    h("colgroup", {}, h("col", { class: "c1" }), h("col", { class: "c2" }), h("col", { class: "c3" })),
    h("thead", {}, h("tr", {}, h("th", {}, "#"), h("th", {}, "질문 · 꼬리 질문"), h("th", {}, "답변 메모"))),
    h("tbody", {}, ...rows, ...ivXqRows(a, ro)));
}
function agendaBlock(a, i, ro) {
  const d = M.data;
  const set = (fn) => (e) => { fn(e.target.value); schedMeeting(); if (M.dom.state) M.dom.state.textContent = "편집 중…"; };
  const ta = (val, ph, label, fn, cls = "") => mBed(val, ph, label, fn, cls, ro).el;
  const todos = a.todos.map((t, k) => h("div", { class: "trow2" + (t.done ? " done" : "") },
    h("button", { type: "button", class: "chk" + (t.done ? " on" : ""), "aria-label": "완료", disabled: ro, onclick: () => { t.done = !t.done; schedMeeting(); buildForm(); } }),
    h("input", { type: "text", class: "tt2", value: t.t, placeholder: "할 일", "aria-label": "할 일", disabled: ro, oninput: set(v => t.t = v) }),
    h("div", { class: "tmeta" }, h("input", { type: "text", class: "tc", value: t.owner, placeholder: "담당", "aria-label": "담당", disabled: ro, oninput: set(v => t.owner = v) }), h("span", { class: "tsep" }, "·"),
      h("input", { type: "text", class: "tc", value: t.due, placeholder: "기한", "aria-label": "기한", disabled: ro, oninput: set(v => t.due = v) })),
    h("button", { type: "button", class: "x", "aria-label": "할 일 삭제", disabled: ro, onclick: () => { a.todos.splice(k, 1); schedMeeting(); buildForm(); } }, "×")));
  const seg = isInterview(d) ? ivSegs(d).find(x => x.i === i) : null;
  const docV = isInterview(d) && /서류 확인/.test(str(a.title)) ? ivDocViz(a.discuss) : null;
  const scV = seg ? ivScript(a, ro) : null;
  const block = h("div", { class: "agenda" + (seg ? " iv-seg" : "") + (docV ? " iv-docb" : ""), "data-i": i, style: seg ? `--c:${seg.color}` : null },
    h("div", { class: "ah" }, h("span", { class: "n" }, i + 1),
      h("input", { type: "text", class: "a-title", value: a.title, placeholder: "안건 제목", "aria-label": `${i + 1}번 안건 제목`, disabled: ro, oninput: set(v => a.title = v) }),
      d.agenda.length > 1 && !ro ? h("button", { type: "button", class: "x", "aria-label": "안건 삭제", title: "안건 삭제", onclick: (e) => {
        const b = e.currentTarget; if (b.dataset.arm !== "1" && (a.title || a.discuss || a.decision || a.todos.length)) { b.dataset.arm = "1"; b.textContent = "삭제?"; setTimeout(() => { b.dataset.arm = ""; b.textContent = "×"; }, 3000); return; }
        d.agenda.splice(i, 1); M.sel = 0; schedMeeting(); buildForm(); } }, "×") : null),
    seg ? h("div", { class: "iv-pill" }, h("span", {}, seg.min + "분"), seg.qs.length ? h("span", {}, "질문 " + seg.qs.length) : null, seg.tags ? h("span", {}, "평가 " + seg.tags) : null) : null,
    docV,
    h("div", { class: "lab" },
      docV ? h("details", { class: "ivraw" }, h("summary", {}, "원문 보기·고치기"), ta(a.discuss, "논의 내용", "논의", v => a.discuss = v, "disc"))
        : (scV ? h("div", {}, scV, h("details", { class: "ivraw" }, h("summary", {}, "대본 고치기"), ta(a.discuss, "논의 내용", "논의", v => a.discuss = v, "disc"))) : ta(a.discuss, "논의 내용", "논의", v => a.discuss = v, "disc")),
      h("b", {}, "결정"), ta(a.decision, "비워 두면 정리할 때 채웁니다", "결정", v => a.decision = v, "dec"),
      a.todos.length ? h("b", {}, "할 일") : null, h("div", { class: "todos" }, ...todos, h("button", { type: "button", class: "addrow small", disabled: ro, onclick: () => { a.todos.push({ t: "", owner: "", due: "", done: false }); schedMeeting(); buildForm(`.agenda[data-i="${i}"] .trow2:last-of-type .tt2`); } }, "할 일 추가"))));
  block.addEventListener("focusin", () => { M.sel = i; markSel(); });
  if (M.sel === i) block.classList.add("cur");
  return block;
}
function markSel() { $$(".agenda", M.dom.form).forEach(b => b.classList.toggle("cur", +b.dataset.i === M.sel)); const s = $(".tp-target", M.dom.panel); if (s) s.value = String(M.sel); }
function meetingMenu(anchor) {
  const m = S.meetings.find(x => x.id === M.id);
  openPop(anchor, [
    m && m.report ? h("button", { type: "button", onclick: () => { closePop(); copyReport(m); } }, "정리본 복사") : null,
    h("button", { type: "button", onclick: () => { closePop(); copyText(meetingDigest(false)); } }, "회의록 글로 복사"),
    m && canWrite ? h("button", { type: "button", class: "danger", onclick: (e) => delNote(e.currentTarget, m) }, "회의 삭제") : null], "menu");
}
function meetingDigest(withTx = true) {
  const d = M.data, L = [`제목: ${d.title || "(없음)"}`, `일시: ${fmtDate(d.date)} ${d.time || ""}`.trim(), `유형: ${d.mtype}`, `참석자: ${d.people.join(", ") || "(기재 없음)"}`];
  if (isInterview(d)) { L.push("", "JD:", (d.jd || "").trim() || "(첨부 없음)", "", "이력서:", (d.resume || "").trim() || "(첨부 없음)");
    const ck = new Set((d.live && d.live.checked) || []), its = liveItems(d).flatMap(g => g.items);
    if (withTx && ck.size && its.length) L.push("", "면접관 실시간 체크(면접 중 직접 체크한 '다룬 질문' — asked 판단 참고, 대본 근거가 우선):", ...its.map(i => (ck.has(i.k) ? "[x] " : "[ ] ") + i.t)); }
  d.agenda.forEach((a, i) => {
    if (!a.title && !a.discuss && !a.decision && !a.todos.length) return;
    L.push("", `안건 ${i + 1}. ${a.title || "(제목 없음)"}`);
    if (a.discuss.trim()) L.push("논의:", a.discuss.trim());
    const am = a.ans && Object.keys(a.ans).length ? String(a.discuss || "").split("\n").map(l => { const q = ivQ(l); return q && [0, q.n, q.txt]; }).filter(Boolean).filter(m => a.ans[lvKey(m[2])]) : [];
    if (am.length) L.push("면접관 답변 메모(면접 중 직접 적음 — 대본과 함께 근거로 사용):", ...am.map(m => `Q${m[1]}. ${m[2]} → ${a.ans[lvKey(m[2])].trim()}`));
    const xq = arr(a.xq).filter(x => x.q.trim() || x.m.trim());
    if (xq.length) L.push("면접관이 즉석에서 더 물어본 질문(대본에 없음 — 답변 메모와 함께 근거로 사용):", ...xq.map(x => `추가 Q. ${x.q.trim() || "(질문 미기재)"} → ${x.m.trim() || "(메모 없음)"}`));
    if ((a.extra || "").trim()) L.push("면접관이 추가로 물어본 것:", a.extra.trim());
    if (a.decision.trim()) L.push("결정: " + a.decision.trim());
    a.todos.filter(t => t.t.trim()).forEach(t => L.push(`할 일: ${t.t.trim()} (담당 ${t.owner || "미정"}, 기한 ${t.due || "미정"})${t.done ? " [완료]" : ""}`));
  });
  if (d.memo.trim()) L.push("", "기타 메모:", d.memo.trim());
  if (withTx && M.tx.trim()) L.push("", "녹음 대본:", M.tx.trim());
  return L.join("\n");
}

/* 실시간 받아쓰기 (PC 크롬·Claude 데스크톱 앱) */
const LV = { on: false, stopping: false, mid: null, t0: 0, who: "", partial: "", timer: 0, save: 0, bound: false, denied: false, src: "" };
const clock = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)), hh = Math.floor(s / 3600), mm = Math.floor(s / 60) % 60, ss = s % 60; return (hh ? hh + ":" + pad2(mm) : pad2(mm)) + ":" + pad2(ss); };
const liveHere = () => LV.on && M.id && LV.mid === M.id;
function liveAppend(lines) {
  if (!lines.length) return;
  if (M.id === LV.mid) {
    for (const line of lines) M.tx = M.tx.trim() ? M.tx.replace(/\s*$/, "\n") + line : line;
    clearTimeout(LV.save); LV.save = setTimeout(flushTx, 2500);
    drawPanel(); patchMeeting(S.meetings.find(x => x.id === M.id)); return;
  }
  let t = S.tx[LV.mid] || "";
  for (const line of lines) t = t.trim() ? t.replace(/\s*$/, "\n") + line : line;
  S.tx[LV.mid] = t;
  clearTimeout(LV.save); LV.save = setTimeout(flushLive, 2500);
}
// 녹음 중인 회의를 보고 있지 않을 때 그 회의의 자막을 저장
async function flushLive() {
  const id = LV.mid; if (!id || !db || !canWrite) return;
  if (M.id === id) return flushTx();
  const t = S.tx[id] || ""; if (t === LV.savedAway) return;
  try {
    await db.doc("transcripts/" + id).set({ text: t.slice(0, MAX_TX), truncated: t.length > MAX_TX });
    const patch = { hasTranscript: !!t.trim(), txStatus: t.trim() ? "done" : "none", updatedAt: Date.now(), fresh: false };
    await db.doc("meetings/" + id).update(patch); LV.savedAway = t;
    const m = S.meetings.find(x => x.id === id); if (m) Object.assign(m, patch);
  } catch { toast("녹음 중인 회의의 자막을 저장하지 못했습니다"); }
}
// 다른 화면에 있을 때 아래쪽에 '녹음 중 · 돌아가기' 막대
function livePill() {
  let el = document.getElementById("livepill");
  if (!(LV.on && M.id !== LV.mid)) { if (el) el.remove(); return; }
  if (!el) { el = h("button", { id: "livepill", type: "button", class: "livepill", onclick: () => go("note", LV.mid) }); document.body.append(el); }
  const lm = S.meetings.find(x => x.id === LV.mid);
  el.textContent = `● ${LV.paused ? "일시정지" : "녹음 중"} ${clock(Date.now() - LV.t0)} · ${((lm && lm.title) || "회의").slice(0, 24)} — 돌아가기`;
}
// 점검용(자동 시험): 화면 이동·상태 읽기
window.__MN = { go: (...a) => go(...a), get M() { return M; }, get S() { return S; }, get LV() { return LV; } };
function bindDict() {
  if (LV.bound || !dict) return; LV.bound = true;
  dict.onPartial(({ text }) => { if (!LV.on) return; LV.partial = text || ""; const el = $(".lv-partial"); if (el) el.textContent = LV.partial; });
  dict.onFinal(({ text }) => {
    const t = String(text || "").trim(); LV.partial = ""; const el = $(".lv-partial"); if (el) el.textContent = "";
    if (!LV.on || !t) return;
    liveAppend([`[${clock(Date.now() - LV.t0)}] ${LV.who || "발언"}: ${t}`]);
  });
  dict.onState(({ state, reason }) => { if (state === "idle" && LV.on && !LV.stopping) endLive(reason); });
}
function togglePause() {
  if (!LV.on || LV.src !== "dict" || !dict || !dict.pause) return;
  if (LV.paused) { if (dict.resume()) { LV.t0 += Date.now() - LV.pAt; LV.paused = false; toast("녹음을 이어서 합니다", 2000); } }
  else if (dict.pause()) { LV.paused = true; LV.pAt = Date.now(); LV.partial = ""; toast("일시정지했습니다. 이 동안은 녹음되지 않습니다", 3000); }
  micState(); drawPanel();
}
function micState() {
  const b = M.dom && M.dom.micB; if (!b) return;
  const on = liveHere() && LV.src !== "rec";
  const pb = M.dom.pauseB;
  if (pb) { pb.hidden = !on; pb.textContent = LV.paused ? "이어서 녹음" : "일시정지"; pb.setAttribute("aria-label", pb.textContent); pb.classList.toggle("on", !!LV.paused); }
  b.classList.toggle("paused", on && !!LV.paused);
  b.classList.toggle("on", on); b.classList.toggle("live", on);
  b.setAttribute("aria-label", on ? "녹음 끝내기" : "녹음 시작"); b.title = on ? "누르면 녹음을 끝내고 드라이브에 올립니다" : "녹음하면서 자막을 대본 칸에 적습니다";
}
function toggleDictation() {
  if (LV.on && LV.src === "rec") { toast("녹음 화면에서 자막을 받는 중입니다"); return; }
  if (LV.on && M.id !== LV.mid) { const lm = S.meetings.find(x => x.id === LV.mid); toast(`‘${(lm && lm.title) || "다른 회의"}’를 녹음 중입니다. 그 회의로 이동합니다`, 3000); go("note", LV.mid); return; }
  if (LV.on) { stopDictation(); return; }
  if (!dict || !canWrite || !M.id) return;
  if (LV.denied) { toast("마이크 사용을 허용하지 않아 받아쓸 수 없습니다. 페이지를 새로 열면 다시 물어봅니다", 4000); return; }
  bindDict();
  window.MN_META = { title: (M.data.title || "").trim() || "회의", date: M.data.date || todayStr(), time: M.data.time || "", mid: M.id };
  let p;
  try { p = dict.start(); } catch (e) { p = Promise.reject(e); }
  LV.on = true; LV.stopping = false; LV.paused = false; LV.mid = M.id; LV.t0 = Date.now(); LV.partial = ""; LV.src = "dict"; TX.auto = null;
  if (M.tx.trim()) { const d = new Date(); M.tx = M.tx.replace(/\s*$/, "\n") + `— 녹음 ${d.getHours()}시 ${d.getMinutes()}분 시작 —`; }
  M.txEdit = false; M.panel = true;
  if (RS.mid !== M.id) { RS.mid = M.id; RS.text = ""; RS.len = 0; RS.at = 0; RS.st = ""; }
  clearInterval(RS.timer); RS.timer = setInterval(recSumTick, 10000);
  clearInterval(LV.timer); LV.timer = setInterval(() => { livePill(); if (LV.paused) return; const el = $(".lv-time"); if (el) el.textContent = clock(Date.now() - LV.t0); }, 1000);
  drawPanel(); patchMeeting(S.meetings.find(x => x.id === M.id)); micState();
  Promise.resolve(p).catch((e) => {
    const code = e && e.code;
    if (code === "not_granted") LV.denied = true;
    endLive("error", code === "not_granted" ? "마이크 사용을 허용하지 않아 받아쓸 수 없습니다" : code === "dismissed" ? "마이크 허용 창을 닫았습니다. 다시 누르면 다시 물어봅니다" : "받아쓰기를 시작하지 못했습니다");
  });
}
async function stopDictation(quiet) {
  if (!LV.on || LV.stopping) return;
  if (!quiet && window.MNW && MNW.aiConnect && MNW.aiTokOk && !MNW.aiTokOk()) MNW.aiConnect();
  LV.stopping = true; micState();
  try { if (quiet) dict.stop().catch(() => {}); else await dict.stop(); } catch {}
  endLive(quiet ? "left" : "stopped");
}
function endLive(reason, msg) {
  if (!LV.on) return;
  LV.on = false; LV.stopping = false; LV.partial = ""; clearInterval(LV.timer); clearInterval(RS.timer);
  if (RS.on && sample && reason !== "left" && reason !== "error" && M.id === LV.mid) setTimeout(() => recSummarize(), 3000);
  M.tx = M.tx.replace(/\n?— (?:받아쓰기|녹음) \d+시 \d+분 시작 —\s*$/, "");
  if (LV.mid && M.id !== LV.mid && LV.mid in S.tx) { S.tx[LV.mid] = S.tx[LV.mid].replace(/\n?— (?:받아쓰기|녹음) \d+시 \d+분 시작 —\s*$/, ""); clearTimeout(LV.save); flushLive(); }
  livePill();
  if (M.id === LV.mid) { clearTimeout(LV.save); flushTx(); drawPanel(); patchMeeting(S.meetings.find(x => x.id === M.id)); micState(); }
  if (reason === "left") return;
  if (LV.src === "rec") { toast(msg || "녹음이 끝났습니다. 자막을 대본 칸에 저장했습니다. 정식 대본이 오면 ‘고치기’로 바꿔 넣으세요", 4500); return; }
  if (!msg && reason === "stopped") { toast("녹음을 마쳤습니다. 드라이브에 올린 뒤 대본 칸의 ‘정식 대본 만들기’로 화자별 대본을 만들 수 있습니다", 5000); return; }
  toast(msg || (reason === "hidden" ? "화면을 벗어나 녹음이 멈췄습니다" : "녹음을 마쳤습니다. 자막은 대본 칸에 저장했고, 녹음 파일은 구글 드라이브에 올립니다"), 4000);
}
/* 녹음 페이지(다른 탭)에서 오는 실시간 자막 → 이 회의의 대본 칸에 바로 적기 */
const REC_ORIGIN = "https://kevin-jsnam.github.io";
const RS = { mid: null, text: "", at: 0, len: 0, busy: false, on: false, timer: 0, st: "" };
try { RS.on = localStorage.getItem("mn.recsum") === "1"; } catch (e) {}
function recLiveStart(ms) {
  if (!M.id || !canWrite || LV.on) return false;
  LV.on = true; LV.stopping = false; LV.mid = M.id; LV.t0 = Date.now() - (ms || 0); LV.partial = ""; LV.src = "rec";
  if (M.tx.trim()) { const d = new Date(); M.tx = M.tx.replace(/\s*$/, "\n") + `— 녹음 ${d.getHours()}시 ${d.getMinutes()}분 시작 —`; }
  if (RS.mid !== M.id) { RS.mid = M.id; RS.text = ""; RS.len = 0; RS.at = 0; RS.st = ""; }
  M.txEdit = false; M.panel = true;
  clearInterval(LV.timer); LV.timer = setInterval(() => { livePill(); if (LV.paused) return; const el = $(".lv-time"); if (el) el.textContent = clock(Date.now() - LV.t0); }, 1000);
  clearInterval(RS.timer); RS.timer = setInterval(recSumTick, 10000);
  drawPanel(); patchMeeting(S.meetings.find(x => x.id === M.id)); micState();
  return true;
}
window.addEventListener("message", (e) => {
  if (e.origin !== REC_ORIGIN) return;
  const m = e.data || {};
  if (m.type === "rec-live") {
    if (!LV.on) { if (!recLiveStart(m.ms)) return; }
    if (LV.src !== "rec") return;
    if (typeof m.partial === "string") { LV.partial = m.partial; const el = $(".lv-partial"); if (el) el.textContent = LV.partial; }
    const ls = Array.isArray(m.lines) ? m.lines : [];
    if (!ls.length) return;
    liveAppend(ls.map((l) => String(l && l.text || "").trim().slice(0, 2000)).filter(Boolean).map((t, i) => `[${clock(+(ls[i] && ls[i].ms) || 0)}] ${LV.who || "발언"}: ${t}`));
  } else if (m.type === "rec-end") {
    if (LV.on && LV.src === "rec") { clearInterval(RS.timer); endLive("stopped"); if (RS.on) recSummarize(); }
  }
});
function recSumTick() {
  if (!RS.on || !LV.on || M.id !== LV.mid) return;
  if (M.tx.length - RS.len >= 300 && Date.now() - RS.at > 180000) recSummarize();
}
async function recSummarize() {
  if (!sample || RS.busy || !M.id) return;
  const tx = M.tx.trim(); if (!tx) { RS.st = "아직 자막이 없습니다"; drawPanel(); return; }
  RS.busy = true; RS.at = Date.now(); const len = M.tx.length, mid = M.id; RS.st = "요약 중…"; drawPanel();
  const prompt = `너는 회의 기록 담당자다. 아래는 진행 중인 회의의 음성 인식 자막이다. 오타와 끊김이 있고, 화자 이름은 정확하지 않을 수 있다.
지금까지의 내용을 한국어로 짧게 정리하라. 자막에 없는 내용은 추측하지 않는다. 마크다운 기호(굵게, #)는 쓰지 않는다.
형식 (해당 없는 항목은 통째로 생략):
■ 지금 논의 중
한 줄
■ 주요 내용
• 최대 5개, 한 줄씩
■ 결정
•
■ 할 일
• 내용 (담당자가 언급되면 함께)
■ 확인 필요
•

회의 제목: ${M.data.title || "회의"}
참석자: ${M.data.people.filter(Boolean).join(", ") || "미정"}
자막:
${tx.slice(-40000)}`;
  try {
    const r = await sample(prompt, { modelTier: "quick" });
    if (M.id === mid && r && r.text) { RS.mid = mid; RS.text = r.text.trim(); RS.len = len; const d = new Date(); RS.st = `${pad2(d.getHours())}:${pad2(d.getMinutes())} 기준`; }
  } catch (e) {
    const c = e && e.code;
    RS.st = c === "not_granted" ? "AI(Gemini)를 쓸 수 없어 요약을 끕니다. 결제 연결·AI 설정을 확인해 주세요" : c === "rate_limited" ? "요청이 많아 잠시 뒤 다시 요약합니다" : "요약하지 못했습니다";
    if (c === "not_granted") RS.on = false;
  } finally { RS.busy = false; drawPanel(); }
}
function rsBody(t) {
  const box = h("div", { class: "rs-body" }); let ul = null;
  for (const raw of String(t).split("\n")) {
    const l = raw.trim(); if (!l) continue;
    if (/^■/.test(l)) { ul = null; box.append(h("div", { class: "rs-h" }, l.replace(/^■\s*/, ""))); }
    else if (/^[•\-·*]/.test(l)) { if (!ul) { ul = h("ul"); box.append(ul); } const x = l.replace(/^[•\-·*]\s*/, ""); if (x) ul.append(h("li", {}, x)); }
    else { ul = null; box.append(h("p", {}, l)); }
  }
  return box;
}
function sumBox() {
  if (!M.id) return null;
  const mine = RS.mid === M.id, live = liveHere();
  if (!live && !(mine && RS.text)) return null;
  const acts = h("div", { class: "rs-acts" },
    sample && !RS.on ? h("button", { type: "button", class: "lnk", onclick: () => { RS.on = true; try { localStorage.setItem("mn.recsum", "1"); } catch (e) {} recSummarize(); } }, "요약 켜기") : null,
    sample && RS.on ? h("button", { type: "button", class: "lnk", disabled: RS.busy, onclick: () => recSummarize() }, "지금 요약") : null,
    mine && RS.text && canWrite ? h("button", { type: "button", class: "lnk", onclick: () => { M.data.memo = (M.data.memo.trim() ? M.data.memo.replace(/\s*$/, "\n\n") : "") + RS.text; schedMeeting(); buildForm(); toast("요약을 메모에 넣었습니다"); } }, "메모에 넣기") : null);
  const body = mine && RS.text ? rsBody(RS.text)
    : h("p", { class: "hint", style: "margin:0" }, !sample ? "AI(Gemini)가 꺼져 있어 요약은 쉽니다. 계정 메뉴에서 켤 수 있습니다" : RS.on ? "자막이 쌓이면 1분마다 요약합니다" : "‘요약 켜기’를 누르면 1분마다 회의 내용을 요약합니다");
  return h("div", { class: "card lv rs" }, h("div", { class: "k" }, h("span", {}, "실시간 요약"), h("span", { class: "rs-st" }, mine ? RS.st : "")), body, acts.childNodes.length ? acts : null);
}
function liveBar() {
  if (!liveHere()) return null;
  const names = ["발언", ...M.data.people.filter(Boolean)];
  return h("div", { class: "card lv" }, h("div", { class: "k" }, h("span", {}, "말하는 사람"), h("span", { class: "lv-time" }, clock(Date.now() - LV.t0))),
    h("div", { class: "chips" }, ...names.map(n => h("button", { type: "button", class: "lvchip", "aria-pressed": String((LV.who || "발언") === n), onclick: () => { LV.who = n === "발언" ? "" : n; drawPanel(); } }, n))));
}

/* 대본 칸 */
const TURN_RE = /^\s*(?:\[(\d{1,2}:\d{2}(?::\d{2})?)\]\s*)?([^:：\n\[\]]{1,24}?)\s*[:：]\s*(.+)$/;
function parseTurns(t) {
  const out = [];
  for (const line of (t || "").split("\n")) {
    if (!line.trim()) continue;
    const mm = line.match(TURN_RE);
    if (mm) out.push({ ts: mm[1] || "", who: mm[2].trim(), say: mm[3].trim() });
    else if (out.length && !out[out.length - 1].ts && !out[out.length - 1].who) out[out.length - 1].say += " " + line.trim();
    else out.push({ ts: "", who: "", say: line.trim() });
  }
  return out;
}
function togglePanel(open) {
  M.panel = open == null ? !M.panel : open;
  if (M.panel && !M.tx) M.txEdit = true;
  drawPanel(); patchMeeting(S.meetings.find(x => x.id === M.id));
}
function drawPanel() {
  const P = M.dom && M.dom.panel; if (!P) return;
  if (!M.panel) { P.replaceChildren(); return; }
  const head = h("div", { class: "tp-h" }, h("b", {}, "대본"), TX.st && TX.mid === M.id ? h("span", { class: "tx-st", style: "margin-left:8px;font-size:12px;color:var(--fg2)" }, TX.st) : null, h("span", { class: "grow" }),
    canTranscribe() ? h("button", { type: "button", class: "lnk", disabled: TX.busy, onclick: makeTranscript }, "정식 대본 만들기") : null,
    M.tx && !M.txEdit && canWrite && !liveHere() ? h("button", { type: "button", class: "lnk", onclick: speakerSheet }, "화자 지정") : null,
    M.tx && !M.txEdit && canWrite && !liveHere() ? h("button", { type: "button", class: "lnk", onclick: () => { M.txEdit = true; drawPanel(); } }, "고치기") : null,
    h("button", { type: "button", class: "lnk", onclick: () => togglePanel(false) }, "숨기기"));
  if ((M.txEdit || !M.tx) && !liveHere()) {
    const ta = h("textarea", { class: "tp-ta", placeholder: "PC 전사 도구가 만든 대본을 붙여 넣으세요.\n(PC 크롬에서는 위 ‘받아쓰기’를 누르면 말하는 대로 바로 적힙니다)\n변환이 끝나면 대본이 복사되어 있으니 여기서 붙여넣기만 하면 됩니다.\n\n형식 예) [00:01:12] 화자1: 말한 내용", "aria-label": "녹음 대본", disabled: !canWrite });
    ta.value = M.tx;
    const fileIn = h("input", { type: "file", accept: ".txt,.srt,.vtt,.md,text/plain", hidden: true, onchange: async () => { const f = fileIn.files[0]; fileIn.value = ""; if (!f) return; if (f.size > 3e6) { toast("3MB 이하 텍스트 파일만 넣을 수 있습니다"); return; } let t = await f.text(); t = /\.(srt|vtt)$/i.test(f.name) ? cleanSubs(t) : t.replace(/\r/g, "").trim(); ta.value = ta.value.trim() ? ta.value + "\n" + t : t; } });
    const save = async () => { M.tx = ta.value.replace(/\r/g, "").trim(); M.txEdit = false; await flushTx(); drawPanel(); patchMeeting(S.meetings.find(x => x.id === M.id)); toast(M.tx ? "대본을 저장했습니다" : "대본을 비웠습니다"); };
    P.replaceChildren(head, ta, h("div", { class: "tp-f" }, h("button", { type: "button", class: "btn", disabled: !canWrite, onclick: () => fileIn.click() }, "파일 넣기"), fileIn, h("span", { class: "grow" }),
      M.tx ? h("button", { type: "button", class: "btn", onclick: () => { M.txEdit = false; drawPanel(); } }, "취소") : null,
      h("button", { type: "button", class: "btn primary", disabled: !canWrite, onclick: save }, "저장")));
    if (!M.tx) setTimeout(() => ta.focus({ preventScroll: true }), 30);
    return;
  }
  const turns = parseTurns(M.tx), who = [...new Set(turns.map(t => t.who).filter(Boolean))];
  const col = (w) => `var(--s${(who.indexOf(w) % 6) + 1})`;
  const cnt = {}; turns.forEach(t => { if (t.who) cnt[t.who] = (cnt[t.who] || 0) + t.say.length; }); const tot = Object.values(cnt).reduce((a, b) => a + b, 0) || 1;
  const q = h("input", { type: "search", class: "tp-q", placeholder: "대본에서 검색", value: M.txQ, "aria-label": "대본 검색", oninput: (e) => { M.txQ = e.target.value.trim(); drawList(); } });
  const target = h("select", { class: "tp-target", "aria-label": "넣을 안건", onchange: (e) => { M.sel = +e.target.value; markSel(); } }, ...M.data.agenda.map((a, i) => h("option", { value: i, selected: i === M.sel }, `${i + 1}. ${a.title || "제목 없는 안건"}`)));
  const rename = who.length ? h("details", { class: "tp-ren" }, h("summary", {}, "화자 이름 바꾸기"), canWrite ? h("button", { type: "button", class: "lnk", style: "font-size:12px;margin:2px 8px 4px 0", onclick: speakerSheet }, "듣고 지정하기") : null, h("button", { type: "button", class: "lnk", style: "font-size:12px;margin:2px 0 4px", onclick: (e) => voiceMenu(e.currentTarget) }, "기억한 목소리 보기"), ...who.map(w => h("label", {}, h("span", { class: "dot2", style: `background:${col(w)}` }), h("input", { type: "text", value: w, "aria-label": w + " 이름", disabled: !canWrite, onchange: (e) => renameSpeaker(w, e.target.value.trim()) })))) : null;
  const list = h("div", { class: "tp-list" });
  const drawList = () => {
    const xs = turns.filter(t => !M.txQ || (t.say + t.who).includes(M.txQ));
    list.replaceChildren(...(xs.length ? xs.map(t => (!t.who && /^—.*—$/.test(String(t.say).trim())) ? h("div", { class: "tdiv" }, String(t.say).replace(/—/g, "").trim()) : h("button", { type: "button", class: "turn2", onclick: (e) => turnMenu(e.currentTarget, t) },
      h("span", { class: "th" }, h("b", { style: `color:${t.who ? col(t.who) : "var(--fg2)"}` }, t.who || "발언"), h("span", { class: "ts" }, t.ts)), h("span", { class: "say" }, hlQ(t.say, M.txQ)))) : [h("p", { class: "hint", style: "padding:12px" }, "찾는 내용이 없습니다")]));
  };
  drawList();
  if (liveHere()) { if (!turns.length) list.replaceChildren(h("p", { class: "hint", style: "padding:12px" }, "말하면 여기에 한 문장씩 적힙니다. 누가 말하는지 위에서 고르면 이름이 붙습니다.")); list.append(h("div", { class: "turn2 part" }, h("span", { class: "th" }, h("b", {}, LV.who || "발언"), h("span", { class: "ts" }, clock(Date.now() - LV.t0))), h("span", { class: "say lv-partial" }, LV.partial))); setTimeout(() => { list.scrollTop = list.scrollHeight; }, 0); }
  P.replaceChildren(...[head, liveBar(), sumBox(), liveHere() ? null : q,
    liveHere() ? null : rename, list].filter(Boolean));
}
/* 녹음 파일 → Gemini → 화자별 정식 대본 */
const TX = { busy: false, mid: null, st: "" };
const canTranscribe = () => !!(M.id && canWrite && !liveHere() && window.MNW && MNW.transcribe && MNW.hasAudio && MNW.hasAudio(M.id));
// 녹음이 끝나면 AI가 켜져 있을 때 정식 대본을 바로 만든다
window.addEventListener("mnw-audio", (e) => {
  if (!(e.detail && e.detail.mid === M.id)) return;
  drawPanel();
  const mid = M.id;
  if (TX.auto === mid || !(MNW.aiReady && MNW.aiReady())) return;
  TX.auto = mid;
  setTimeout(() => { if (M.id === mid && canTranscribe() && !TX.busy && !Q.running) { Q.running = true; autoProcess(mid).then(ok => { if (!ok) { Q.skip.add(mid); Q.skipAt = Date.now(); } }).finally(() => { Q.running = false; }); } }, 1500);
});
async function makeTranscript(auto, noChain) {
  auto = auto === true;
  if (TX.busy || !M.id) return false;
  let done = false; TX.err = null;
  if (MNW.aiReady && !MNW.aiReady()) { toast("먼저 계정 메뉴(사람 아이콘)에서 ‘AI 정리·요약’을 켜 주세요. 켤 때 Google 동의 화면이 뜹니다", 6000); return; }
  if (!auto && M.tx.trim() && !confirm("녹음을 다시 듣고 화자별 정식 대본을 만듭니다.\n지금 대본 칸의 실시간 자막은 새 대본으로 바뀝니다. 진행할까요?")) return;
  const mid = M.id; TX.busy = true; TX.mid = mid; TX.st = auto ? "녹음이 끝나 정식 대본을 만드는 중…" : "준비 중…"; drawPanel();
  const prog = (t) => { TX.st = t; if (M.id === mid) { const el = M.dom && M.dom.panel && M.dom.panel.querySelector(".tx-st"); if (el) el.textContent = t; } };
  try {
    const ppl = (M.id === mid ? M.data.people : []);
    const voices = await voicesFor(ppl);
    if (voices.length) prog(`목소리 샘플 ${voices.length}명과 함께 보내는 중…`);
    const terms = await loadTerms(), ctx = meetingCtx(M.id === mid ? M.data : S.meetings.find(x => x.id === mid));
    const r = await MNW.transcribe(mid, { people: ppl, voices, terms, ctx, onProgress: prog });
    const gaps = txGaps(r.text);
    if (gaps.length) { try { await db.doc("meetings/" + mid).update({ txGaps: gaps }); } catch {} setTimeout(() => toast(`대본에 2분 넘게 비는 구간이 ${gaps.length}곳 있습니다 (${gaps.slice(0, 3).join(", ")}). 말이 없던 구간이 아니면 ‘정식 대본 다시 만들기’를 눌러 주세요`, 12000), 5500); }
    if (M.id !== mid) { await db.doc("transcripts/" + mid).set({ text: r.text.slice(0, MAX_TX), truncated: r.text.length > MAX_TX }); await db.doc("meetings/" + mid).update({ hasTranscript: true, txStatus: "done", updatedAt: Date.now() }); toast("정식 대본을 만들어 저장했습니다"); return; }
    M.tx = r.text; M.txEdit = false; await flushTx(); done = true;
    toast(r.truncated ? "대본이 길어 앞부분까지만 만들었습니다. 나머지는 ‘고치기’로 붙여 주세요" : "화자별 정식 대본을 넣었습니다. ‘화자 이름 바꾸기’로 이름을 붙이세요", 5000);
    // 녹음이 끝나 자동으로 만든 대본이면 이어서 정리(요약·결정·할 일)까지 한다
    if (auto && !noChain && M.id === mid && N.id === mid && !N.busy) setTimeout(() => { if (M.id === mid && N.id === mid) { const ty = M.data.mtype || "일반 회의"; toast(`정식 대본을 바탕으로 ‘${ty}’ 회의록을 정리합니다`, 4000); runOrganize((TYPE_RULES[ty] || {}).style); } }, 1200);
  } catch (e) {
    TX.err = e;
    if (!(e && e.code === "cancel")) toast(((e && e.message) || "대본을 만들지 못했습니다") + (auto ? " (자막은 그대로 두고, 자막·메모로 정리합니다)" : ""), 12000);
    if (auto && !noChain && M.id === mid && N.id === mid && !N.busy && M.tx.trim()) setTimeout(() => { if (M.id === mid && N.id === mid && !N.busy) { const ty = M.data.mtype || "일반 회의"; runOrganize((TYPE_RULES[ty] || {}).style); } }, 1500);
  } finally { TX.busy = false; TX.st = ""; if (M.id === mid) { drawPanel(); patchMeeting(S.meetings.find(x => x.id === mid)); } }
  return done;
}
/* 회의가 끝났는데 정리가 안 된 회의를 찾아 대본 → 정리까지 마저 한다 (2026-12-04)
   - 녹음을 마친 뒤 다른 화면으로 갔거나, 로그인 토큰이 끝나 실패한 회의도 다시 잡는다 */
const Q = { running: false, auto: false, skip: new Set(), msg: "", skipAt: 0, haltAt: 0 };
const ymd = (t) => { const d = new Date(t); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
const formalTx = (t) => /\]\s*[^:\n\]]{1,20}\s*:/.test(t || "") && !/\]\s*발언\s*:/.test(t || "");
// 크레딧 소진·사용량 한도 같은 오류는 다른 회의도 똑같이 실패하므로 그 자리에서 멈춘다
const fatalAi = (e) => /credit|billing|quota|prepay|402|429|RESOURCE_EXHAUSTED|need_click|not_granted|need_ai/i.test(((e && e.message) || "") + " " + ((e && e.code) || ""));
const needOrg = (m) => isMeeting(m) && !m.aiDone && !m.report && !!(m.audioId || m.hasTranscript) && !(LV.on && LV.mid === m.id)
  && Date.now() - (m.updatedAt || m.createdAt || 0) > 90000 && (m.date || "") >= ymd(Date.now() - 7 * 864e5) && (m.date || "") <= todayStr() && !Q.skip.has(m.id);
const pendingOrg = () => S.meetings.filter(needOrg).sort((a, b) => ((a.date || "") + (a.time || "")).localeCompare((b.date || "") + (b.time || "")));
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
// 지금 열린 회의(mid)를 대본 → 정리까지 끝낸다. 성공하면 true
async function autoProcess(mid) {
  if (M.id !== mid || N.id !== mid || TX.busy || N.busy) return false;
  if (canTranscribe() && !formalTx(M.tx)) {
    const ok = await makeTranscript(true, true);
    if (!ok && TX.err && fatalAi(TX.err)) { Q.halt = /credit|billing|prepay|402/i.test(TX.err.message || "") ? "Gemini 선불 크레딧이 바닥나 정리를 멈췄습니다. AI Studio에서 충전한 뒤 홈의 ‘모두 정리’를 눌러 주세요" : "AI 연결 문제로 정리를 멈췄습니다. 홈의 ‘모두 정리’를 눌러 다시 시도해 주세요"; Q.haltAt = Date.now(); toast(Q.halt, 10000); return false; }
  }
  if (M.id !== mid || N.id !== mid) return false;
  const ty = (M.data && M.data.mtype) || "일반 회의";
  toast(`‘${ty}’ 틀로 회의록을 정리합니다`, 3000);
  const capOnly = !formalTx(M.tx);
  await runOrganize((TYPE_RULES[ty] || {}).style);
  const m = S.meetings.find(x => x.id === mid);
  // 녹음은 있었는데 정식 대본을 못 만들고 자막·메모로만 정리한 경우 표시를 남긴다(노션 동기화 때 맨 위 경고로 붙음)
  if (m && m.aiDone && db) {
    const note = capOnly && m.audioId ? "녹음 파일로 대본을 만들지 못해(녹음 실패 또는 AI 오류) 실시간 자막·메모만으로 정리했습니다. 대화의 일부만 반영됐을 수 있습니다." : "";
    if ((m.srcNote || "") !== note) { try { await db.doc("meetings/" + mid).update({ srcNote: note }); m.srcNote = note; } catch {} }
    if (note) toast("녹음으로 대본을 만들지 못해 자막·메모만으로 정리했습니다. 회의록에 그 표시를 남겼습니다", 8000);
  }
  return !!(m && m.aiDone);
}
async function waitOpen(mid) {
  for (let i = 0; i < 60; i++) { if (M.id === mid && N.id === mid && M.txLoaded === mid) return true; if (S.sel !== mid) return false; await sleep(250); }
  return M.id === mid;
}
async function runOrgQueue(auto) {
  if (Q.running || LV.on || (auto && Q.halt)) return;
  if (!auto) Q.halt = null;
  if (!(MNW.aiReady && MNW.aiReady())) { toast("먼저 계정 메뉴(사람 아이콘)에서 ‘AI 정리·요약’을 켜 주세요", 5000); return; }
  if (!auto) { const ok = await MNW.aiConnect(); if (!ok) { toast("Google 연결 창이 막혔습니다. 팝업을 허용하고 다시 눌러 주세요", 6000); return; } }
  const list = pendingOrg(); if (!list.length) return;
  Q.running = true; Q.auto = auto; let n = 0;
  toast(`정리 안 된 회의 ${list.length}건을 차례로 정리합니다`, 3500);
  try {
    for (const m of list) {
      if (LV.on || !needOrg(S.meetings.find(x => x.id === m.id) || m)) continue;
      if (!MNW.aiTokOk()) { Q.msg = "Google 로그인이 만료돼 멈췄습니다. 홈의 ‘모두 정리’를 눌러 이어서 하세요"; toast(Q.msg, 8000); break; }
      Q.msg = `‘${m.title || "회의"}’ 정리 중…`;
      go("note", m.id);
      if (!(await waitOpen(m.id))) break;           // 사용자가 다른 화면으로 가면 멈춘다
      const ok = await autoProcess(m.id);
      if (Q.halt) break;
      if (ok) n++; else { Q.skip.add(m.id); Q.skipAt = Date.now(); }             // 같은 회의를 계속 다시 시도하지 않게(새로고침하면 다시 시도)
      if (S.sel !== m.id) break;
    }
  } finally {
    Q.running = false; Q.msg = "";
    if (n) toast(`${n}건 정리를 마쳤습니다`, 4000);
    if (S.pane === "home") renderHome();
  }
}
// 정리 안 된 회의를 열면, 또는 홈에 있을 때 토큰이 살아 있으면 알아서 정리한다
function maybeAutoOrg(m) {
  if (Q.running || Q.halt || LV.on || TX.busy || N.busy || !canWrite) return;
  if (!(MNW.aiReady && MNW.aiReady() && MNW.aiTokOk && MNW.aiTokOk())) return;
  if (m) { if (needOrg(m) && M.id === m.id) { Q.running = true; autoProcess(m.id).then(ok => { if (!ok) { Q.skip.add(m.id); Q.skipAt = Date.now(); } }).finally(() => { Q.running = false; }); } return; }
  if (S.pane === "home" && pendingOrg().length) setTimeout(() => { if (S.pane === "home" && !Q.running) runOrgQueue(true); }, 2500);
}
/* 상시 자동 정리 (2026-12-07): 앱이 열려 있으면 버튼 없이 계속 정리한다
   - 45초마다 정리 안 된 회의를 찾는다. 홈 화면이거나, 3분 넘게 손을 안 댔거나, 탭이 뒤에 있으면 바로 정리
   - Google 로그인(1시간)이 끝났으면 다음에 화면 아무 곳이나 누를 때 조용히 다시 받는다(팝업 차단 때문)
   - 실패한 회의는 20분 뒤, 크레딧 부족으로 멈춘 것은 30분 뒤 다시 시도한다 */
const AO = { last: Date.now(), tokAt: 0 };
["pointerdown", "keydown", "wheel", "touchstart"].forEach(ev => document.addEventListener(ev, () => { AO.last = Date.now(); }, { capture: true, passive: true }));
document.addEventListener("click", (ev) => {
  // 녹음 버튼·녹음 중 클릭에서는 로그인 창을 절대 열지 않는다(12/7~9 녹음 0바이트 의심 원인)
  if (ev && ev.target && ev.target.closest && ev.target.closest(".recbtn, .mic, [data-rec]")) return;
  if ((window.MNW && MNW.recState && MNW.recState() !== "idle") || LV.on || Q.running || !(window.MNW && MNW.aiReady && MNW.aiReady()) || MNW.aiTokOk()) return;
  if (Date.now() - AO.tokAt < 10 * 60000 || !pendingOrg().length) return;
  AO.tokAt = Date.now(); MNW.aiConnect().then(ok => { if (ok) setTimeout(autoTick, 1500); });
}, true);
function autoTick() {
  if (Q.skip.size && Date.now() - Q.skipAt > 20 * 60000) Q.skip.clear();
  if (Q.halt && Date.now() - (Q.haltAt || 0) > 30 * 60000) Q.halt = null;
  if (Q.running || Q.halt || LV.on || TX.busy || N.busy || !canWrite || !S.meetings) return;
  if (!(window.MNW && MNW.aiReady && MNW.aiReady() && MNW.aiTokOk())) return;
  if (!pendingOrg().length) return;
  const idle = Date.now() - AO.last > 3 * 60000 || document.hidden;
  if (S.pane === "home" || idle) runOrgQueue(true);
}
setInterval(() => { try { autoTick(); } catch (e) { console.warn("autoTick", e); } }, 45000);
function hlQ(s, q) { if (!q) return s; const f = document.createDocumentFragment(); s.split(q).forEach((p, i, a) => { f.append(p); if (i < a.length - 1) f.append(h("mark", {}, q)); }); return f; }
/* 목소리 샘플 저장소: voices/<id> = { name, clips:[{b64,mime,dur,mid,at}] } · 사람마다 최근 3개 */
const VOICE_MAX = 3;
const voiceId = (n) => "v_" + Array.from(String(n)).map(c => c.charCodeAt(0).toString(36)).join("").slice(0, 120);
async function loadVoices() { try { const s = await db.collection("voices").get(); return s.docs.map(d => ({ id: d.id, ...d.data() })).filter(v => v.name && (v.clips || []).length); } catch { return []; } }
async function voicesFor(people) {
  const all = await loadVoices(); if (!all.length) return [];
  const ppl = (people || []).filter(Boolean);
  // 12/23: 참석자에 없는 사람의 샘플까지 보내면 AI가 그 이름을 다른 사람에게 붙임(12/22 국내본부 '남정수' 오표기) → 참석자 칸에 적힌 사람 샘플만
  const hit = ppl.length ? all.filter(v => ppl.includes(v.name)) : [];
  if (!hit.length) return [];
  const pick = hit.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)).slice(0, 8);
  return pick.map(v => ({ name: v.name, clips: (v.clips || []).slice(-2) }));
}
const tsSec = (ts) => String(ts).split(":").map(Number).reduce((a, x) => a * 60 + x, 0);
async function learnVoice(mid, name, pref) {
  if (!name || /^화자\s*\d+$/.test(name) || !(window.MNW && MNW.voiceClip && MNW.hasAudio && MNW.hasAudio(mid))) return;
  const L = String(M.tx).split("\n").map(l => l.match(/^\s*\[(\d{1,2}:\d{2}(?::\d{2})?)\]\s*([^:\]]{1,20}?)\s*[:：]\s*(.+)$/)).filter(Boolean).map(m => ({ t: tsSec(m[1]), who: m[2].trim(), say: m[3] }));
  const segs = [];
  L.forEach((x, i) => { if (x.who !== name) return; const nx = L[i + 1]; const d = (nx ? nx.t : x.t + 12) - x.t; if (d >= 5) segs.push({ s: x.t + 0.3, d: Math.min(d - 0.6, 14), len: x.say.length }); });
  if (!segs.length) return;
  const pf = new Set((pref || []).map(x => x + 0.3));
  segs.sort((a, b) => (pf.has(b.s) - pf.has(a.s)) || b.d - a.d || b.len - a.len);
  const want = segs.slice(0, 2);
  toast(`‘${name}’ 목소리 샘플을 저장하는 중… (약 ${Math.round(want.reduce((a, x) => a + x.d, 0))}초)`, 4000);
  const clips = [];
  for (const g of want) { try { const c = await MNW.voiceClip(mid, g.s, g.d); clips.push({ ...c, mid, at: Date.now() }); } catch (e) { console.warn("voice", e); } }
  if (!clips.length) { toast("목소리 샘플을 저장하지 못했습니다", 3000); return; }
  const id = voiceId(name), ref = db.doc("voices/" + id);
  let cur = []; try { const s = await ref.get(); if (s.exists) cur = (s.data().clips || []).filter(c => c.mid !== mid); } catch {}
  await ref.set({ name, clips: [...cur, ...clips].slice(-VOICE_MAX), updatedAt: Date.now(), createdAt: Date.now() });
  toast(`‘${name}’ 목소리를 기억했습니다. 다음 대본부터 이 목소리에 이름을 붙입니다`, 4500);
  if (M.id === mid) drawPanel();
}
async function voiceMenu(anchor) {
  const vs = await loadVoices();
  openPop(anchor, [h("div", { class: "hint", style: "padding:6px 10px;max-width:260px" }, vs.length ? "대본을 만들 때 이 목소리들과 비교해 이름을 붙입니다. 틀리게 붙으면 지우고 다시 이름을 바꿔 주세요." : "아직 기억한 목소리가 없습니다. 정식 대본에서 ‘화자 1’을 사람 이름으로 바꾸면 그 사람 목소리를 기억합니다."),
    ...vs.map(v => h("button", { type: "button", onclick: async () => { closePop(); try { await db.doc("voices/" + v.id).delete(); toast(`‘${v.name}’ 목소리를 지웠습니다`); } catch { toast("지우지 못했습니다"); } } }, `${v.name} · 샘플 ${(v.clips || []).length}개 — 지우기`))], "menu");
}
function renameSpeaker(old, nw) {
  if (!nw || nw === old) return;
  setTimeout(() => { if (M.id) learnVoice(M.id, nw); }, 600);
  const re = new RegExp("^(\\s*(?:\\[[^\\]]+\\]\\s*)?)" + old.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(\\s*[:：])");
  M.tx = M.tx.split("\n").map(l => l.replace(re, "$1" + nw + "$2")).join("\n");
  if (!M.data.people.includes(nw) && !/^화자\s*\d+$/.test(nw)) M.data.people.push(nw), schedMeeting(), buildForm();
  flushTx(); drawPanel();
}
/* 12/23 화자 지정: 화자별 목소리를 들어 보고 이름을 붙이고, 잘못 붙은 줄은 줄마다 고친 뒤 '한 번에 적용'
   적용 = 대본 이름 바꾸기 + 참석자 칸 추가 + 이름 붙인 사람 목소리 기억 + (선택) 회의록 다시 정리 */
const SP = { player: null, playing: null, tm: 0, heard: new Set() };
function spkStop() { clearTimeout(SP.tm); if (SP.player) { try { SP.player.pause(); } catch {} } if (SP.playing) { SP.playing.classList.remove("on"); SP.playing.textContent = "▶"; } SP.playing = null; }
async function spkPlay(btn, t) {
  if (SP.playing === btn) { spkStop(); return; }
  spkStop();
  if (!(window.MNW && MNW.audioURL && MNW.hasAudio && MNW.hasAudio(M.id))) { toast("이 회의에는 들을 녹음 파일이 없습니다"); return; }
  SP.playing = btn; btn.classList.add("on"); btn.textContent = "…";
  try {
    const url = await MNW.audioURL(M.id);
    if (!SP.player) SP.player = new Audio();
    if (SP.player.dataset.u !== url) { SP.player.dataset.u = url; SP.player.src = url; await new Promise((ok, no) => { SP.player.onloadedmetadata = ok; SP.player.onerror = () => no(new Error("녹음을 열지 못했습니다")); setTimeout(ok, 20000); }); }
    if (SP.playing !== btn) return;
    if (isFinite(SP.player.duration) && t.s >= SP.player.duration) { toast("이 구간은 녹음 파일 밖입니다(이어 녹음한 다른 조각)", 4000); spkStop(); return; }
    SP.player.currentTime = Math.max(0, t.s - 0.3);
    await SP.player.play(); btn.textContent = "■"; SP.heard.add(t.i);
    SP.tm = setTimeout(() => { if (SP.playing === btn) spkStop(); }, Math.max(2, Math.min(t.e - t.s + 0.6, 20)) * 1000);
  } catch (err) { toast((err && err.message) || "재생하지 못했습니다"); spkStop(); }
}
async function speakerSheet() {
  if (!M.id || !M.tx.trim() || !canWrite) return;
  closePop(); spkStop(); SP.heard = new Set();
  const mid = M.id, lines = String(M.tx).split("\n"), T = [];
  lines.forEach((l, i) => { const m = l.match(TURN_RE); if (m && m[2]) T.push({ i, ts: m[1] || "", s: m[1] ? tsSec(m[1]) : null, who: m[2].trim(), say: m[3].trim() }); });
  T.forEach((t, k) => { if (t.s == null) return; const nx = T.slice(k + 1).find(x => x.s != null && x.s > t.s); t.e = nx ? nx.s : t.s + 12; });
  if (!T.length) { toast("‘[00:00] 이름: 말’ 형식의 대본이 있어야 화자를 지정할 수 있습니다"); return; }
  const labels = [...new Set(T.map(t => t.who))];
  const ren = Object.fromEntries(labels.map(w => [w, w])), fix = new Map();
  const audio = !!(window.MNW && MNW.hasAudio && MNW.hasAudio(mid));
  const known = (await loadVoices()).map(v => v.name);
  // 12/23: 목소리 대조로 '헷갈리는 줄'을 따로 모아 둔 문서(spkcheck/<회의 id>) — 줄은 시각+앞 글자로 찾음
  let chk = [];
  try { const cs = await db.doc("spkcheck/" + mid).get(); chk = cs.exists ? (cs.data().items || []) : []; } catch {}
  const Q = new Map();
  chk.forEach(c => { const t = T.find(x => x.ts === c.ts && x.say.startsWith(String(c.say || "").slice(0, 8))) || T.find(x => x.ts === c.ts); if (t && !Q.has(t.i)) Q.set(t.i, c); });
  const dl = h("datalist", { id: "spk-names" }, ...[...new Set([...(M.data.people || []).filter(Boolean), ...known])].map(n => h("option", { value: n })));
  const col = (w) => `var(--s${(labels.indexOf(w) % 6) + 1})`;
  const nameOf = (w) => (ren[w] || "").trim() || w;
  // 12/24: 이 회의 화자 목록에 없는 사람도 줄마다 고를 수 있게 — 기억한 목소리·이 회의 참석자·다른 회의 참석자
  const otherNames = [...new Set([...(M.data.people || []), ...known, ...S.meetings.flatMap(x => x.people || [])].map(n => String(n || "").trim()).filter(n => n && !/^화자\s*\d+$/.test(n)))].sort((a, b) => a.localeCompare(b, "ko"));
  const whoOf = (t) => fix.has(t.i) ? fix.get(t.i) : t.who;
  let filt = "";
  const play = (t) => audio && t.s != null ? h("button", { type: "button", class: "sp-play", "aria-label": `${t.ts} 듣기`, onclick: (e) => { e.stopPropagation(); spkPlay(e.currentTarget, t); } }, "▶") : h("span", { class: "sp-play off" });
  const cards = h("div", { class: "sp-cards" }), rows = h("div", { class: "sp-rows" }), fsel = h("select", { class: "sp-f", "aria-label": "볼 화자", onchange: (e) => { filt = e.target.value; drawRows(); } });
  const drawCards = () => {
    const tot = T.reduce((a, t) => a + t.say.length, 0) || 1;
    cards.replaceChildren(...labels.map(w => {
      const mine = T.filter(t => whoOf(t) === w), share = Math.round(mine.reduce((a, t) => a + t.say.length, 0) / tot * 100);
      const best = mine.filter(t => t.s != null && !Q.has(t.i)).sort((a, b) => Math.min(b.e - b.s, 15) - Math.min(a.e - a.s, 15) || b.say.length - a.say.length).slice(0, 3);
      return h("div", { class: "sp-card" },
        h("div", { class: "sp-ch" }, h("span", { class: "dot2", style: `background:${col(w)}` }), h("span", { class: "sp-lab" }, w), h("span", { class: "sp-n" }, `${mine.length}줄 · ${share}%`),
          h("input", { type: "text", list: "spk-names", value: ren[w], placeholder: "이름", "aria-label": w + " 이름", oninput: (e) => { ren[w] = e.target.value; refreshSel(); } }),
          h("button", { type: "button", class: "lnk", onclick: () => { filt = w; fsel.value = w; drawRows(); } }, "줄 보기")),
        ...(best.length ? best.map(t => h("div", { class: "sp-ex" }, play(t), h("span", { class: "ts" }, t.ts), h("span", { class: "say" }, t.say.slice(0, 90)))) : [h("p", { class: "hint" }, "들어 볼 수 있는 줄이 없습니다")]));
    }));
  };
  const optSel = (t) => { const s = h("select", { "aria-label": "이 줄 화자", onchange: (e) => { const v = e.target.value; if (v.startsWith("=")) { const nm = v.slice(1); if (!labels.includes(nm)) { labels.push(nm); ren[nm] = nm; } fix.set(t.i, nm); drawCards(); drawRows(); return; } if (v === "+") { let k = 1; while (labels.includes("화자 " + k)) k++; const nw = "화자 " + k; labels.push(nw); ren[nw] = nw; fix.set(t.i, nw); drawCards(); drawRows(); return; } v === t.who ? fix.delete(t.i) : fix.set(t.i, v); drawCards(); drawRows(); } },
    ...labels.map(w => h("option", { value: w, selected: whoOf(t) === w }, nameOf(w))), (() => { const used = new Set(labels.map(nameOf)); const xs = otherNames.filter(n => !used.has(n)); return xs.length ? h("optgroup", { label: "다른 이름 (기억한 목소리·참석자)" }, ...xs.map(n => h("option", { value: "=" + n }, n))) : null; })(), h("option", { value: "+" }, "+ 새 화자")); return s; };
  const drawRows = () => {
    fsel.replaceChildren(h("option", { value: "" }, "모든 줄"), ...(Q.size ? [h("option", { value: "?", selected: filt === "?" }, `헷갈리는 줄 (${Q.size})`)] : []), ...labels.map(w => h("option", { value: w, selected: filt === w }, nameOf(w) + " 줄만")));
    const xs = T.filter(t => filt === "?" ? Q.has(t.i) : (!filt || whoOf(t) === filt));
    rows.replaceChildren(...xs.map(t => h("div", { class: "sp-row" + (fix.has(t.i) ? " fixed" : "") + (Q.has(t.i) ? " q" : "") }, play(t), h("span", { class: "ts" }, t.ts), optSel(t), h("span", { class: "say" }, t.say, Q.has(t.i) ? h("span", { class: "sp-q" }, Q.get(t.i).note || "확인 필요") : ""))));
  };
  const refreshSel = () => { rows.querySelectorAll(".sp-row select").forEach(s => [...s.options].forEach(o => { if (o.value !== "+") o.textContent = nameOf(o.value); })); [...fsel.options].forEach(o => { if (o.value) o.textContent = nameOf(o.value) + " 줄만"; }); };
  const learnC = h("input", { type: "checkbox", checked: audio }), reorgC = h("input", { type: "checkbox", checked: true });
  const close = () => { spkStop(); ov.remove(); document.removeEventListener("keydown", esc); };
  const esc = (e) => { if (e.key === "Escape") close(); };
  const apply = async () => {
    if (M.id !== mid) { close(); return; }
    // 들어 봤거나 고친 '헷갈리는 줄'은 확인한 것으로 보고 목록에서 뺀다
    if (Q.size) { const done = new Set([...Q.keys()].filter(i => SP.heard.has(i) || fix.has(i))); if (done.size) { const left = chk.filter(c => { const k = [...Q.entries()].find(([, v]) => v === c); return !k || !done.has(k[0]); }); db.doc("spkcheck/" + mid).set({ items: left, at: Date.now() }).catch(() => {}); if (SPK) { if (left.length) SPK[mid] = left.length; else delete SPK[mid]; } } }
    const reOf = (old) => new RegExp("^(\\s*(?:\\[[^\\]]+\\]\\s*)?)" + old.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(\\s*[:：])");
    const out = lines.slice(); let n = 0; const got = {};
    T.forEach(t => { const nw = nameOf(whoOf(t)); (got[nw] = got[nw] || []).push(t); if (nw !== t.who) { out[t.i] = out[t.i].replace(reOf(t.who), "$1" + nw.replace(/\$/g, "$$$$") + "$2"); n++; } });
    const named = Object.keys(got).filter(x => !/^화자\s*\d+$/.test(x));
    if (!n && !learnC.checked) { close(); toast("바뀐 것이 없습니다"); return; }
    close();
    M.tx = out.join("\n"); M.txEdit = false;
    named.forEach(x => { if (!M.data.people.includes(x)) M.data.people.push(x); });
    schedMeeting(); buildForm(); await flushTx(); drawPanel();
    toast(`화자 ${n}줄을 바꿨습니다`, 3000);
    if (learnC.checked && audio) for (const x of named) {
      if (M.id !== mid) break;
      // 사용자가 직접 들어 본 줄·직접 고친 줄을 먼저 샘플로 쓴다
      const pref = got[x].filter(t => SP.heard.has(t.i) || fix.has(t.i)).map(t => t.s);
      try { await learnVoice(mid, x, pref); } catch (e) { console.warn("learn", e); }
    }
    if (reorgC.checked && M.id === mid && N.id === mid && !N.busy) { const ty = M.data.mtype || "일반 회의"; toast(`바뀐 화자로 ‘${ty}’ 회의록을 다시 정리합니다`, 3500); runOrganize((TYPE_RULES[ty] || {}).style); }
  };
  const ov = h("div", { class: "sp-ov", onpointerdown: (e) => { if (e.target === ov) close(); } },
    h("div", { class: "sp-box", role: "dialog", "aria-label": "화자 지정" },
      h("div", { class: "sp-h" }, h("b", {}, "화자 지정"), h("span", { class: "hint" }, audio ? "▶로 목소리를 듣고 이름을 적으세요. 잘못 붙은 줄은 아래에서 줄마다 바꿉니다." : "녹음 파일이 없어 듣기는 안 됩니다. 이름 바꾸기와 줄 고치기만 됩니다."), h("span", { class: "grow" }), h("button", { type: "button", class: "lnk", onclick: close }, "닫기")),
      dl, cards,
      h("div", { class: "sp-rh" }, h("b", {}, "줄마다 고치기"), fsel, Q.size ? h("button", { type: "button", class: "lnk", onclick: () => { filt = "?"; drawRows(); } }, `목소리로 다시 볼 줄 ${Q.size}개 보기`) : ""),
      rows,
      h("div", { class: "sp-f2" }, h("label", {}, learnC, " 이름 붙인 사람 목소리 기억하기"), h("label", {}, reorgC, " 적용 후 회의록 다시 정리"), h("span", { class: "grow" }),
        h("button", { type: "button", class: "btn", onclick: close }, "취소"), h("button", { type: "button", class: "btn primary", onclick: apply }, "한 번에 적용"))));
  document.body.append(ov); document.addEventListener("keydown", esc);
  drawCards(); drawRows();
}
function turnMenu(anchor, t) {
  if (!canWrite) return;
  const a = M.data.agenda[M.sel] || (M.data.agenda.push(emptyAgenda()), M.data.agenda[M.sel = M.data.agenda.length - 1]);
  const line = (t.who ? t.who + ": " : "") + t.say;
  const put = (kind) => {
    closePop(); const a = M.data.agenda[M.sel] || M.data.agenda[0];
    if (kind === "discuss") a.discuss = (a.discuss.trim() ? a.discuss.replace(/\s*$/, "\n") : "") + "- " + line;
    else if (kind === "decision") a.decision = (a.decision.trim() ? a.decision.replace(/\s*$/, "\n") : "") + t.say;
    else if (kind === "todo") a.todos.push({ t: t.say, owner: "", due: "", done: false });
    else if (kind === "idea") { db.collection("ideas").add({ title: t.say.slice(0, 120), detail: "", source: "transcript", auto: false, meetingId: M.id, meetingTitle: M.data.title || "회의", x: null, y: null, c: 1, quadrant: null, createdAt: Date.now(), by: uid || null }).then(() => toast("아이디어 판 목록에 넣었습니다")).catch(() => toast("넣지 못했습니다")); return; }
    schedMeeting(); buildForm(); toast(`${M.sel + 1}번 안건 ${{ discuss: "논의", decision: "결정", todo: "할 일" }[kind]}에 넣었습니다`);
  };
  openPop(anchor, [h("label", { class: "tm-ag" }, h("span", {}, "넣을 안건"), h("select", { onchange: (e) => { M.sel = +e.target.value; markSel(); } }, ...M.data.agenda.map((x, i) => h("option", { value: i, selected: i === M.sel }, `${i + 1}. ${x.title || "제목 없는 안건"}`)))),
    h("button", { type: "button", onclick: () => put("discuss") }, "논의에 넣기"),
    h("button", { type: "button", onclick: () => put("decision") }, "결정에 넣기"),
    h("button", { type: "button", onclick: () => put("todo") }, "할 일로 넣기"),
    h("button", { type: "button", onclick: () => put("idea") }, "아이디어 판으로")], "menu");
}
function fillAgenda(r) {
  if (!M.data || !r.agenda || !r.agenda.length) return 0;
  let n = 0;
  r.agenda.forEach(x => {
    const a = M.data.agenda[(x.no || 0) - 1]; if (!a) return;
    if (!a.decision.trim() && x.decision) { a.decision = strip(x.decision); n++; }
    if (!a.todos.length && x.todos.length) { a.todos = x.todos.map(t => ({ t: strip(t.task), owner: t.owner === UNDEF ? "" : t.owner, due: t.due === UNDEF ? "" : t.due, done: false })); n++; }
  });
  if (n) { buildForm(); flushMeeting(); }
  return n;
}

/* ---------- 홈 ---------- */
// 12/24: 다시 확인할 것 — 목소리 대조로 모아 둔 '헷갈리는 줄'(spkcheck/<회의 id>)을 홈에 알림
let SPK = null, SPKload = false;
async function loadSpk() {
  if (SPKload || !db) return; SPKload = true;
  try { const s = await db.collection("spkcheck").get(); SPK = {}; s.docs.forEach(d => { const n = ((d.data() || {}).items || []).length; if (n) SPK[d.id] = n; }); } catch { SPK = {}; }
  // 드라이브 동기화가 늦게 끝날 수 있어 비어 있으면 몇 번 더 본다
  if (!Object.keys(SPK).length && (loadSpk.n = (loadSpk.n || 0) + 1) < 4) setTimeout(() => { SPKload = false; loadSpk(); }, 8000);
  if (S.pane === "home") renderHome();
}
function openSpkCheck(id) {
  go("note", id);
  let n = 0; const t = setInterval(() => { n++; if (M.id === id && String(M.tx || "").trim()) { clearInterval(t); speakerSheet(); } else if (n > 40) { clearInterval(t); toast("대본을 불러오지 못했습니다. 회의록에서 ‘화자 지정’을 눌러 주세요"); } }, 250);
}
function renderHome() {
  const today = todayStr(), mt = S.meetings.filter(isMeeting);
  const byTime = (a, b) => (a.date || "").localeCompare(b.date || "") || (a.time || "").localeCompare(b.time || "");
  const todayM = mt.filter(m => m.date === today).sort(byTime);
  const up = mt.filter(m => (m.date || "") > today).sort(byTime).slice(0, 4);
  const past = mt.filter(m => (m.date || "") < today).sort((a, b) => byTime(b, a)).slice(0, 4);
  const card = (m, showDate) => { const st = meetingStatus(m); return h("button", { type: "button", class: "ir " + st.k, onclick: () => go("note", m.id) },
    h("span", { class: "tm" }, showDate ? fmtDate(m.date).replace(/ \(.\)/, "") : (m.time || "—")),
    h("span", { class: "tt" }, h("b", {}, m.title || "제목 없는 회의"), h("small", {}, (showDate && m.time ? m.time + " · " : "") + meetingSub(m))),
    h("span", { class: "st" }, st.label.replace("✦ ", "")), icon("i-chev", 16)); };
  const sec = (t, xs, showDate, empty) => h("div", { class: "hsec" }, h("div", { class: "hsec-h" }, t), xs.length ? h("div", { class: "ilist" }, ...xs.map(m => card(m, showDate))) : empty ? h("p", { class: "hint hempty" }, empty) : null);
  const pend = S.meetings.filter(m => isMeeting(m) && !m.aiDone && !m.report && (m.audioId || m.hasTranscript) && !(LV.on && LV.mid === m.id) && (m.date || "") >= ymd(Date.now() - 7 * 864e5) && (m.date || "") <= today);
  const pendBox = pend.length ? h("div", { class: "hpanel pend" }, h("div", { class: "hp-h" }, h("b", {}, `정리 안 된 회의 ${pend.length}건`),
      h("button", { type: "button", class: "lnk", disabled: Q.running || !canWrite, onclick: () => { Q.skip.clear(); runOrgQueue(false); } }, Q.running ? "정리 중…" : "모두 정리")),
    ...pend.map(m => h("div", { class: "prow" }, h("button", { type: "button", class: "lnk", onclick: () => go("note", m.id) }, m.title || "회의"), h("span", { class: "hint" }, `${fmtDate(m.date).replace(/ \(.\)/, "")} ${m.time || ""}`))),
    (Q.halt || Q.msg) ? h("p", { class: "hint", style: Q.halt ? "color:var(--danger)" : "" }, Q.halt || Q.msg) : null) : null;
  if (pend.length) maybeAutoOrg();
  if (SPK === null) loadSpk();
  const chkM = SPK ? Object.entries(SPK).map(([id, n]) => [S.meetings.find(m => m.id === id), n]).filter(([m]) => m) : [];
  const chkBox = chkM.length ? h("div", { class: "hpanel pend" }, h("div", { class: "hp-h" }, h("b", {}, `다시 확인할 것 ${chkM.reduce((a, [, n]) => a + n, 0)}건`), h("span", { class: "hint" }, "목소리와 지정 이름이 다른 줄")),
    ...chkM.map(([m, n]) => h("div", { class: "prow" }, h("button", { type: "button", class: "lnk", disabled: !canWrite, onclick: () => openSpkCheck(m.id) }, m.title || "회의"), h("span", { class: "hint" }, `헷갈리는 줄 ${n}개 듣기`)))) : null;
  const left = h("div", { class: "hcol" }, chkBox, pendBox,
    sec("오늘", todayM, false, "오늘 회의가 없습니다. ‘새 회의’로 안건부터 적어 두세요."),
    up.length ? sec("다가오는 회의", up, true) : null,
    past.length ? sec("지난 회의", past, true) : null);
  const todos = myTodos(), tri = S.actions.filter(needsTriage).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  const decs = S.meetings.filter(m => m.report && m.report.decisions.length).sort((a, b) => (b.reportAt || 0) - (a.reportAt || 0)).flatMap(m => m.report.decisions.map(d => [strip(d.what), m])).slice(0, 4);
  const pl = S.ideas.filter(i => i.x != null && i.y != null && i.kind !== "group");
  let mini = null;
  if (pl.length) { const x0 = Math.min(...pl.map(i => i.x)), y0 = Math.min(...pl.map(i => i.y)), x1 = Math.max(...pl.map(i => i.x + 180)), y1 = Math.max(...pl.map(i => i.y + 120)), W = x1 - x0 || 1, H = y1 - y0 || 1;
    mini = h("div", { class: "minib" }, ...pl.slice(0, 24).map(i => h("span", { style: `left:${(i.x - x0) / W * 82}%;top:${(i.y - y0) / H * 70}%;background:var(--n${i.c || 1})` }, i.title))); }
  const memos = S.meetings.filter(m => !isMeeting(m)).sort((a, b) => when(b) - when(a)).slice(0, 3);
  const pick = (a, patch) => { saveAction(a, { ...patch, triaged: true, auto: false }); renderHome(); renderList(); };
  const dueChip = a => { const r = dueRank(a); return h("span", { class: "chip2", style: r === 0 ? "color:var(--danger)" : "" }, (a.due && a.due !== UNDEF ? a.due : "기한 미정") + (r === 0 ? " · 지남" : "")); };
  const triBox = tri.length ? h("div", { class: "hpanel pend" }, h("div", { class: "hp-h" }, h("b", {}, `새로 나온 할 일 ${tri.length}개`), h("button", { type: "button", class: "lnk", disabled: !canWrite, title: "지금 보이지 않는 것까지 모두 남의 일로 넘깁니다", onclick: () => { for (const a of tri.slice(6)) saveAction(a, { triaged: true, auto: false }); renderHome(); } }, tri.length > 6 ? `안 보이는 ${tri.length - 6}개는 남의 일로` : "")),
    h("p", { class: "hint", style: "margin:2px 0 4px" }, "최근 7일 회의에서 나온 내 일·담당 미정 일 — 한 번만 고르면 ‘내 할 일’로 갑니다"),
    ...tri.slice(0, 6).map(a => h("div", { class: "trirow" },
      h("div", { class: "grow" }, h("b", {}, a.task), h("div", { class: "hint" }, [a.meetingTitle, a.owner && a.owner !== UNDEF ? "담당 " + a.owner : "담당 미정", a.due && a.due !== UNDEF ? a.due : ""].filter(Boolean).join(" · "))),
      h("div", { class: "tribtn" },
        h("button", { type: "button", class: "tbtn", disabled: !canWrite, onclick: () => pick(a, { owner: "남정수" }) }, "내 일"),
        h("button", { type: "button", class: "tbtn", disabled: !canWrite, onclick: () => pick(a, isMine(a) ? { owner: UNDEF } : {}) }, "남의 일"),
        h("button", { type: "button", class: "tbtn", disabled: !canWrite, onclick: () => pick(a, { done: true, dropped: true }) }, "버리기")))),
    tri.length > 6 ? h("p", { class: "hint" }, `외 ${tri.length - 6}개 — 위에서 고르면 다음 것이 올라옵니다`) : null) : null;
  const right = h("div", { class: "hcol" }, // 12/24 할 일 고르기는 비서앱(회의·할 일 탭)으로 옮김
    tri.length ? h("p", { class: "hint", style: "margin:0 0 8px" }, `회의에서 새로 나온 일 ${tri.length}개는 업무 비서 앱 ‘회의·할 일’에서 고릅니다`) : null,
    h("div", { class: "hpanel" }, h("div", { class: "hp-h" }, h("b", {}, `내 할 일 ${todos.length}개`), h("button", { type: "button", class: "lnk", onclick: () => { S.af = "mine"; go("todo"); } }, "전체")),
      ...(todos.length ? todos.slice(0, 5).map(a => h("div", { class: "hrow" }, h("button", { type: "button", class: "chk", "aria-label": "완료", disabled: !canWrite, onclick: () => { saveAction(a, { done: true }); renderHome(); renderList(); } }),
        h("span", { class: "grow" }, a.task, h("span", { class: "hint" }, a.meetingTitle ? " · " + a.meetingTitle : "")), dueChip(a))) : [h("p", { class: "hint" }, "남은 내 할 일이 없습니다")])),
    decs.length ? h("div", { class: "hpanel" }, h("div", { class: "hp-h" }, h("b", {}, "최근 결정")), ...decs.map(([t, m]) => h("button", { type: "button", class: "hdec", onclick: () => go("note", m.id) }, t, h("span", { class: "hint" }, " · " + (m.title || "회의"))))) : null,
    h("button", { type: "button", class: "hpanel hboard", onclick: () => go("board") }, h("div", { class: "hp-h" }, h("b", {}, "아이디어 판"), h("span", { class: "hint" }, pl.length ? `${pl.length}개` : "")), mini || h("p", { class: "hint" }, S.ideas.some(i => i.x == null && i.kind !== "group") ? `새 아이디어 ${S.ideas.filter(i => i.x == null && i.kind !== "group").length}개가 판에 올라가길 기다립니다` : "회의를 정리하면 아이디어가 모입니다")),
    memos.length ? h("div", { class: "hpanel" }, h("div", { class: "hp-h" }, h("b", {}, "최근 메모"), h("button", { type: "button", class: "lnk", onclick: () => newNote() }, "+ 메모")), ...memos.map(m => h("button", { type: "button", class: "hdec", onclick: () => go("note", m.id) }, m.title || "새 노트", h("span", { class: "hint" }, " · " + rowTime(when(m)))))) : null);
  const d = new Date();
  pane.replaceChildren(h("div", { class: "tb" }, backBtn(), h("span", { class: "grow" }),
    h("button", { type: "button", class: "tbtn", style: "font-weight:400", disabled: !canWrite, onclick: () => newNote() }, "새 메모"),
    h("button", { type: "button", class: "tbtn", style: "font-weight:600", disabled: !canWrite, onclick: newMeeting }, "새 회의")),
    h("div", { class: "scroll" }, h("div", { class: "home" }, h("h1", { class: "hhello" }, `${d.getMonth() + 1}월 ${d.getDate()}일 ${"일월화수목금토"[d.getDay()]}요일`), h("div", { class: "hgrid" }, left, right))));
}

/* ---------- 렌더 · 시작 ---------- */
function renderPane(full) {
  if (S.pane === "home") renderHome();
  else if (S.pane === "note") { const m = S.sel === "new" ? null : S.meetings.find(x => x.id === S.sel); if (m && isMeeting(m)) renderMeeting(full); else renderNote(full); }
  else if (S.pane === "todo") { if (full || !pane.querySelector(".tedit input:focus")) renderTodo(); }
  else if (S.pane === "rules") { if (full) renderRules(); }
  else if (S.pane === "board") renderBoard(full);
  else pane.replaceChildren(h("div", { class: "blank" }, h("div", {}, h("b", {}, "노트를 고르거나 새로 만드세요"), "적기만 하면 됩니다. 정리는 ✦ 정리 버튼이 합니다.")));
}
async function resolveNames() {
  if (!user) return;
  const ids = [...new Set(S.meetings.map(x => x.by).filter(Boolean))].filter(id => !(id in S.names));
  if (!ids.length) return;
  try { const ps = await user.profiles(ids); for (const id of ids) S.names[id] = (ps[id] && ps[id].name) || ""; } catch {}
}
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closePop();
  if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing || e.repeat) return;
  const t = e.target; if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
  if (e.code === "KeyN") { e.preventDefault(); newNote(); }
  if (S.pane === "board" && B.sel && (e.key === "Delete" || e.key === "Backspace")) { const i = S.ideas.find(x => x.id === B.sel); if (i && db && canWrite) { db.doc("ideas/" + i.id).delete().catch(() => {}); S.ideas = S.ideas.filter(x => x !== i); B.sel = null; drawBoard(); } }
});
window.addEventListener("pagehide", () => { flushMeeting(); flushTx(); flushNote(); flushInk(); });
document.addEventListener("visibilitychange", () => { if (document.hidden) { flushMeeting(); flushTx(); flushNote(); flushInk(); } });
async function boot() {
  const C = window.claude;
  if (!C || !C.use) { setStatus("저장소를 불러오지 못했습니다. 새로고침해 주세요", true); return; }
  [db, sample, dict, dl, user, assets] = await Promise.all(["db", "sample", "dictation", "downloads", "user", "assets"].map(n => C.use(n).catch(() => null)));
  if (user) { try { uid = await user.id(); if ((await user.can("data.write")) === false) canWrite = false; } catch {} }
  if (sample && sample.limits) { try { canImages = !!(await sample.limits()).images; } catch {} }
  if (!db) { setStatus("이 브라우저에 저장소를 만들지 못했습니다 (사생활 보호 모드인지 확인)", true); return; }
  setStatus("", false);
  loadPrefs();
  const timer = setTimeout(() => setStatus("저장소 응답을 기다리는 중…", true), 10000);
  const sub = (coll) => db.collection(coll).orderBy("createdAt", "desc").onSnapshot((snap) => {
    if (!snap.metadata.fromCache) { clearTimeout(timer); setStatus("", false); }
    const local = S[coll];
    S[coll] = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    if (coll === "meetings") for (const m of local) if (!S.meetings.some(x => x.id === m.id) && (m.id === N.id || m.id === M.id)) S.meetings.unshift(m);
    renderList();
    if (coll === "meetings" && S.pane === "note") renderPane(false);
    if (S.pane === "home" && !popEl) renderPane(false);
    if (coll === "actions" && S.pane === "todo") renderPane(false);
    if (coll === "ideas" && S.pane === "board" && !B.drag && !B.edit) renderPane(false);
    if (coll === "meetings") resolveNames();
  }, () => { clearTimeout(timer); setStatus("연결이 끊겼습니다. 새로고침해 주세요", true); });
  sub("meetings"); sub("actions"); sub("ideas");
  // 12/24 비서앱에서 ‘회의록 열기’ → ?m=<회의 id>
  const qm = new URLSearchParams(location.search).get("m");
  if (qm) { let n = 0; const t = setInterval(() => { n++; if (S.meetings.some(m => m.id === qm)) { clearInterval(t); go("note", qm); } else if (n > 60) clearInterval(t); }, 250); }
}
renderList(); renderPane(true); boot();
/* 새 버전이 배포되면, 녹음·정리 중이 아니고 회의를 펴 놓지 않았을 때 알아서 새로고침한다 (2026-12-06) */
(() => {
  const cur = (document.querySelector('script[src*="app.js?v="]') || {}).src || "";
  const v0 = (cur.match(/\?v=(\w+)/) || [])[1]; if (!v0 || !/^https:/.test(location.href)) return;
  let newer = null;
  const idle = () => !LV.on && !TX.busy && !N.busy && !Q.running && !popEl && S.pane !== "note" && !(window.MNW && MNW.recState && MNW.recState() !== "idle");
  const check = async () => {
    try {
      if (!newer) { const t = await (await fetch(location.pathname + "?nc=" + Date.now(), { cache: "no-store" })).text(); const v = (t.match(/app\.js\?v=(\w+)/) || [])[1]; if (v && v !== v0) newer = v; }
      if (newer && idle()) location.reload();
    } catch {}
  };
  setInterval(check, 5 * 60 * 1000);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") check(); });
})();
})();
