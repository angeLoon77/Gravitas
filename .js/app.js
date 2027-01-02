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

export function init({ api, doc = document, slowAfterMs = 4000 }) {
  const h = makeH(doc);
  const root = doc.getElementById("app");
  const statusEl = doc.getElementById("status");
  const noticeEl = doc.getElementById("notice");

  const state = {
    view: "loading", // loading | auth | list | sheet
    mode: "login", // login | register (na tela de entrada)
    user: null,
    sheets: [],
    sheet: null, // a ficha aberta, como a API devolveu (service.view)
    confirmDelete: false,
    busy: false,
    draft: { username: "", sheetName: "", itemName: "", itemQty: "1" }, // o que foi digitado
  };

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
      state.user = null;
      state.sheet = null;
      state.sheets = [];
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

  async function loadSheets() {
    state.sheets = await api.listSheets();
    state.sheet = null;
    state.confirmDelete = false;
    state.view = "list";
    render();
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
    state.user = null;
    state.sheet = null;
    state.sheets = [];
    state.mode = "login";
    state.view = "auth";
    showNotice("");
    render();
  }

  // ------------------------------------------------------------------------ telas
  function topbar() {
    return h("header", { class: "topbar" },
      h("span", { class: "brand" }, "Gravitas"),
      h("span", { class: "muted user" }, state.user),
      h("button", { type: "button", class: "ghost", onClick: logout }, "Sair"));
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
      h("button", { type: "button", class: "ghost back", onClick: () => run(loadSheets) }, "← Fichas"),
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
              onClick: () => run(async () => { await api.deleteSheet(id); await loadSheets(); }),
            }, "Sim, excluir"),
            h("button", { type: "button", onClick: () => { state.confirmDelete = false; render(); } }, "Cancelar"))
          : h("button", { type: "button", class: "danger ghost", onClick: () => { state.confirmDelete = true; render(); } }, "Excluir ficha")));
  }

  function render() {
    const views = { auth: authView, list: listView, sheet: sheetView };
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