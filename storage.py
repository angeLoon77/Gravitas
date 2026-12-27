import json
import re
import uuid
import os
from pathlib import Path
from typing import Dict, List, NamedTuple, Optional, Tuple

folder = Path(__file__).resolve().parent / "sheets"


fields = ("level", "vigor", "dexterity", "might", "willpower", "dice")

Attrs = tuple[int, ...]

ID_RE = re.compile(r"[0-9a-f]{8}")


class Sheet(NamedTuple):
    """A ficha inteira, como o site precisa dela.

    save_sheet() sempre grava a ficha INTEIRA. Para mudar uma parte, use
    sheet._replace(...) e salve: o resto não se perde.
    """
    name: str
    attrs: Attrs
    inventory: Dict[str, int]
    conditions: List[str]
    hp: Optional[int] = None    # PV atual; None = cheio (acompanha o máximo)
    mp: Optional[int] = None    # PM atual; None = cheio


def _path(id_: str) -> Path:
    # só aceita ids no formato do new_id(); impede "../" e caminhos fora da pasta
    if not isinstance(id_, str) or not ID_RE.fullmatch(id_):
        raise ValueError(f"invalid sheet id: {id_!r}")
    return folder / f"{id_}.json"


def new_id() -> str:
    # impede de sobrescrever arquivos com nome igual, cria um codigo de 8 digitos
    # (se, por azar, o codigo ja existir, sorteia outro)
    while True:
        id_ = uuid.uuid4().hex[:8]
        if not _path(id_).exists():
            return id_


def _owner_of(file_path: Path) -> Optional[str]:
    try:
        data = json.loads(file_path.read_text(encoding="utf-8"))
        return data.get("owner")
    except (OSError, json.JSONDecodeError, AttributeError):
        return None


def _check_conditions(data: object) -> List[str]:
    """Condições: uma lista de textos. Normaliza (minúsculas), tira repetidas e ordena."""
    if not isinstance(data, list):
        raise ValueError("conditions must be a list")
    names = set()
    for item in data:
        if not isinstance(item, str) or not item.strip():
            raise ValueError("condition names must be non-empty text")
        names.add(item.strip().lower())
    return sorted(names)


def _check_vital(value: object, label: str) -> Optional[int]:
    """PV/PM atuais: None (cheio) ou um inteiro >= 0. O máximo quem calcula é o
    attributes.py, então o limite superior é aplicado por quem usa a ficha."""
    if value is None:
        return None
    if isinstance(value, bool) or not isinstance(value, int) or value < 0:
        raise ValueError(f"{label} must be null or an integer >= 0")
    return value


