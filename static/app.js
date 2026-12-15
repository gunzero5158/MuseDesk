const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const state = {
  config: null,
  mode: "t2v",
  frames: { first_frame: null, last_frame: null }, // {kind,url,name}
  refs: [], // {kind,url,name}
  page: 0,
  pageSize: 12,
  lastTasks: [],
};
const STATUS_TEXT = { queued: "排队中", running: "生成中", downloading: "转存中", succeeded: "已完成", failed: "失败" };
const SIZE_LIMIT = { image: 10, audio: 15, video: 50 }; // MB

function toast(msg, isErr = false) {
  const t = $("#toast");
  t.textContent = msg;
  t.className = "show" + (isErr ? " error" : "");
  clearTimeout(t._h);
  t._h = setTimeout(() => (t.className = ""), isErr ? 6000 : 2500);
}

async function api(path, opts = {}) {
  const init = { ...opts, headers: { ...(opts.headers || {}) } };
  if (opts.json !== undefined) {
    init.body = JSON.stringify(opts.json);
    init.headers["Content-Type"] = "application/json";
  }
  const r = await fetch(path, init);
  if (r.status === 401 && path !== "/api/login") {
    $("#dlgLogin").showModal();
    throw new Error("需要登录");
  }
  let data;
  try { data = await r.json(); } catch { data = null; }
  if (!r.ok) {
    let d = data?.detail;
    if (Array.isArray(d)) d = d.map((e) => `${(e.loc || []).join(".")}: ${e.msg}`).join("; ");
    throw new Error(d || `HTTP ${r.status}`);
  }
  return data;
}

/* ------------------------------------------------------------------ 配置 */
function currentModel() {
  return state.config.models.find((m) => m.id === $("#model").value) || state.config.models[0];
}

function fillSelect(sel, items, keep) {
  const old = keep ? sel.value : null;
  sel.innerHTML = items.map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join("");
  if (old && items.some(([v]) => v === old)) sel.value = old;
}

async function loadConfig() {
  state.config = await api("/api/config");
  const c = state.config;
  const saved = localStorage.getItem("sdw_model");
  fillSelect($("#model"), c.models.map((m) => [m.id, m.label]), true);
  if (saved && c.models.some((m) => m.id === saved) && !$("#model")._init) $("#model").value = saved;
  $("#model")._init = true;
  fillSelect($("#ratio"), c.ratios.map((r) => [r, r === "adaptive" ? "adaptive（自适应）" : r]), true);
  if (!$("#ratio")._init) { $("#ratio").value = "16:9"; $("#ratio")._init = true; }
  const b = $("#connBadge");
  if (c.settings.has_key) {
    b.textContent = `已配置 · ${c.settings.protocol === "ark" ? "方舟格式" : "OpenAI 格式"}`;
    b.className = "badge ok";
  } else {
    b.textContent = "未配置 Key";
    b.className = "badge warn";
  }
  onModelChange();
}

function onModelChange() {
  const m = currentModel();
  localStorage.setItem("sdw_model", m.id);
  fillSelect($("#resolution"), m.resolutions.map((r) => [r, r]), true);
  if (!m.resolutions.includes($("#resolution").value)) $("#resolution").value = m.resolutions.includes("720p") ? "720p" : m.resolutions[0];
  const d = $("#duration");
  d.min = m.duration[0];
  d.max = m.duration[1];
  if (+d.value > m.duration[1]) d.value = m.duration[1];
  if (+d.value < m.duration[0]) d.value = m.duration[0];
  const defaults=typeof config!=="undefined" && config?.profiles[$("#route").value]?.params?.[m.id]
  if(defaults){
    if(defaults.duration){
      $("#autoDuration").checked=false
      d.disabled=false
      d.value=Math.min(+d.max,Math.max(+d.min,defaults.duration))
    }
    if(m.resolutions.includes(defaults.resolution))$("#resolution").value=defaults.resolution
    if(state.config.ratios.includes(defaults.ratio))$("#ratio").value=defaults.ratio
  }
  $("#modelHint").textContent =
    `时长 ${m.duration[0]}–${m.duration[1]} 秒 · 分辨率 ${m.resolutions.join("/")} · 参考素材上限 ${m.max_images} 图 / ${m.max_videos} 视频 / ${m.max_audios} 音频` +
    (m.audio_only ? " · 支持纯音频参考" : "") + (m.custom ? " · 自定义模型，限制以中转站为准" : "");
  $("#mediaLimit").textContent = `（上限 ${m.max_images} 图 / ${m.max_videos} 视频 / ${m.max_audios} 音频）`;
}

