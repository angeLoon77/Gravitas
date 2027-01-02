/**
 * Criação de elementos SEM innerHTML: todo texto entra como texto, nunca como HTML.
 * Por isso um nome de ficha como "<img onerror=...>" aparece escrito na tela e não executa.
 * O token de login fica no localStorage, então esta regra é uma proteção importante.
 *
 *   const h = makeH(document);
 *   h("button", { class: "primary", onClick: salvar }, "Salvar")
 *
 * Propriedades: `class`, `onClick`/`onInput`/... (ouvintes), `true` liga um atributo
 * (required), `false`/null/undefined são ignorados; o resto vira atributo com setAttribute.
 * Filhos: texto, números, elementos ou listas deles.
 */
export function makeH(doc) {
  const NodeType = doc.defaultView.Node;
  return function h(tag, props = {}, ...children) {
    const el = doc.createElement(tag);
    for (const [key, value] of Object.entries(props || {})) {
      if (value === undefined || value === null || value === false) continue;
      if (key === "class") el.className = value;
      else if (key.startsWith("on") && typeof value === "function") {
        el.addEventListener(key.slice(2).toLowerCase(), value);
      } else if (value === true) el.setAttribute(key, "");
      else el.setAttribute(key, String(value));
    }
    for (const child of children.flat()) {
      if (child === null || child === undefined || child === false) continue;
      el.append(child instanceof NodeType ? child : doc.createTextNode(String(child)));
    }
    return el;
  };
}