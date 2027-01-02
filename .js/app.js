/**
 * Telas do Gravitas: entrar, lista de fichas e ficha.
 *
 * Nenhuma regra de jogo mora aqui: dados, PV/PM, condições e limite de itens vêm prontos da
 * API (gravitas-client.js). Este arquivo só desenha o que a API devolve e manda de volta o
 * que o jogador fez.
 *
 * Todo texto é criado com o helper `h` (dom.js), que nunca usa innerHTML.
 */
import { ApiError } from "./gravitas-client.js";
import { makeH } from "./dom.js";
import { translate } from "./messages.js";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const DELTAS = [-5, -1, 1, 5];

export function init({ api, doc = document, slowAfterMs = 4000, pollMs = 3000 }) {
  const h = makeH(doc);
  const root = doc.getElementById("app");
  const statusEl = doc.getElementById("status");
  const noticeEl = doc.getElementById("notice");

  const state = {
    view: "loading", // loading | auth | list | sheet | campaigns | campaign
    mode: "login", // login | register (na tela de entrada)
    user: null,
    sheets: [],
    sheet: null, // a ficha aberta, como a API devolveu (service.view)
    confirmDelete: false,
    busy: false,
    draft: { username: "", sheetName: "", itemName: "", itemQty: "1", campName: "", campCode: "", npcName: "" }, // o que foi digitado
    // campanhas (só existem se a API tiver /api/campaigns; senão as abas nem aparecem)
    campaignsOn: false,
    campaigns: [], // as campanhas de que a pessoa participa
    campaign: null, // a campanha aberta, como a API devolveu
    fromCampaign: null, // id da campanha de onde o mestre abriu a ficha de um NPC (para o botão voltar)
    confirm: null, // qual ação de risco está esperando "Sim" (ex.: "leave", "kick:ana")
    live: true, // a última atualização automática deu certo?
  };
  let timer = null; // atualização automática da campanha aberta
  let polling = false;
  let lastJson = ""; // o último JSON da campanha: só redesenha se mudou

  // ------------------------------------------------------------- avisos e chamadas
  function showNotice(text) {
    noticeEl.textContent = text;
    noticeEl.hidden = !text;
  }

  function showStatus(text) {
    statusEl.textContent = text;
    statusEl.hidden = !text;
  }

  function fail(err) {
    if (err instanceof ApiError && err.status === 401 && state.user) {
      // a sessão acabou no meio do uso: volta para a entrada
      resetSession();
      state.mode = "login";
      state.view = "auth";
      render();
      showNotice("Sua sessão expirou. Entre de novo.");
      return;
    }
    let message = translate(err);
    // sem conexão: diz qual endereço foi tentado (ajuda a ver se a API está no ar e é a certa)
    if (err instanceof ApiError && err.status === 0) message += ` (API: ${api.baseUrl})`;
    showNotice(message);
  }

  /** Roda uma ação que fala com a API: um clique por vez, com aviso de carregando e de erro. */
  async function run(action) {
    if (state.busy) return;
    state.busy = true;
    root.setAttribute("aria-busy", "true");
    showNotice("");
    const loading = setTimeout(() => showStatus("Carregando…"), 400);
    const slow = setTimeout(
      () => showStatus("Conectando ao servidor… no plano gratuito ele pode levar até 1 minuto para acordar."),
      slowAfterMs,
    );
    try {
      await action();
    } catch (err) {
      fail(err);
    } finally {
      clearTimeout(loading);
      clearTimeout(slow);
      state.busy = false;
      root.setAttribute("aria-busy", "false");
      showStatus("");
    }
  }

  /** Muda a ficha aberta: `request` devolve a ficha nova (o que a API respondeu). */
  function change(request) {
    return run(async () => {
      state.sheet = await request();
      render();
    });
  }

  function resetSession() {
    state.user = null;
    state.sheet = null;
    state.sheets = [];
    state.campaignsOn = false;
    state.campaigns = [];
    state.campaign = null;
    state.fromCampaign = null;
    state.confirm = null;
  }

  async function loadSheets() {
    state.sheets = await api.listSheets();
    state.sheet = null;
    state.fromCampaign = null;
    state.confirmDelete = false;
    await detectCampaigns();
    state.view = "list";
    render();
  }

  /** A API hospedada pode ainda não ter campanhas (404): nesse caso as abas ficam escondidas. */
  async function detectCampaigns() {
    try {
      state.campaigns = await api.listCampaigns();
      state.campaignsOn = true;
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) throw err; // sessão acabou: o resto trata
      state.campaignsOn = false;
    }
  }

  function openSheet(id) {
    return run(async () => {
      state.sheet = await api.getSheet(id);
      state.confirmDelete = false;
      state.view = "sheet";
      render();
    });
  }

  function logout() {
    api.logout();
    resetSession();
    state.mode = "login";
    state.view = "auth";
    showNotice("");
    render();
  }

  // ------------------------------------------------------------------- campanhas
  function setCampaign(data) {
    state.campaign = data;
    lastJson = JSON.stringify(data);
  }

  async function openCampaigns() {
    const [campaigns, sheets] = await Promise.all([api.listCampaigns(), api.listSheets()]);
    state.campaigns = campaigns;
    state.sheets = sheets;
    state.campaign = null;
    state.sheet = null;
    state.fromCampaign = null;
    state.confirm = null;
    state.view = "campaigns";
    render();
  }

  async function openCampaign(id) {
    setCampaign(await api.getCampaign(id));
    state.sheet = null;
    state.fromCampaign = null;
    state.confirm = null;
    state.live = true;
    state.view = "campaign";
    render();
  }

  /** Roda uma ação do mestre/jogador na campanha aberta e já mostra o resultado salvo. */
  function campaignChange(request) {
    return run(async () => {
      state.confirm = null;
      await request();
      setCampaign(await api.getCampaign(state.campaign.id));
      render();
    });
  }

  /** Volta para o lugar de onde a ficha foi aberta: a campanha (ficha de NPC) ou a lista de fichas. */
  function backFromSheet() {
    const campaignId = state.fromCampaign;
    return run(campaignId ? () => openCampaign(campaignId) : loadSheets);
  }

  function setLive(ok) {
    state.live = ok;
    const el = doc.getElementById("live");
    if (el) {
      el.textContent = ok ? "● ao vivo" : "● sem conexão";
      el.classList.toggle("off", !ok);
    }
  }

  // Atualização automática: a cada poucos segundos pergunta ao servidor, mas só enquanto a campanha
  // está na tela e a aba do navegador está visível; e só redesenha se algo mudou.
  function startPolling() {
    if (timer || !pollMs) return;
    timer = setInterval(tick, pollMs);
    if (timer.unref) timer.unref(); // não segura o processo (testes em Node)
  }

  function stopPolling() {
    if (timer) clearInterval(timer);
    timer = null;
  }

  async function tick() {
    if (state.view !== "campaign" || state.busy || polling || doc.hidden) return;
    const id = state.campaign.id;
    polling = true;
    try {
      const data = await api.getCampaign(id);
      if (state.view !== "campaign" || state.campaign.id !== id || state.busy) return;
      setLive(true);
      const json = JSON.stringify(data);
      if (json === lastJson) return;
      const active = doc.activeElement;
      // não atrapalha quem está digitando ou com um seletor aberto: tenta de novo no próximo ciclo
      if (active && root.contains(active) && ["INPUT", "SELECT", "TEXTAREA"].includes(active.tagName)) return;
      setCampaign(data);
      render();
    } catch (err) {
      if (!(err instanceof ApiError)) return;
      if (err.status === 401) fail(err);
      else if (err.status === 404) {
        // apagaram a campanha ou tiraram você dela
        await openCampaigns().catch(() => {});
        showNotice("Esta campanha não existe mais ou você não faz mais parte dela.");
      } else setLive(false);
    } finally {
      polling = false;
    }
  }

  // ------------------------------------------------------------------------ telas
  function topbar() {
    return h("header", { class: "topbar" },
      h("span", { class: "brand" }, "Gravitas"),
      h("span", { class: "muted user" }, state.user),
      h("button", { type: "button", class: "ghost", onClick: logout }, "Sair"));
  }

  /** Abas Fichas | Campanhas (só quando a API tem campanhas). */
  function nav(active) {
    if (!state.campaignsOn) return null;
    const tab = (view, label, action) => h("button", {
      type: "button", class: "tab", "aria-pressed": String(active === view), onClick: () => run(action),
    }, label);
    return h("div", { class: "row tabs" }, tab("list", "Fichas", loadSheets), tab("campaigns", "Campanhas", openCampaigns));
  }

  function authView() {
    const register = state.mode === "register";
    const username = h("input", {
      type: "text", name: "username", value: state.draft.username, autocomplete: "username",
      autocapitalize: "none", spellcheck: "false", maxlength: "20", required: true,
      onInput: (e) => { state.draft.username = e.target.value; },
    });
    const password = h("input", {
      type: "password", name: "password", maxlength: "32", required: true,
      autocomplete: register ? "new-password" : "current-password",
    });
    const tab = (mode, label) => h("button", {
      type: "button", class: "tab", "aria-pressed": String(state.mode === mode),
      onClick: () => { state.mode = mode; showNotice(""); render(); },
    }, label);

    return h("section", { class: "card stack auth" },
      h("h1", {}, "Gravitas"),
      h("p", { class: "muted" }, "Ficha de personagem de Fabula Ultima"),
      h("div", { class: "row tabs" }, tab("login", "Entrar"), tab("register", "Criar conta")),
      h("form", {
        class: "stack",
        onSubmit: (e) => {
          e.preventDefault();
          run(async () => {
            state.user = register
              ? await api.register(username.value, password.value)
              : await api.login(username.value, password.value);
            state.draft.username = "";
            await loadSheets();
          });
        },
      },
      h("label", {}, "Usuário", username),
      h("label", {}, "Senha", password),
      register ? h("p", { class: "muted small" }, "Usuário: 3 a 20 letras, números ou _. Senha: 8 a 32 caracteres.") : null,
      h("button", { type: "submit", class: "primary" }, register ? "Criar conta" : "Entrar")));
  }

  function listView() {
    const name = h("input", {
      type: "text", name: "sheetName", placeholder: "Nome do jogador", maxlength: "60",
      value: state.draft.sheetName, "aria-label": "Nome do jogador",
      onInput: (e) => { state.draft.sheetName = e.target.value; },
    });
    return h("div", { class: "stack" },
      topbar(),
      nav("list"),
      h("section", { class: "card stack" },
        h("h2", {}, "Nova ficha"),
        h("form", {
          class: "row",
          onSubmit: (e) => {
            e.preventDefault();
            run(async () => {
              state.sheet = await api.createSheet(name.value.trim() || null);
              state.draft.sheetName = "";
              state.confirmDelete = false;
              state.view = "sheet";
              render();
            });
          },
        }, name, h("button", { type: "submit", class: "primary" }, "Criar"))),
      h("section", { class: "card stack" },
        h("h2", {}, "Suas fichas"),
        state.sheets.length
          ? h("ul", { class: "list" }, state.sheets.map((s) => h("li", {},
            h("button", { type: "button", class: "list-item", onClick: () => openSheet(s.id) }, s.name))))
          : h("p", { class: "muted" }, "Você ainda não tem fichas.")));
  }

  function vital(id, key, label, current, max, extra) {
    return h("div", { class: "vital" },
      h("div", { class: "vital-head" },
        h("strong", {}, label), extra, h("span", { class: "vital-value" }, `${current}/${max}`)),
      h("progress", { max, value: current, "aria-label": label }),
      h("div", { class: "row wrap" }, DELTAS.map((d) => h("button", {
        type: "button", "aria-label": `${label} ${d > 0 ? "+" : ""}${d}`,
        onClick: () => change(() => api.changeVitals(id, { [key]: d })),
      }, d > 0 ? `+${d}` : `${d}`))));
  }

  function sheetView() {
    const sheet = state.sheet;
    const id = sheet.id;
    const stats = sheet.stats;
    const inventory = sheet.inventory;

    const nameInput = h("input", { type: "text", name: "name", value: sheet.name, maxlength: "60", "aria-label": "Nome" });
    const levelInput = h("input", { type: "number", name: "level", min: "1", max: "99", value: sheet.level, "aria-label": "Nível" });

    const attributeRow = (a) => h("div", { class: "attr" },
      h("span", {}, `${a.icon} ${a.label}`),
      h("select", {
        "aria-label": `${a.label}: pontos`,
        onChange: (e) => change(() => api.updateProfile(id, { points: { [a.key]: Number(e.target.value) } })),
      }, a.options.map((o) => h("option", { value: o.points, selected: o.points === a.points }, `${o.points} pt · d${o.die}`))),
      h("span", { class: a.current !== a.base ? "die debuff" : "die" },
        `d${a.current}`, a.current !== a.base ? h("small", {}, ` (base d${a.base})`) : null));

    const itemName = h("input", {
      type: "text", name: "itemName", placeholder: "Nome do item", maxlength: "40", value: state.draft.itemName,
      "aria-label": "Nome do item", onInput: (e) => { state.draft.itemName = e.target.value; },
    });
    const itemQty = h("input", {
      type: "number", name: "itemQty", min: "1", max: "6", value: state.draft.itemQty,
      "aria-label": "Quantidade", onInput: (e) => { state.draft.itemQty = e.target.value; },
    });

    return h("div", { class: "stack" },
      topbar(),
      h("button", { type: "button", class: "ghost back", onClick: backFromSheet },
        state.fromCampaign ? "← Campanha" : "← Fichas"),
      state.fromCampaign ? h("p", { class: "muted small" }, "Você está editando a ficha de um NPC.") : null,
      h("h1", {}, sheet.name),
      h("p", { class: "muted" }, `Nível ${sheet.level}`),
      h("details", { class: "card" },
        h("summary", {}, "Editar nome e nível"),
        h("form", {
          class: "row",
          onSubmit: (e) => {
            e.preventDefault();
            change(() => api.updateProfile(id, { name: nameInput.value, level: Number(levelInput.value) }));
          },
        }, nameInput, levelInput, h("button", { type: "submit" }, "Salvar"))),

      h("section", { class: "card stack" },
        h("h2", {}, "Vida e mana"),
        vital(id, "hp", "PV", stats.hp, stats.hp_max, stats.in_crisis ? h("span", { class: "badge" }, "Em crise") : null),
        vital(id, "mp", "PM", stats.mp, stats.mp_max, null),
        h("div", { class: "defenses" },
          h("div", {}, h("small", {}, "Armadura"), h("strong", {}, String(stats.armor))),
          h("div", {}, h("small", {}, "Armadura mágica"), h("strong", {}, String(stats.magic_armor))))),

      h("section", { class: "card stack" }, h("h2", {}, "Atributos"), sheet.attributes.map(attributeRow)),

      h("section", { class: "card stack" },
        h("h2", {}, "Condições"),
        h("div", { class: "chips" }, sheet.conditions.map((c) => h("button", {
          type: "button", class: "chip", "aria-pressed": String(c.active),
          onClick: () => change(() => api.setCondition(id, c.key, !c.active)),
        }, c.label)))),

      h("section", { class: "card stack" },
        h("h2", {}, `Inventário (${inventory.total}/${inventory.max})`),
        inventory.items.length
          ? h("ul", { class: "list" }, inventory.items.map((it) => h("li", { class: "item" },
            h("span", { class: "item-name" }, it.name),
            h("span", { class: "muted" }, `×${it.quantity}`),
            h("span", { class: "row" },
              h("button", {
                type: "button", "aria-label": `Remover 1 ${it.name}`,
                onClick: () => change(() => api.removeItem(id, it.name, 1)),
              }, "−1"),
              it.quantity > 1 ? h("button", {
                type: "button", "aria-label": `Remover todos: ${it.name}`,
                onClick: () => change(() => api.removeItem(id, it.name, it.quantity)),
              }, "Tudo") : null))))
          : h("p", { class: "muted" }, "Inventário vazio."),
        h("form", {
          class: "row add-item",
          onSubmit: (e) => {
            e.preventDefault();
            change(async () => {
              const updated = await api.addItem(id, itemName.value, Number(itemQty.value || 1));
              state.draft.itemName = "";
              state.draft.itemQty = "1";
              return updated;
            });
          },
        }, itemName, itemQty, h("button", { type: "submit" }, "Adicionar"))),

      h("section", { class: "stack danger-zone" },
        state.confirmDelete
          ? h("div", { class: "row wrap" },
            h("span", {}, "Excluir esta ficha?"),
            h("button", {
              type: "button", class: "danger",
              onClick: () => run(async () => {
                const campaignId = state.fromCampaign;
                await api.deleteSheet(id);
                if (campaignId) await openCampaign(campaignId);
                else await loadSheets();
              }),
            }, "Sim, excluir"),
            h("button", { type: "button", onClick: () => { state.confirmDelete = false; render(); } }, "Cancelar"))
          : h("button", { type: "button", class: "danger ghost", onClick: () => { state.confirmDelete = true; render(); } }, "Excluir ficha")));
  }

  function campaignsView() {
    const name = h("input", {
      type: "text", name: "campName", placeholder: "Nome da campanha", maxlength: "40", required: true,
      value: state.draft.campName, "aria-label": "Nome da campanha",
      onInput: (e) => { state.draft.campName = e.target.value; },
    });
    const code = h("input", {
      type: "text", name: "campCode", placeholder: "XXXX-XXXX", maxlength: "12", required: true, autocomplete: "off",
      autocapitalize: "characters", spellcheck: "false", value: state.draft.campCode, "aria-label": "Código de convite",
      onInput: (e) => { state.draft.campCode = e.target.value; },
    });
    const noSheets = state.sheets.length === 0;
    const sheet = h("select", { name: "campSheet", "aria-label": "Ficha que você leva para a campanha", disabled: noSheets },
      state.sheets.map((s) => h("option", { value: s.id }, s.name)));

    return h("div", { class: "stack" },
      topbar(),
      nav("campaigns"),
      h("section", { class: "card stack" },
        h("h2", {}, "Suas campanhas"),
        state.campaigns.length
          ? h("ul", { class: "list" }, state.campaigns.map((c) => h("li", {},
            h("button", { type: "button", class: "list-item", onClick: () => run(() => openCampaign(c.id)) },
              h("strong", {}, c.name),
              c.role === "gm" ? h("span", { class: "tag gm" }, "Mestre") : null,
              h("span", { class: "muted small block" },
                `Mestre: @${c.gm} · ${c.members} jogador${c.members === 1 ? "" : "es"}`)))))
          : h("p", { class: "muted" }, "Você ainda não está em nenhuma campanha.")),

      h("section", { class: "card stack" },
        h("h2", {}, "Criar campanha"),
        h("form", {
          class: "row",
          onSubmit: (e) => {
            e.preventDefault();
            run(async () => {
              setCampaign(await api.createCampaign(name.value));
              state.draft.campName = "";
              state.view = "campaign";
              render();
            });
          },
        }, name, h("button", { type: "submit", class: "primary" }, "Criar")),
        h("p", { class: "muted small" }, "Você será o mestre e recebe um código para convidar os jogadores.")),

      h("section", { class: "card stack" },
        h("h2", {}, "Entrar com código"),
        h("form", {
          class: "stack",
          onSubmit: (e) => {
            e.preventDefault();
            run(async () => {
              setCampaign(await api.joinCampaign(code.value, sheet.value));
              state.draft.campCode = "";
              state.view = "campaign";
              render();
            });
          },
        }, code, sheet, h("button", { type: "submit", disabled: noSheets }, "Entrar")),
        h("p", { class: "muted small" }, noSheets
          ? "Crie uma ficha na aba Fichas antes de entrar numa campanha."
          : "A ficha escolhida aparece para o grupo só com nome, nível, PV, PM e condições.")));
  }

  /** Botão de risco em dois passos: o primeiro clique pede "Tem certeza?", o segundo executa. */
  function twoStep(key, label, action, { leaves = false } = {}) {
    if (state.confirm === key) {
      // `leaves`: a ação tira a pessoa desta campanha (sair/excluir), então volta para a lista em vez de recarregá-la
      const confirmed = leaves
        ? () => run(async () => { state.confirm = null; await action(); await openCampaigns(); })
        : () => campaignChange(action);
      return h("div", { class: "row wrap" },
        h("span", {}, "Tem certeza?"),
        h("button", { type: "button", class: "danger", onClick: confirmed }, "Sim"),
        h("button", { type: "button", onClick: () => { state.confirm = null; render(); } }, "Cancelar"));
    }
    return h("button", {
      type: "button", class: "danger ghost",
      onClick: () => { state.confirm = key; render(); },
    }, label);
  }

  function miniVital(campaignId, s, key, label, current, max, editable) {
    return h("div", { class: `vital ${key}` },
      h("div", { class: "vital-head" }, h("strong", {}, label), h("span", { class: "vital-value" }, `${current}/${max}`)),
      h("progress", { max, value: current, "aria-label": `${label} de ${s.name}` }),
      editable ? h("div", { class: "row wrap" }, DELTAS.map((d) => h("button", {
        type: "button", "aria-label": `${label} ${d > 0 ? "+" : ""}${d} de ${s.name}`,
        onClick: () => campaignChange(() => api.gmChangeVitals(campaignId, s.id, { [key]: d })),
      }, d > 0 ? `+${d}` : `${d}`))) : null);
  }

  /** Cartão de um jogador ou NPC. Quem não é o mestre vê só o essencial; o mestre também edita. */
  function miniCard(c, s, { username = null, me = false, npc = false } = {}) {
    const gm = c.role === "gm";
    const editable = gm && Boolean(s.id) && !me;
    const active = new Set(s.conditions.map((x) => x.key));
    const conditions = editable
      ? h("div", { class: "chips" }, c.condition_options.map((o) => h("button", {
        type: "button", class: "chip", "aria-pressed": String(active.has(o.key)),
        onClick: () => campaignChange(() => api.gmSetCondition(c.id, s.id, o.key, !active.has(o.key))),
      }, o.label)))
      : h("div", { class: "tags" },
        s.conditions.map((x) => h("span", { class: "tag" }, x.label)),
        s.conditions.length || s.in_crisis ? null : h("span", { class: "muted small" }, "Sem condições"));

    const picker = me ? sheetPicker(c, s.id) : null;
    const actions = [];
    if (npc && editable) {
      actions.push(h("button", {
        type: "button",
        onClick: () => run(async () => {
          state.sheet = await api.getSheet(s.id);
          state.fromCampaign = c.id;
          state.confirmDelete = false;
          state.view = "sheet";
          render();
        }),
      }, "Editar ficha"));
      actions.push(twoStep(`npc:${s.id}`, "Excluir", () => api.deleteNpc(c.id, s.id)));
    }
    if (username && gm) actions.push(twoStep(`kick:${username}`, "Remover", () => api.kickPlayer(c.id, username)));

    return h("article", { class: `card stack mini${s.in_crisis ? " crisis" : ""}` },
      h("div", { class: "row wrap mini-head" },
        h("strong", { class: "mini-name" }, s.name),
        h("span", { class: "muted small" }, `Nv ${s.level}`),
        npc ? h("span", { class: "tag" }, "NPC") : null,
        s.in_crisis ? h("span", { class: "badge" }, "Em crise") : null),
      username ? h("p", { class: "muted small" }, `@${username}${me ? " (você)" : ""}`) : null,
      miniVital(c.id, s, "hp", "PV", s.hp, s.hp_max, editable),
      miniVital(c.id, s, "mp", "PM", s.mp, s.mp_max, editable),
      conditions,
      picker,
      actions.length ? h("div", { class: "row wrap" }, actions) : null);
  }

  function sheetPicker(c, selectedId) {
    return h("label", {}, selectedId ? "Ficha nesta campanha" : "Escolha a ficha que você leva",
      h("select", {
        name: "mySheet", "aria-label": "Ficha nesta campanha",
        onChange: (e) => {
          if (e.target.value) campaignChange(async () => { await api.setCampaignSheet(c.id, e.target.value); });
        },
      },
      selectedId ? null : h("option", { value: "" }, "— escolha —"),
      state.sheets.map((s) => h("option", { value: s.id, selected: s.id === selectedId }, s.name))));
  }

  function emptyMemberCard(c, m) {
    return h("article", { class: "card stack mini" },
      h("div", { class: "row wrap mini-head" },
        h("strong", {}, `@${m.username}${m.is_me ? " (você)" : ""}`)),
      h("p", { class: "muted" }, "Ainda não escolheu uma ficha."),
      m.is_me ? sheetPicker(c, null) : null,
      c.role === "gm" ? twoStep(`kick:${m.username}`, "Remover", () => api.kickPlayer(c.id, m.username)) : null);
  }

  async function copyCode(code) {
    try {
      await navigator.clipboard.writeText(code);
      showStatus("Código copiado.");
    } catch {
      showStatus(`Copie o código: ${code}`);
    }
    setTimeout(() => showStatus(""), 2500);
  }

  function campaignView() {
    const c = state.campaign;
    const gm = c.role === "gm";
    const npcName = h("input", {
      type: "text", name: "npcName", placeholder: "Nome do NPC ou criatura", maxlength: "60", required: true,
      value: state.draft.npcName, "aria-label": "Nome do NPC",
      onInput: (e) => { state.draft.npcName = e.target.value; },
    });

    return h("div", { class: "stack" },
      topbar(),
      nav("campaigns"),
      h("div", { class: "row between" },
        h("button", { type: "button", class: "ghost back", onClick: () => run(openCampaigns) }, "← Campanhas"),
        h("span", { id: "live", class: `live${state.live ? "" : " off"}`, title: "Atualiza sozinho a cada poucos segundos" },
          state.live ? "● ao vivo" : "● sem conexão")),
      h("h1", {}, c.name),
      h("p", { class: "muted" }, `Mestre: @${c.gm} · ${gm ? "você é o mestre" : "você é jogador"}`),

      gm ? h("section", { class: "card stack" },
        h("h2", {}, "Código de convite"),
        h("div", { class: "row wrap" },
          h("code", { class: "invite-code" }, c.invite_code),
          h("button", { type: "button", onClick: () => copyCode(c.invite_code) }, "Copiar"),
          twoStep("code", "Gerar novo", () => api.newInviteCode(c.id))),
        state.confirm === "code" ? h("p", { class: "muted small" }, "O código antigo deixa de funcionar.") : null) : null,

      h("section", { class: "stack" },
        h("h2", {}, `Jogadores (${c.members.length})`),
        c.members.length
          ? c.members.map((m) => (m.sheet
            ? miniCard(c, m.sheet, { username: m.username, me: m.is_me })
            : emptyMemberCard(c, m)))
          : h("p", { class: "muted" }, gm ? "Ninguém entrou ainda. Passe o código de convite aos jogadores." : "Ninguém entrou ainda.")),

      h("section", { class: "stack" },
        h("h2", {}, `NPCs e criaturas (${c.npcs.length})`),
        c.npcs.length ? c.npcs.map((n) => miniCard(c, n, { npc: true })) : h("p", { class: "muted" }, "Nenhum NPC."),
        gm ? h("form", {
          class: "row",
          onSubmit: (e) => {
            e.preventDefault();
            campaignChange(async () => {
              await api.createNpc(c.id, npcName.value);
              state.draft.npcName = "";
            });
          },
        }, npcName, h("button", { type: "submit" }, "＋ NPC")) : null),

      h("section", { class: "stack danger-zone" },
        gm
          ? twoStep("delete", "Excluir campanha", () => api.deleteCampaign(c.id), { leaves: true })
          : twoStep("leave", "Sair da campanha", () => api.leaveCampaign(c.id), { leaves: true })));
  }

  function render() {
    const views = {
      auth: authView, list: listView, sheet: sheetView, campaigns: campaignsView, campaign: campaignView,
    };
    if (state.view === "campaign") startPolling();
    else stopPolling();
    root.textContent = "";
    root.append(views[state.view] ? views[state.view]() : h("p", { class: "muted" }, "Carregando…"));
  }

  // ------------------------------------------------------------------------ início
  function start() {
    render();
    return run(async () => {
      try {
        const user = await api.me(); // sem token nem chama o servidor
        if (user) {
          state.user = user;
          await loadSheets();
        } else {
          state.view = "auth";
          render();
        }
      } catch (err) {
        state.view = "auth";
        render();
        throw err;
      }
    });
  }

  /** Para os testes: espera a ação em andamento terminar. */
  async function idle() {
    while (state.busy) await sleep(5);
  }

  return { state, start, idle };
}