/* ------------------------------------------------------------------ 模式与素材 */
function setMode(mode) {
  state.mode = mode;
  document.querySelectorAll("#modeSeg button").forEach((b) => b.classList.toggle("on", b.dataset.mode === mode));
  $("#mediaRow").hidden = mode === "t2v";
  $("#frameBox").hidden = !(mode === "i2v" || mode === "flf");
  $("#lastSlot").hidden = mode !== "flf";
  $("#frameBox").style.gridTemplateColumns = mode === "flf" ? "1fr 1fr" : "1fr";
  $("#refBox").hidden = mode !== "ref";
  if (mode === "i2v" || mode === "flf") {
    if ($("#ratio").value !== "adaptive" && !state._ratioTouched) $("#ratio").value = "adaptive";
  }
}

function readFile(file) {
  return new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onload = () => res(fr.result);
    fr.onerror = rej;
    fr.readAsDataURL(file);
  });
}

function kindOf(file) {
  if (file.type.startsWith("image/")) return "image";
  if (file.type.startsWith("video/")) return "video";
  if (file.type.startsWith("audio/")) return "audio";
  return null;
}

async function fileToMedia(file, forceKind) {
  const kind = forceKind || kindOf(file);
  if (!kind) throw new Error(`不支持的文件类型：${file.name}`);
  if (kind === "video") throw new Error("参考视频接口只接受公网 URL，请先上传到图床/对象存储后粘贴链接");
  if (file.size > SIZE_LIMIT[kind] * 1024 * 1024) throw new Error(`${file.name} 超过 ${SIZE_LIMIT[kind]}MB`);
  return { kind, url: await readFile(file), name: file.name };
}

function guessKindFromUrl(u) {
  const p = u.split("?")[0].toLowerCase();
  if (/\.(mp4|mov|webm|m4v)$/.test(p)) return "video";
  if (/\.(mp3|wav|m4a|aac|ogg|flac)$/.test(p)) return "audio";
  return null;
}

function renderFrames() {
  document.querySelectorAll("#frameBox .slot").forEach((slot) => {
    const role = slot.dataset.role;
    const it = state.frames[role];
    const title = role === "first_frame" ? "首帧" : "尾帧";
    if (it) {
      slot.innerHTML = `<img src="${esc(it.url)}" alt="" /><div class="slot-title">${title} · ${esc(it.name || "链接")}</div><button class="x" type="button">×</button>`;
      slot.querySelector(".x").onclick = (e) => { e.stopPropagation(); state.frames[role] = null; renderFrames(); };
    } else {
      slot.innerHTML = `<div class="slot-title">点击或拖入${title}图片</div><input placeholder="或粘贴图片 URL 后回车" />`;
      const inp = slot.querySelector("input");
      inp.onclick = (e) => e.stopPropagation();
      inp.onkeydown = (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          const v = inp.value.trim();
          if (!/^https?:\/\//.test(v)) return toast("请填写 http(s) 链接", true);
          state.frames[role] = { kind: "image", url: v, name: "" };
          renderFrames();
        }
      };
    }
  });
}

function bindSlots() {
  document.querySelectorAll("#frameBox .slot").forEach((slot) => {
    const role = slot.dataset.role;
    const pick = async (file) => {
      try {
        state.frames[role] = await fileToMedia(file, "image");
        renderFrames();
      } catch (e) { toast(e.message, true); }
    };
    slot.onclick = () => {
      if (state.frames[role]) return;
      const fi = document.createElement("input");
      fi.type = "file"; fi.accept = "image/*";
      fi.onchange = () => fi.files[0] && pick(fi.files[0]);
      fi.click();
    };
    slot.ondragover = (e) => { e.preventDefault(); slot.classList.add("drag"); };
    slot.ondragleave = () => slot.classList.remove("drag");
    slot.ondrop = (e) => { e.preventDefault(); slot.classList.remove("drag"); e.dataTransfer.files[0] && pick(e.dataTransfer.files[0]); };
  });
}