def save_sheet(id_: str, sheet: Sheet, owner: Optional[str] = None) -> None:
    """Salva (ou sobrescreve) a ficha 'id_' inteira."""
    if sheet.attrs is None or len(sheet.attrs) != len(fields):
        raise ValueError(f"attrs must have {len(fields)} values: {fields}")

    # Valida ANTES de escrever: dado inválido nunca chega ao disco.
    conditions = _check_conditions(sheet.conditions)
    hp = _check_vital(sheet.hp, "hp")
    mp = _check_vital(sheet.mp, "mp")

    file_path = _path(id_)

    # uma ficha que tem dono só pode ser sobrescrita pelo próprio dono
    current_owner = _owner_of(file_path)
    if current_owner is not None and current_owner != owner:
        raise ValueError(f"sheet '{id_}' not found")

    content = {
        "id": id_,
        "name": sheet.name,
        "owner": owner,
        "attrs": dict(zip(fields, sheet.attrs)),
        "inventory": sheet.inventory,
        "conditions": conditions,
        "hp": hp,
        "mp": mp,
    }

    folder.mkdir(exist_ok=True)
    # Escreve num arquivo temporário e só então troca pelo definitivo.
    # Assim, se o programa fechar no meio, a ficha antiga continua intacta.
    temporary = file_path.with_suffix(".tmp")
    temporary.write_text(
        json.dumps(content, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    os.replace(temporary, file_path)


def save_data(id_: str, name: str, attrs: Attrs, inventory=None, owner=None,
              conditions=None, hp=None, mp=None) -> None:
    """Mesma assinatura de antes (conditions, hp e mp são opcionais e vêm por último).

    Atenção: grava a ficha inteira. Chamar sem conditions/hp/mp numa ficha que já
    tinha esses dados os zera. Para mudar só uma parte, use load_sheet + save_sheet.
    """
    if inventory is None:
        inventory = {}
    if conditions is None:
        conditions = []
    save_sheet(id_, Sheet(name, attrs, inventory, conditions, hp, mp), owner)


def load_sheet(id_: str, owner=None) -> Sheet:
    file_path = _path(id_)
    try:
        data = json.loads(file_path.read_text(encoding="utf-8"))
        allowed = owner is None or data.get("owner") == owner
    except FileNotFoundError:
        raise ValueError(f"sheet '{id_}' not found") from None
    except (ValueError, AttributeError):    # JSON quebrado, ou JSON que não é um objeto
        raise ValueError(f"Sheet '{id_}' is corrupted") from None

    # se foi informado um dono, a ficha precisa ser dele. Isso é checado antes de
    # ler os campos: quem não é o dono recebe "not found", nunca o erro interno.
    if not allowed:
        raise ValueError(f"sheet '{id_}' not found")

    try:
        attrs = tuple(int(data["attrs"][field]) for field in fields)
        raw_inventory = data.get("inventory", {})
        inventory = {str(item): int(qtd) for item, qtd in raw_inventory.items()}
        conditions = _check_conditions(data.get("conditions", []))
        hp = _check_vital(data.get("hp"), "hp")
        mp = _check_vital(data.get("mp"), "mp")
    except (KeyError, TypeError, ValueError, AttributeError):
        raise ValueError(f"Sheet '{id_}' is corrupted") from None

    return Sheet(str(data.get("name", id_)), attrs, inventory, conditions, hp, mp)


def load_data(id_: str, owner=None) -> Tuple[str, Attrs, dict]:
    """Mesmo retorno de antes: (nome, atributos, inventário). Para o resto, load_sheet."""
    sheet = load_sheet(id_, owner)
    return sheet.name, sheet.attrs, sheet.inventory


def list_sheets(owner=None) -> List[Tuple[str, str]]:
    "Devolve [(id, nome), ...] ordenado por nome. Com owner, só as fichas dele."
    sheets = []
    for arg in folder.glob("*.json"):
        try:
            data = json.loads(arg.read_text(encoding="utf-8"))
            if owner is not None and data.get("owner") != owner:
                continue
            sheets.append((arg.stem, str(data.get("name", arg.stem))))
        except (OSError, json.JSONDecodeError, AttributeError):
            continue
    return sorted(sheets, key=lambda f: f[1].lower())


def delete_sheet(id_: str, owner=None) -> None:
    file_path = _path(id_)
    if owner is not None and _owner_of(file_path) != owner:
        raise ValueError(f"sheet '{id_}' not found")
    file_path.unlink(missing_ok=True)


if __name__ == "__main__":
    from inventory import Inventory

    attrs = (5, 1, 1, 1, 1, 4)    # level, vigor, dexterity, might, willpower, dice
    created: list[str] = []

    def expect_error(label, func, *args, **kwargs):
        try:
            func(*args, **kwargs)
            print(f"{label}: FALHOU (não deu erro)")
        except ValueError as err:
            print(f"{label}: Error: {err}")

    def new_test_id():
        id_ = new_id()
        created.append(id_)
        return id_

    try:
        # 1. ida e volta com inventário
        inv = Inventory()
        inv.add_item("potion", 3)
        id1 = new_test_id()
        save_data(id1, "test", attrs, inv.to_dict())
        name, loaded_attrs, loaded_inv = load_data(id1)
        new = Inventory.from_dict(loaded_inv)
        print("1:", name, loaded_attrs, new.list_items())

        # 2. sem inventário: deve voltar {}
        id2 = new_test_id()
        save_data(id2, "test sem inventario", attrs)
        print("2:", load_data(id2)[2])

        # 3. inventário corrompido (lista em vez de dicionário): deve dar "corrupted"
        id3 = new_test_id()
        save_data(id3, "test corrompido", attrs, [1, 2])
        expect_error("3", load_data, id3)

        # 4. donos: cada conta só lista, abre, sobrescreve e apaga as próprias fichas
        id4 = new_test_id()
        save_data(id4, "test da alice", attrs, owner="alice")
        print("4a alice lista:", [n for sid, n in list_sheets(owner="alice") if sid == id4])
        print("4b bob lista:", [n for sid, n in list_sheets(owner="bob") if sid == id4])
        expect_error("4c bob abre", load_data, id4, owner="bob")
        expect_error("4d bob apaga", delete_sheet, id4, owner="bob")
        expect_error("4e bob sobrescreve", save_data, id4, "invasao", attrs, owner="bob")
        expect_error("4f sem dono sobrescreve", save_data, id4, "invasao", attrs)
        print("4g alice abre:", load_data(id4, owner="alice")[0])

        # 5. id fora do formato (tentativa de sair da pasta)
        expect_error("5 id invalido", load_data, "../users/alice")

        # 6. condições e PV/PM atuais: ida e volta, e valores inválidos
        id6 = new_test_id()
        save_data(id6, "test extras", attrs, owner="alice",
                  conditions=["Poisoned", "slowed", "poisoned"], hp=10)
        s6 = load_sheet(id6, owner="alice")
        print("6a extras:", s6.conditions, s6.hp, s6.mp)
        expect_error("6b hp negativo", save_data, id6, "x", attrs, owner="alice", hp=-1)
        expect_error("6c condicoes nao e lista", save_data, id6, "x", attrs,
                     owner="alice", conditions="poisoned")
        print("6d ficha nao mudou:", load_sheet(id6, owner="alice").hp)

        # 7. ficha salva antes dos campos novos: abre com condições vazias e PV/PM cheios
        id7 = new_test_id()
        folder.mkdir(exist_ok=True)
        (folder / f"{id7}.json").write_text(json.dumps(
            {"id": id7, "name": "antiga", "owner": None,
             "attrs": dict(zip(fields, attrs)), "inventory": {}}), encoding="utf-8")
        print("7 antiga:", load_sheet(id7))

        # 8. ficha do bob com os dados internos quebrados: alice vê "not found", bob vê "corrupted"
        id8 = new_test_id()
        (folder / f"{id8}.json").write_text(
            json.dumps({"id": id8, "name": "quebrada", "owner": "bob"}), encoding="utf-8")
        expect_error("8a alice abre ficha quebrada do bob", load_sheet, id8, "alice")
        expect_error("8b bob abre a propria ficha quebrada", load_sheet, id8, "bob")
    finally:
        for sheet_id in created:
            (folder / f"{sheet_id}.json").unlink(missing_ok=True)

    print("fichas restantes:", list_sheets())
