"use strict";

const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

let currentId = null;
let user = null;            // nome da conta logada (null = ninguém logado)
let toastTimer = null;

/* ------------------------------------------------------------ utilidades */
function toast(message) {
  const el = $("#toast");
  el.textContent = message;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 3500);
}

// Erro com a marca "auth": a sessão acabou e a tela de login já foi mostrada.
// Quem captura o erro não precisa (nem deve) mostrar outro aviso por cima.
class AuthError extends Error {
  constructor(message) { super(message); this.auth = true; }
}

async function api(method, url, body) {
  let res;
  try {
    res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (_) {
    // O navegador só diz "Failed to fetch": nem chegou a falar com o servidor.
    throw new Error("Sem conexão com o servidor. Ele está rodando? (python app.py)");
  }
  const data = await res.json().catch(() => ({}));
  // 401 em qualquer rota (menos o próprio login) = não há login ou a sessão expirou.
  if (res.status === 401 && url !== "/api/login") {
    showAuth("Sua sessão expirou. Entre de novo.");
    throw new AuthError(data.error || "Login required.");
  }
  if (!res.ok) throw new Error(data.error || `Erro ${res.status}`);
  return data;
}

// Mostra o erro, a não ser que ele seja o de sessão (a tela de login já avisou).
function fail(err) { if (!err.auth) toast(err.message); }

// Lembrar o último jogador é só uma comodidade: se o navegador bloquear, segue sem.
// A chave inclui a conta: num computador compartilhado, uma conta não vê o id da outra.
const lastKey = () => `ficha:last:${user}`;
function remember(id) { try { localStorage.setItem(lastKey(), id); } catch (_) { /* ok */ } }
function recall() { try { return localStorage.getItem(lastKey()); } catch (_) { return null; } }

/* ------------------------------------------------------------- login */
function showAuth(message) {
  user = null;
  currentId = null;
  $("#toolbar").hidden = true;
  $("#sheet").innerHTML = "";
  $("#auth").hidden = false;
  $("#auth-error").textContent = message || "";
  $("#a-pass").value = "";
  $("#a-user").focus();
}

function showApp() {
  $("#auth").hidden = true;
  $("#auth-error").textContent = "";
  $("#toolbar").hidden = false;
  $("#who").textContent = user;
}

// Pergunta ao servidor se já há login (o cookie da sessão decide) e mostra a tela certa.
async function boot() {
  try {
    const me = await api("GET", "/api/me");
    if (!me.username) { showAuth(""); return; }             // ninguém logado: tela de login
    user = me.username;
    showApp();
    await loadPlayers();
  } catch (err) {
    if (err.auth) return;                                   // a tela de login já está aberta
    $("#sheet").innerHTML =
      `<p class="empty">${esc(err.message)}<br><button type="button" id="btn-retry">Tentar de novo</button></p>`;
  }
}

/* --------------------------------------------------------------- dados */
async function loadPlayers(preferId) {
  const list = await api("GET", "/api/sheets");
  const select = $("#players");
  select.innerHTML = list.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join("");
  $("#btn-del").disabled = list.length === 0;

  if (list.length === 0) {
    currentId = null;
    $("#sheet").innerHTML =
      '<p class="empty">Nenhuma ficha ainda. Clique em “＋ Novo” para criar o primeiro jogador.</p>';
    return;
  }
  const wanted = [preferId, currentId, recall()].find((id) => id && list.some((p) => p.id === id));
  currentId = wanted || list[0].id;
  select.value = currentId;
  remember(currentId);
  await refresh();
}

async function refresh() {
  render(await api("GET", `/api/sheets/${currentId}`));
}

// Toda ação segue o mesmo caminho: pede ao servidor e redesenha com a resposta.
async function act(method, path, body) {
  if (!currentId) return false;
  try {
    render(await api(method, `/api/sheets/${currentId}${path}`, body));
    return true;
  } catch (err) {
    fail(err);
    if (err.auth) return false;        // sem login não há o que recarregar
    await refresh().catch(() => {});   // volta a tela ao que está salvo
    return false;
  }
}

/* --------------------------------------------------------------- tela */
function vital(which, label, cur, max) {
  const pct = max ? Math.round((100 * cur) / max) : 0;
  const buttons = [-5, -1, 1, 5].map((d) =>
    `<button type="button" data-act="vital" data-which="${which}" data-delta="${d}"
       aria-label="${d > 0 ? "Somar" : "Tirar"} ${Math.abs(d)} ${label}">${d > 0 ? "+" : ""}${d}</button>`
  ).join("");
  return `<div class="vital ${which}">
    <div class="vrow"><strong>${cur}/${max}</strong><span>${label}</span><span class="btns">${buttons}</span></div>
    <div class="bar"><i style="width:${pct}%"></i></div>
  </div>`;
}

// Redesenhar a ficha troca os elementos da página. Estas duas funções devolvem o
// que a pessoa estava fazendo: o foco do teclado e o texto digitado no formulário.
function dataSelector(el) {
  if (!el || el === document.body) return null;
  if (el.id) return `#${CSS.escape(el.id)}`;
  const parts = Object.entries(el.dataset).map(([k, val]) =>
    `[data-${k.replace(/[A-Z]/g, (m) => "-" + m.toLowerCase())}="${CSS.escape(val)}"]`);
  return parts.length ? `${el.tagName.toLowerCase()}${parts.join("")}` : null;
}

function captureUi() {
  const name = $("#i-name");
  return {
    focus: dataSelector(document.activeElement),
    typed: name ? { name: name.value, qty: $("#i-qty").value } : null,
  };
}

function restoreUi(ui) {
  if (ui.typed) { $("#i-name").value = ui.typed.name; $("#i-qty").value = ui.typed.qty; }
  const el = ui.focus && document.querySelector(ui.focus);
  if (el) el.focus({ preventScroll: true });
}

function render(v) {
  const ui = captureUi();
  const s = v.stats;
  const inv = v.inventory;
  const full = inv.total >= inv.max;

  const tags = [];
  if (s.in_crisis) tags.push("Em crise");
  v.conditions.filter((c) => c.active).forEach((c) => tags.push(c.label));

  const diceLine = (field) => v.attributes.map((a) => {
    const low = field === "current" && a.current < a.base;
    return `<span class="${low ? "low" : ""}">${a.icon} D${a[field]}</span>`;
  }).join(" | ");

  const chips = v.conditions.map((c) =>
    `<button type="button" class="chip ${c.active ? "on" : ""}" data-act="cond" data-key="${esc(c.key)}"
       aria-pressed="${c.active}">${esc(c.label)}</button>`).join("");

  const attrRows = v.attributes.map((a) => {
    const seg = a.options.map((o) =>
      `<button type="button" class="${o.points === a.points ? "on" : ""}" data-act="points"
         data-attr="${esc(a.key)}" data-value="${o.points}"
         aria-pressed="${o.points === a.points}">${o.points} · D${o.die}</button>`).join("");
    return `<div class="attr"><span class="alabel">${a.icon} ${esc(a.label)}</span><span class="seg">${seg}</span></div>`;
  }).join("");

  const slots = Array.from({ length: inv.max }, (_, i) => `<i class="${i < inv.total ? "full" : ""}"></i>`).join("");
  const items = inv.items.length
    ? `<ul class="items">${inv.items.map((it) => `<li>
        <span class="iname">${esc(it.name)}</span><b>×${it.quantity}</b>
        <span class="btns">
          <button type="button" data-act="item" data-op="remove" data-name="${esc(it.name)}" data-qty="1" aria-label="Tirar 1 ${esc(it.name)}">−</button>
          <button type="button" data-act="item" data-op="add" data-name="${esc(it.name)}" data-qty="1" aria-label="Adicionar 1 ${esc(it.name)}" ${full ? "disabled" : ""}>＋</button>
          <button type="button" class="danger" data-act="item" data-op="remove" data-name="${esc(it.name)}" data-qty="${it.quantity}" aria-label="Remover todos ${esc(it.name)}">✕</button>
        </span></li>`).join("")}</ul>`
    : '<p class="none">Inventário vazio.</p>';

  $("#sheet").innerHTML = `
  <article class="card">
    <div class="banner"><div class="tags">${tags.map((t) => `<span class="tag">${esc(t)}</span>`).join("")}</div></div>

    <h1><span class="hl hl-white">${esc(v.name)} (Nível ${v.level})</span></h1>
    <p class="sub">Jogador / Fábula Ultima</p>

    <p class="line">| ❤️ ${s.hp_max} PV | 💔 ${s.crisis} PV | 💧 ${s.mp_max} PM |</p>
    ${vital("hp", "❤️ PV", s.hp, s.hp_max)}
    ${vital("mp", "💧 PM", s.mp, s.mp_max)}

    <p class="line">Condições:</p>
    <div class="chips">${chips}</div>

    <p class="line">| ${diceLine("base")} |</p>
    <p class="line">| ${diceLine("current")} | <span class="muted">(Atuais)</span></p>

    <p class="line">| 🛡 ${s.armor} Defesa | 🔮 ${s.magic_armor} Defesa Mágica |</p>

    <h2 class="sec blue">Atributos</h2>
    <div class="body">
      <div class="profile">
        <label>Nome <input id="f-name" value="${esc(v.name)}" maxlength="40"></label>
        <label>Nível <input id="f-level" type="number" min="1" value="${v.level}"></label>
      </div>
      ${attrRows}
    </div>

    <h2 class="sec orange">Inventário (${inv.total}/${inv.max})</h2>
    <div class="body">
      <div class="slots" aria-hidden="true">${slots}</div>
      ${items}
      <form id="add-form">
        <input id="i-name" placeholder="Nome do item" maxlength="40" required aria-label="Nome do item">
        <input id="i-qty" type="number" min="1" value="1" aria-label="Quantidade">
        <button type="submit">Adicionar</button>
      </form>
    </div>
  </article>`;
  restoreUi(ui);
}

/* ------------------------------------------------------------- eventos */
document.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-act]");
  if (!btn || btn.disabled) return;
  const d = btn.dataset;
  if (d.act === "vital") act("POST", "/vitals", { [d.which]: Number(d.delta) });
  else if (d.act === "cond") act("PUT", `/conditions/${d.key}`, { active: !btn.classList.contains("on") });
  else if (d.act === "points") act("PATCH", "", { points: { [d.attr]: Number(d.value) } });
  else if (d.act === "item") act("POST", `/inventory/${d.op}`, { name: d.name, quantity: Number(d.qty) });
});

