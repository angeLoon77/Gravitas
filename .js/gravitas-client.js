export class ApiError extends Error {
  constructor(status, message, retryAfter = null) {
    super(message);
    this.name = "ApiError";
    this.status = status; // 0 = não deu para falar com o servidor
    this.retryAfter = retryAfter; // só no 429 (login bloqueado): segundos até poder tentar de novo
  }
}

function memoryStorage() {
  const data = new Map();
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => {
      data.set(key, String(value));
    },
    removeItem: (key) => {
      data.delete(key);
    },
  };
}

function defaultStorage() {
  try {
    const probe = "__gravitas_probe__";
    globalThis.localStorage.setItem(probe, "1");
    globalThis.localStorage.removeItem(probe);
    return globalThis.localStorage;
  } catch {
    return memoryStorage(); // sem localStorage (modo privado, Node): vale até fechar a página
  }
}

/** Um pedaço de caminho de URL: o que vier do jogador nunca vira "/" nem "..". */
const part = (value) => encodeURIComponent(String(value));

export class GravitasClient {
  constructor(
    baseUrl,
    {
      storage = defaultStorage(),
      storageKey = "gravitas_token",
      timeoutMs = 60000,
      fetchImpl = (...args) => globalThis.fetch(...args),
    } = {},
  ) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.storage = storage;
    this.storageKey = storageKey;
    this.timeoutMs = timeoutMs;
    this.fetchImpl = fetchImpl;
  }

  get token() {
    return this.storage.getItem(this.storageKey);
  }

  _setToken(token) {
    if (token) this.storage.setItem(this.storageKey, token);
    else this.storage.removeItem(this.storageKey);
  }

  // ----------------------------------------------------------------- base
  async _call(method, path, body) {
    const headers = { Accept: "application/json" };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const token = this.token;
    if (token) headers.Authorization = `Bearer ${token}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    let response;
    try {
      response = await this.fetchImpl(this.baseUrl + path, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
      });
    } catch {
      throw new ApiError(0, "Could not reach the server. Check your connection and try again.");
    } finally {
      clearTimeout(timer);
    }

    let data = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }
    if (!response.ok) {
      const isLogin = path === "/api/login" || path === "/api/register";
      if (response.status === 401 && !isLogin) this._setToken(null); // a sessão acabou
      throw new ApiError(
        response.status,
        (data && data.error) || `Server error (${response.status}).`,
        data && typeof data.retry_after === "number" ? data.retry_after : null,
      );
    }
    return data;
  }

  // ---------------------------------------------------------------- conta
  async _enter(path, username, password) {
    const data = await this._call("POST", path, { username, password });
    this._setToken(data.token);
    return data.username;
  }

  /** Cria a conta, entra nela e devolve o username (já normalizado pela API). */
  register(username, password) {
    return this._enter("/api/register", username, password);
  }

  login(username, password) {
    return this._enter("/api/login", username, password);
  }

  /** Sai: apaga o token deste aparelho (o token é só um comprovante, não há sessão no servidor). */
  logout() {
    this._setToken(null);
  }

  /** Quem está logado, ou null. Sem token nem chama o servidor (a tela de login abre na hora). */
  async me() {
    if (!this.token) return null;
    const data = await this._call("GET", "/api/me");
    if (data.username === null) this._setToken(null); // token vencido ou inválido
    return data.username;
  }

  // --------------------------------------------------------------- fichas
  /** [{ id, name }, ...] só com as fichas da conta logada. */
  listSheets() {
    return this._call("GET", "/api/sheets");
  }

  createSheet(name) {
    return this._call("POST", "/api/sheets", { name: name ?? null });
  }

  getSheet(id) {
    return this._call("GET", `/api/sheets/${part(id)}`);
  }

  /** Muda nome, nível e/ou pontos (ex.: { points: { vigor: 2 } }). O que não for passado não muda. */
  updateProfile(id, { name, level, points } = {}) {
    return this._call("PATCH", `/api/sheets/${part(id)}`, { name, level, points });
  }

  /** hp e mp são VARIAÇÕES: hp = -5 tira 5 de PV. */
  changeVitals(id, { hp = 0, mp = 0 } = {}) {
    return this._call("POST", `/api/sheets/${part(id)}/vitals`, { hp, mp });
  }

  setCondition(id, key, active) {
    return this._call("PUT", `/api/sheets/${part(id)}/conditions/${part(key)}`, { active });
  }

  addItem(id, name, quantity = 1) {
    return this._call("POST", `/api/sheets/${part(id)}/inventory/add`, { name, quantity });
  }

  removeItem(id, name, quantity = 1) {
    return this._call("POST", `/api/sheets/${part(id)}/inventory/remove`, { name, quantity });
  }

  deleteSheet(id) {
    return this._call("DELETE", `/api/sheets/${part(id)}`);
  }

  // ------------------------------------------------------------ campanhas
  /** [{ id, name, gm, role, members }, ...]: as campanhas de que a pessoa participa (como mestre ou jogador). */
  listCampaigns() {
    return this._call("GET", "/api/campaigns");
  }

  /** Quem cria vira o mestre. Devolve a campanha já no formato de getCampaign. */
  createCampaign(name) {
    return this._call("POST", "/api/campaigns", { name });
  }

  /** Entra com o código de convite levando uma das próprias fichas. */
  joinCampaign(code, sheetId) {
    return this._call("POST", "/api/campaigns/join", { code, sheet_id: sheetId });
  }

  /** A tela da campanha: jogadores e NPCs só com o essencial (nome, nível, PV/PM, condições). */
  getCampaign(id) {
    return this._call("GET", `/api/campaigns/${part(id)}`);
  }

  /** Troca a ficha que a pessoa leva para a campanha. */
  setCampaignSheet(id, sheetId) {
    return this._call("PUT", `/api/campaigns/${part(id)}/me`, { sheet_id: sheetId });
  }

  leaveCampaign(id) {
    return this._call("DELETE", `/api/campaigns/${part(id)}/me`);
  }

  /** Só o mestre. Apaga a campanha e os NPCs; as fichas dos jogadores continuam. */
  deleteCampaign(id) {
    return this._call("DELETE", `/api/campaigns/${part(id)}`);
  }

  /** Só o mestre: o código antigo deixa de valer. */
  newInviteCode(id) {
    return this._call("POST", `/api/campaigns/${part(id)}/invite`);
  }

  kickPlayer(id, username) {
    return this._call("DELETE", `/api/campaigns/${part(id)}/members/${part(username)}`);
  }

  createNpc(id, name) {
    return this._call("POST", `/api/campaigns/${part(id)}/npcs`, { name });
  }

  deleteNpc(id, npcId) {
    return this._call("DELETE", `/api/campaigns/${part(id)}/npcs/${part(npcId)}`);
  }

  /** Mestre: PV/PM de um jogador ou NPC da campanha. hp e mp são VARIAÇÕES, como em changeVitals. */
  gmChangeVitals(id, sheetId, { hp = 0, mp = 0 } = {}) {
    return this._call("POST", `/api/campaigns/${part(id)}/sheets/${part(sheetId)}/vitals`, { hp, mp });
  }

  gmSetCondition(id, sheetId, key, active) {
    return this._call("PUT", `/api/campaigns/${part(id)}/sheets/${part(sheetId)}/conditions/${part(key)}`, { active });
  }
}