function renderRefs() {
  const cnt = { image: 0, video: 0, audio: 0 };
  const label = { image: "图片", video: "视频", audio: "音频" };
  $("#mediaList").innerHTML = state.refs.map((m, i) => {
    cnt[m.kind]++;
    const tag = `[${label[m.kind]}${cnt[m.kind]}]`;
    let preview;
    if (m.kind === "image") preview = `<img src="${esc(m.url)}" alt="" />`;
    else if (m.kind === "video") preview = `<div class="icon">🎞️</div>`;
    else preview = `<div class="icon">🎵</div>`;
    return `<div class="media-item">${preview}<span class="tag">${tag}</span><span title="${esc(m.name || m.url)}">${esc((m.name || m.url).slice(0, 22))}</span><button class="x" type="button" data-i="${i}">×</button></div>`;
  }).join("");
  $("#mediaList").querySelectorAll(".x").forEach((b) => (b.onclick = () => { state.refs.splice(+b.dataset.i, 1); renderRefs(); }));
}

function addRef(item) {
  const m = currentModel();
  const n = state.refs.filter((r) => r.kind === item.kind).length;
  const max = { image: m.max_images, video: m.max_videos, audio: m.max_audios }[item.kind];
  if (n >= max) return toast(`当前模型最多 ${max} 个${{ image: "图片", video: "视频", audio: "音频" }[item.kind]}`, true);
  state.refs.push(item);
  renderRefs();
}

/* ------------------------------------------------------------------ 构造请求 */
function buildRequest() {
  const m = currentModel();
  const media = [];
  if (state.mode === "i2v" || state.mode === "flf") {
    if (!state.frames.first_frame) throw new Error("请提供首帧图片");
    media.push({ ...state.frames.first_frame, role: "first_frame" });
    if (state.mode === "flf") {
      if (!state.frames.last_frame) throw new Error("请提供尾帧图片");
      media.push({ ...state.frames.last_frame, role: "last_frame" });
    }
  } else if (state.mode === "ref") {
    if (!state.refs.length) throw new Error("请至少添加一个参考素材");
    const kinds = new Set(state.refs.map((r) => r.kind));
    if (!m.audio_only && kinds.size === 1 && kinds.has("audio")) throw new Error("该模型不支持纯音频参考，请至少加一张图片或一个视频");
    for (const r of state.refs) media.push({ ...r, role: `reference_${r.kind}` });
  }
  const prompt = $("#prompt").value.trim();
  if (!prompt && !media.length) throw new Error("请填写提示词");

  let extra = {};
  const ex = $("#extra").value.trim();
  if (ex) {
    try { extra = JSON.parse(ex); } catch { throw new Error("额外参数不是合法 JSON"); }
  }
  const auto = $("#autoDuration").checked;
  const dur = parseInt($("#duration").value, 10);
  if (!auto && (isNaN(dur) || dur < m.duration[0] || dur > m.duration[1])) throw new Error(`时长需在 ${m.duration[0]}–${m.duration[1]} 秒`);
  const seedV = $("#seed").value.trim();
  return {
    model: m.id, profile: $("#route").value,
    prompt,
    media,
    ratio: $("#ratio").value,
    resolution: $("#resolution").value,
    duration: auto ? -1 : dur,
    seed: seedV === "" ? null : parseInt(seedV, 10),
    generate_audio: $("#generateAudio").checked,
    watermark: $("#watermark").checked,
    return_last_frame: $("#returnLastFrame").checked,
    camera_fixed: $("#cameraFixed").checked ? true : null,
    extra,
  };
}

function previewBody(req) {
  // 与后端 build_ark_body 一致，只用于展示
  const content = [];
  if (req.prompt) content.push({ type: "text", text: req.prompt });
  for (const m of req.media) {
    const t = `${m.kind}_url`;
    const url = m.url.startsWith("data:") ? `[base64 ${Math.round(m.url.length * 0.75 / 1024)} KB]` : m.url;
    content.push({ type: t, [t]: { url }, role: m.role });
  }
  const body = { model: req.model, content };
  for (const k of ["ratio", "resolution", "duration", "seed", "generate_audio", "watermark", "return_last_frame", "camera_fixed"]) {
    if (req[k] !== null && req[k] !== undefined && req[k] !== "") body[k] = req[k];
  }
  return { ...body, ...req.extra };
}

async function submit() {
  let req;
  try { req = buildRequest(); } catch (e) { return toast(e.message, true); }
  const n = $("#batchToggle").checked ? Math.max(1, Math.min(10, parseInt($("#batchN").value, 10) || 1)) : 1;
  const btn = $("#btnSubmit");
  btn.disabled = true;
  btn.textContent = "提交中…";
  let ok = 0;
  try {
    for (let i = 0; i < n; i++) {
      await api("/api/tasks", { method: "POST", json: req });
      ok++;
    }
    toast(n > 1 ? `已提交 ${ok} 个任务` : "任务已提交，生成通常需要 1–10 分钟");
  } catch (e) {
    toast((ok ? `已提交 ${ok} 个，之后失败：` : "提交失败：") + e.message, true);
  } finally {
    btn.disabled = false;
    btn.textContent = "🚀 生成视频";
    state.page = 0;
    loadTasks();
  }
}