document.addEventListener("submit", async (e) => {
  if (e.target.id !== "add-form") return;
  e.preventDefault();
  const ok = await act("POST", "/inventory/add",
    { name: $("#i-name").value, quantity: Number($("#i-qty").value || 1) });
  // Só limpa o formulário se deu certo; num erro (inventário cheio) o texto fica.
  if (ok) { $("#i-name").value = ""; $("#i-qty").value = "1"; $("#i-name").focus(); }
});

document.addEventListener("change", async (e) => {
  if (e.target.id === "f-name") {
    await act("PATCH", "", { name: e.target.value });
    await loadPlayers(currentId).catch(fail);   // atualiza o nome na lista
  } else if (e.target.id === "f-level") {
    act("PATCH", "", { level: Number(e.target.value) });
  }
});

$("#players").addEventListener("change", (e) => {
  currentId = e.target.value;
  remember(currentId);
  refresh().catch(fail);
});

$("#btn-new").addEventListener("click", async () => {
  const name = prompt("Nome do novo jogador:");
  if (name === null) return;
  try {
    const created = await api("POST", "/api/sheets", { name });
    await loadPlayers(created.id);
  } catch (err) { fail(err); }
});

$("#btn-del").addEventListener("click", async () => {
  if (!currentId || !confirm("Excluir esta ficha? Não dá para desfazer.")) return;
  try {
    await api("DELETE", `/api/sheets/${currentId}`);
    currentId = null;
    await loadPlayers();
  } catch (err) { fail(err); }
});

/* --------------------------------------------------------- eventos do login */
$("#auth-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const mode = (e.submitter && e.submitter.dataset.mode) || "login";   // Enter = botão Entrar
  const buttons = e.target.querySelectorAll("button");
  buttons.forEach((b) => { b.disabled = true; });                      // a senha é conferida de propósito devagar
  $("#auth-error").textContent = "";
  try {
    const res = await api("POST", `/api/${mode}`,
      { username: $("#a-user").value, password: $("#a-pass").value });
    user = res.username;
    $("#a-pass").value = "";
    showApp();
    await loadPlayers();
  } catch (err) {
    if (!err.auth) $("#auth-error").textContent = err.message;
  } finally {
    buttons.forEach((b) => { b.disabled = false; });
  }
});

$("#btn-out").addEventListener("click", async () => {
  try { await api("POST", "/api/logout"); } catch (err) { if (!err.auth) { toast(err.message); return; } }
  showAuth("");
});

document.addEventListener("click", (e) => {
  if (e.target.id === "btn-retry") boot();
});

boot();
