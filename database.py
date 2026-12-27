import json
import uuid
import os
from pathlib import Path
from typing import List, Tuple

folder = Path(__file__).resolve().parent / "sheets"


fields = ("level", "vigor", "dexterity", "might", "willpower", "dice")

Attrs = tuple[int, ...]


def _path(id_: str) -> Path:
    return folder / f"{id_}.json"


def new_id() -> str:
    # impede de sobrescrever arquivos com nome igual, cria um codigo de 8 digitos
    return uuid.uuid4().hex[:8]


def save_data(id_: str, name: str, attrs: Attrs, inventory=None) -> None:

    if attrs is None or len(attrs) != len(fields):
        raise ValueError(f"attrs must have {len(fields)} : values{fields}")

    if inventory is None:
        inventory = {}

    content = {
        "id": id_,
        "name": name,
        "attrs": dict(zip(fields, attrs)),
        "inventory": inventory,
    }

    folder.mkdir(exist_ok=True)
    file_path = _path(id_)
    # Escreve num arquivo temporário e só então troca pelo definitivo.
    # Assim, se o programa fechar no meio, a ficha antiga continua intacta.
    temporary = file_path.with_suffix(".tmp")
    temporary.write_text(
        json.dumps(content, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    os.replace(temporary, file_path)


def load_data(id_: str) -> Tuple[str, Attrs, dict]:
    try:
        data = json.loads(_path(id_).read_text(encoding="utf-8"))
        attrs = tuple(int(data["attrs"][field]) for field in fields)
        raw_inventory = data.get("inventory", {})
        inventory = {str(item): int(qtd) for item, qtd in raw_inventory.items()}
    except FileNotFoundError:
        raise ValueError(f"sheet '{id_}' not found") from None

    except (json.JSONDecodeError, KeyError, TypeError, ValueError, AttributeError):
        raise ValueError(f"Sheet '{id_}' is corrupted") from None

    return str(data.get("name", id_)), attrs, inventory


def list_sheets() -> List[Tuple[str, str]]:
    "Devolve [(id, nome), ...] ordenado por nome. Ignora arquivos quebrados."
    sheets = []
    for arg in folder.glob("*.json"):
        try:
            data = json.loads(arg.read_text(encoding="utf-8"))
            sheets.append((arg.stem, str(data.get("name", arg.stem))))
        except (OSError, json.JSONDecodeError):
            continue
    return sorted(sheets, key=lambda f: f[1].lower())


def delete_sheet(id_: str) -> None:
    _path(id_).unlink(missing_ok=True)


if __name__ == "__main__":
    from inventory import Inventory

    attrs = (5, 1, 1, 1, 1, 4)    # level, vigor, dexterity, might, willpower, dice
    created = []

    # tests

    try:
        inv = Inventory()
        inv.add_item("potion", 3)
        id1 = new_id()
        created.append(id1)
        save_data(id1, "test", attrs, inv.to_dict())
        name, loaded_attrs, loaded_inv = load_data(id1)
        new = Inventory.from_dict(loaded_inv)
        print("1:", name, loaded_attrs, new.list_items())

        id2 = new_id()
        created.append(id2)
        save_data(id2, "test sem inventario", attrs)
        print("2:", load_data(id2)[2])

        id3 = new_id()
        created.append(id3)
        save_data(id3, "test corrompido", attrs, [1, 2])
        try:
            load_data(id3)
        except ValueError as err:
            print(f"3: Error: {err}")
    finally:
        for sheet_id in created:
            delete_sheet(sheet_id)

    print("remaining sheets:", list_sheets())