/* ------------------------------------------------------------------ 任务列表 */
function fmtTime(t) {
  if (!t) return "";
  const d = new Date(t * 1000);
  return d.toLocaleString(document.documentElement.lang, { hour12: false });
}
function fmtDur(a, b) {
  if (!a) return "";
  const s = Math.round((b || Date.now() / 1000) - a);
  return s < 60 ? `${s} 秒` : `${Math.floor(s / 60)} 分 ${s % 60} 秒`;
}

function taskCard(t) {
  const p = t.params || {};
  let top;
  if (t.has_video) {
    top = `<video src="/api/tasks/${t.id}/video" controls preload="metadata" playsinline></video>`;
  } else if (t.status === "failed") {
    top = `<div class="ph">❌<div class="errmsg">${esc(t.error || "失败")}</div></div>`;
  } else if (t.status === "succeeded") {
    top = `<div class="ph">⚠️<div class="errmsg">${esc(t.error || "本地文件缺失")}</div></div>`;
  } else {
    top = `<div class="ph"><div class="spinner"></div><div>${STATUS_TEXT[t.status] || t.status} · 已用 <span class="elapsed" data-t="${t.created_at}">${fmtDur(t.created_at)}</span></div>${t.error ? `<div class="errmsg">${esc(t.error)}</div>` : ""}</div>`;
  }
  const modelLabel = (state.config?.models.find((m) => m.id === t.model)?.label) || t.model;
  const metaParts = [modelLabel, p.ratio, p.resolution, p.duration === -1 ? "自动时长" : (p.duration ? `${p.duration}s` : (p.seconds ? `${p.seconds}s` : ""))].filter(Boolean);
  const ops = []; if(t.has_video) ops.push(`<button class="small" onclick="toDrive('/api/tasks/${t.id}/video','${t.id}.mp4')">存入 Drive</button>`);
  if (t.has_video) ops.push(`<a href="/api/tasks/${t.id}/video?download=1"><button class="small primary" type="button">⬇ 下载视频</button></a>`);
  if (t.has_last_frame) ops.push(`<a href="/api/tasks/${t.id}/last_frame?download=1"><button class="small ghost" type="button">尾帧图</button></a>`);
  if (!t.has_video && t.remote_video_url) ops.push(`<a href="${esc(t.remote_video_url)}" target="_blank" rel="noopener"><button class="small ghost" type="button">远程链接</button></a>`);
  if (t.status !== "succeeded" || !t.has_video) ops.push(`<button class="small ghost" data-act="refresh" data-id="${t.id}">刷新</button>`);
  ops.push(`<button class="small ghost" data-act="detail" data-id="${t.id}">详情</button>`);
  ops.push(`<button class="small ghost danger" data-act="del" data-id="${t.id}">删除</button>`);
  return `<div class="task">
    ${top}
    <div class="body">
      <div><span class="st ${t.status}">${STATUS_TEXT[t.status] || t.status}</span> <span class="meta">${esc(metaParts.join(" · "))}</span></div>
      <div class="prompt" title="${esc(t.prompt)}">${esc(t.prompt) || '<span class="muted">（无提示词）</span>'}</div>
      <div class="meta">${fmtTime(t.created_at)}${t.finished_at ? ` · 耗时 ${fmtDur(t.created_at, t.finished_at)}` : ""}</div>
      <div class="ops">${ops.join("")}</div>
    </div>
  </div>`;
}

async function loadTasks(silent = false) {
  try {
    const st = $("#statusFilter").value;
    const data = await api(`/api/tasks?limit=${state.pageSize}&offset=${state.page * state.pageSize}&status=${encodeURIComponent(st)}`);
    // 避免正在播放的视频被刷新打断：内容没变就不重绘
    const sig = JSON.stringify(data.items.map((t) => [t.id, t.status, t.has_video, t.error]));
    if (sig !== state._sig) {
      state._sig = sig;
      state.lastTasks = data.items;
      $("#taskList").innerHTML = data.items.length ? data.items.map(taskCard).join("") : `<div class="empty">还没有任务，在左侧填写参数后点「生成视频」</div>`;
    }
    const pages = Math.max(1, Math.ceil(data.total / state.pageSize));
    $("#pageInfo").textContent = `第 ${state.page + 1}/${pages} 页 · 共 ${data.total} 条`;
    $("#btnPrev").disabled = state.page === 0;
    $("#btnNext").disabled = state.page + 1 >= pages;
  } catch (e) {
    if (!silent) toast(e.message, true);
  }
}

