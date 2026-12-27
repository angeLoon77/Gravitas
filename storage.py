"""Armazenamento das fichas: um arquivo JSON por jogador, dentro de 'fichas/'.

De propósito, este arquivo NÃO importa o attributes.py. Aqui só guardamos
dados; quem sabe calcular dado, PV e PM é o attributes.py. Os atributos
entram e saem exatamente como a tupla do seu código:

    (level, vigor, dexterity, might, willpower, dice)

Cada ficha guarda juntos: nome, atributos, inventário, as condições ativas
(as que o calc_debuffs recebe: "poisoned", "slowed"...) e o PV/PM atuais.
"""
import json
import os
import uuid
from pathlib import Path
from typing import Any, Dict, List, NamedTuple, Optional, Tuple

from inventory import max_items, Inventory

PASTA = Path(__file__).resolve().parent / "fichas"

# Ordem IGUAL à da tupla devolvida por choose_player_attributes()
CAMPOS = ("level", "vigor", "dexterity", "might", "willpower", "dice")

# Fichas salvas antes da troca chamavam a 4ª posição de "insight".
# Ainda são aceitas ao carregar (a posição na tupla é a mesma).
NOMES_ANTIGOS = {"might": "insight"}

# Tipo da tupla de atributos: só números inteiros. (Tuple/List vêm do 'typing'
# porque funcionam em qualquer versão do Python, inclusive antes do 3.9.)
Attrs = Tuple[int, ...]


class Sheet(NamedTuple):
    """Tudo o que uma ficha guarda. Acesse pelo nome: sheet.attrs, sheet.conditions...

    save_data() sempre grava a ficha INTEIRA. Por isso, para mudar uma parte,
    use sheet._replace(attrs=...) e salve: o resto não se perde.
    """
    name: str
    attrs: Attrs
    inventory: Inventory
    conditions: List[str]
    hp: Optional[int] = None    # PV atual; None = cheio (acompanha o máximo)
    mp: Optional[int] = None    # PM atual; None = cheio


def _path(id_: str) -> Path:
    return PASTA / f"{id_}.json"


def new_id() -> str:
    """Id curto e único. É ele que nomeia o arquivo (o nome do jogador pode mudar)."""
    return uuid.uuid4().hex[:8]


def _check_items(data: object) -> Dict[str, int]:
    """O inventário no JSON precisa ser {nome: quantidade inteira > 0}, com no
    máximo MAX_ITEMS itens no total. Vale ao salvar E ao carregar."""
    if not isinstance(data, dict):
        raise ValueError("inventory must be a dict")
    for name, quantity in data.items():
        if not isinstance(name, str) or not name.strip():
            raise ValueError("inventory item names must be non-empty text")
        if isinstance(quantity, bool) or not isinstance(quantity, int) or quantity <= 0:
            raise ValueError("inventory quantities must be integers greater than 0")
    if sum(data.values()) > max_items:
        raise ValueError(f"inventory can hold at most {max_items} items in total")
    return data


def _check_conditions(data: object) -> List[str]:
    """Condições: uma lista de textos. Normaliza (minúsculas), tira repetidas e ordena."""
    if not isinstance(data, list):
        raise ValueError("conditions must be a list")
    nomes = set()
    for item in data:
        if not isinstance(item, str) or not item.strip():
            raise ValueError("condition names must be non-empty text")
        nomes.add(item.strip().lower())
    return sorted(nomes)


def _check_vital(value: object, label: str) -> Optional[int]:
    """PV/PM atuais: None (cheio) ou um inteiro >= 0. O máximo quem calcula é o
    attributes.py, então o limite superior é aplicado por quem usa a ficha."""
    if value is None:
        return None
    if isinstance(value, bool) or not isinstance(value, int) or value < 0:
        raise ValueError(f"{label} must be null or an integer >= 0")
    return value


def _read_attr(valores: Dict[str, Any], campo: str) -> int:
    if campo in valores:
        return int(valores[campo])
    return int(valores[NOMES_ANTIGOS[campo]])    # KeyError se não houver nome antigo


def save_data(id_: str, sheet: Sheet) -> None:
    """Salva (ou sobrescreve) a ficha 'id_' inteira."""
    if sheet.attrs is None or len(sheet.attrs) != len(CAMPOS):
        raise ValueError(f"attrs must have {len(CAMPOS)} values: {CAMPOS}")

    # Valida ANTES de escrever: dados inválidos (ou inventário com mais de 6
    # itens) nunca chegam ao disco, e a ficha antiga continua intacta.
    itens = _check_items(sheet.inventory.to_dict())
    condicoes = _check_conditions(sheet.conditions)
    hp = _check_vital(sheet.hp, "hp")
    mp = _check_vital(sheet.mp, "mp")

    PASTA.mkdir(exist_ok=True)
    destino = _path(id_)
    # Escreve num arquivo temporário e só então troca pelo definitivo.
    # Assim, se o programa fechar no meio, a ficha antiga continua intacta.
    temporario = destino.with_suffix(".tmp")
    conteudo = {"id": id_, "nome": sheet.name,
                "attrs": dict(zip(CAMPOS, sheet.attrs)),
                "inventory": itens, "conditions": condicoes, "hp": hp, "mp": mp}
    temporario.write_text(
        json.dumps(conteudo, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    os.replace(temporario, destino)


def load_data(id_: str) -> Sheet:
    """Lê a ficha. Fichas antigas, sem inventário ou sem condições, vêm com vazios."""
    try:
        dados = json.loads(_path(id_).read_text(encoding="utf-8"))
        attrs = tuple(_read_attr(dados["attrs"], campo) for campo in CAMPOS)
        inventory = Inventory.from_dict(_check_items(dados.get("inventory", {})))
        conditions = _check_conditions(dados.get("conditions", []))
        hp = _check_vital(dados.get("hp"), "hp")
        mp = _check_vital(dados.get("mp"), "mp")
    except FileNotFoundError:
        raise ValueError(f"Sheet '{id_}' not found.") from None
    except (json.JSONDecodeError, KeyError, TypeError, ValueError):
        raise ValueError(f"Sheet '{id_}' is corrupted.") from None
    return Sheet(str(dados.get("nome", id_)), attrs, inventory, conditions, hp, mp)


def list_sheets() -> List[Tuple[str, str]]:
    """Devolve [(id, nome), ...] ordenado por nome. Ignora arquivos quebrados."""
    fichas: List[Tuple[str, str]] = []
    for arq in PASTA.glob("*.json"):
        try:
            dados = json.loads(arq.read_text(encoding="utf-8"))
            fichas.append((arq.stem, str(dados.get("nome", arq.stem))))
        except (OSError, json.JSONDecodeError):
            continue
    # O return fica FORA do for: depois de ler todos os arquivos.
    return sorted(fichas, key=lambda f: f[1].lower())


def delete_sheet(id_: str) -> None:
    _path(id_).unlink(missing_ok=True)