async function onTaskAction(e) {
  const b = e.target.closest("button[data-act]");
  if (!b) return;
  const id = b.dataset.id;
  try {
    if (b.dataset.act === "refresh") {
      b.disabled = true;
      await api(`/api/tasks/${id}/refresh`, { method: "POST" });
      state._sig = null;
      loadTasks();
    } else if (b.dataset.act === "del") {
      if (!ui.confirm("确定删除该任务及本地视频文件？")) return;
      await api(`/api/tasks/${id}`, { method: "DELETE" });
      state._sig = null;
      loadTasks();
    } else if (b.dataset.act === "detail") {
      const d = await api(`/api/tasks/${id}`);
      $("#detailBox").textContent = JSON.stringify(d, null, 2);
      $("#dlgDetail")._task = d;
      $("#dlgDetail").showModal();
    }
  } catch (err) {
    toast(err.message, true);
    b.disabled = false;
  }
}

function reuseParams(t) {
  const p = t.params || {};
  if (state.config.models.some((m) => m.id === t.model)) $("#model").value = t.model;
  onModelChange();
  $("#prompt").value = t.prompt || "";
  $("#promptCount").textContent = `${$("#prompt").value.length} 字`;
  if (p.ratio) $("#ratio").value = p.ratio;
  if (p.resolution) $("#resolution").value = p.resolution;
  if (p.duration === -1) $("#autoDuration").checked = true;
  else if (p.duration) { $("#autoDuration").checked = false; $("#duration").value = p.duration; }
  $("#duration").disabled = $("#autoDuration").checked;
  $("#seed").value = p.seed ?? "";
  if (p.generate_audio !== undefined) $("#generateAudio").checked = !!p.generate_audio;
  if (p.watermark !== undefined) $("#watermark").checked = !!p.watermark;
  if (p.return_last_frame !== undefined) $("#returnLastFrame").checked = !!p.return_last_frame;
  $("#cameraFixed").checked = !!p.camera_fixed;
  // 素材中只有 URL 的能恢复（base64 未保存）
  const items = (Array.isArray(p.content) ? p.content : []).filter((c) => c.type !== "text");
  const restorable = items.filter((c) => /^https?:/.test(c[c.type]?.url || ""));
  state.frames = { first_frame: null, last_frame: null };
  state.refs = [];
  for (const c of restorable) {
    const kind = c.type.replace("_url", "");
    const it = { kind, url: c[c.type].url, name: "" };
    if (c.role === "first_frame" || c.role === "last_frame") state.frames[c.role] = it;
    else state.refs.push(it);
  }
  if (state.frames.last_frame) setMode("flf");
  else if (state.frames.first_frame) setMode("i2v");
  else if (state.refs.length) setMode("ref");
  else setMode(items.length ? state.mode : "t2v");
  renderFrames();
  renderRefs();
  if (restorable.length < items.length) toast("本地上传的素材（base64）没有保存，需要重新选择", true);
}

/* ------------------------------------------------------------------ 设置 */
function openSettings() {
  const s = state.config.settings;
  $("#sProtocol").value = s.protocol;
  $("#sBase").value = s.base_url;
  $("#sKey").value = "";
  $("#sKeyMasked").textContent = s.api_key_masked || "未设置";
  $("#sModels").value = (s.custom_models || []).join("\n");
  $("#sEffective").textContent = s.effective_base + (s.protocol === "ark" ? "/contents/generations/tasks" : "/videos");
  $("#testResult").textContent = state.config.settings_locked ? "设置已被锁定（SETTINGS_LOCKED），只能通过 .env 修改。" : "";
  $("#btnSaveSettings").disabled = state.config.settings_locked;
  $("#dlgSettings").showModal();
}

async function saveSettings() {
  try {
    state.config = await api("/api/settings", {
      method: "POST",
      json: {
        base_url: $("#sBase").value.trim(),
        protocol: $("#sProtocol").value,
        api_key: $("#sKey").value.trim() || null,
        custom_models: $("#sModels").value.split("\n").map((s) => s.trim()).filter(Boolean),
      },
    });
    await loadConfig(); await loadStudio();
    openSettings();
    $("#testResult").textContent = "已保存。";
    toast("设置已保存");
  } catch (e) { toast(e.message, true); }
}

async function testConn() {
  $("#testResult").textContent = "测试中…（请先保存设置）";
  try {
    const r = await api("/api/settings/test", { method: "POST" });
    $("#testResult").innerHTML = `${r.ok ? "✅" : "❌"} ${esc(r.message)}<br><span class="muted">${esc(r.url)}</span>`;
  } catch (e) { $("#testResult").textContent = "❌ " + e.message; }
}

/* ------------------------------------------------------------------ 初始化 */
async function init() {
  const a = await api("/api/auth");
  if (a.need_password && !a.logged_in) {
    $("#dlgLogin").showModal();
    return;
  }
  await loadConfig();
  await loadStudio();
  loadTasks();
  setInterval(() => loadTasks(true), 5000);
  setInterval(() => document.querySelectorAll(".elapsed").forEach((el) => (el.textContent = fmtDur(+el.dataset.t))), 1000);
}

$("#model").onchange = onModelChange;
$("#ratio").onchange = () => (state._ratioTouched = true);
document.querySelectorAll("#modeSeg button").forEach((b) => (b.onclick = () => setMode(b.dataset.mode)));
$("#prompt").oninput = () => ($("#promptCount").textContent = `${$("#prompt").value.length} 字`);
$("#autoDuration").onchange = () => ($("#duration").disabled = $("#autoDuration").checked);
$("#btnDice").onclick = () => ($("#seed").value = Math.floor(Math.random() * 2 ** 31));
$("#btnAddUrl").onclick = () => {
  const u = $("#addUrl").value.trim();
  if (!/^https?:\/\//.test(u)) return toast("请填写 http(s) 链接", true);
  addRef({ kind: guessKindFromUrl(u) || $("#addKind").value, url: u, name: "" });
  $("#addUrl").value = "";
};
$("#addUrl").onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); $("#btnAddUrl").click(); } };
$("#btnAddFile").onclick = () => {
  const k = $("#addKind").value;
  if (k === "video") return toast("参考视频接口只接受公网 URL，请粘贴链接", true);
  $("#fileInput").accept = k + "/*";
  $("#fileInput").click();
};
$("#fileInput").onchange = async () => {
  for (const f of $("#fileInput").files) {
    try { addRef(await fileToMedia(f)); } catch (e) { toast(e.message, true); }
  }
  $("#fileInput").value = "";
};
$("#btnPreview").onclick = () => {
  try {
    const box = $("#previewBox");
    box.textContent = JSON.stringify(previewBody(buildRequest()), null, 2);
    box.hidden = false;
  } catch (e) { toast(e.message, true); }
};
$("#btnSubmit").onclick = submit;
$("#btnSettings").onclick = openSettings;
$("#btnSaveSettings").onclick = saveSettings;
$("#dlgSettings form").onsubmit = (e) => {
  if (e.submitter?.value !== "cancel") { e.preventDefault(); if (!state.config?.settings_locked) saveSettings(); }
};
$("#dlgLogin").oncancel = (e) => e.preventDefault();
$("#btnTest").onclick = testConn;
$("#sProtocol").onchange = () => {
  const b = $("#sBase");
  if ($("#sProtocol").value === "openai") b.value = b.value.replace(/\/api\/v3\/?$/, "/v1");
  else b.value = b.value.replace(/\/v1\/?$/, "/api/v3");
};
$("#btnReload").onclick = () => { state._sig = null; loadTasks(); };
$("#statusFilter").onchange = () => { state.page = 0; state._sig = null; loadTasks(); };
$("#btnPrev").onclick = () => { state.page = Math.max(0, state.page - 1); state._sig = null; loadTasks(); };
$("#btnNext").onclick = () => { state.page++; state._sig = null; loadTasks(); };
$("#taskList").onclick = onTaskAction;
$("#btnReuse").onclick = () => { reuseParams($("#dlgDetail")._task); $("#dlgDetail").close(); window.scrollTo(0, 0); };
$("#loginForm").onsubmit = async (e) => {
  e.preventDefault();
  try {
    await api("/api/login", { method: "POST", json: { password: $("#loginPwd").value } });
    $("#dlgLogin").close();
    init();
  } catch (err) { $("#loginErr").textContent = err.message; }
};

bindSlots();
renderFrames();
setMode("t2v");
window.addEventListener("DOMContentLoaded", () => init().catch((e) => toast(e.message, true)));


