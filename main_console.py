"""Liga attributes.py, storage.py e o inventário (vários jogadores, pelo console).

Rode com:  python main_console.py
Você entra com a mesma conta do site (auth.py) e vê só as SUAS fichas.
"""
import getpass
from typing import Optional

import login as auth
import storage
from attributes import (calc_debuffs, choose_player_attributes,
                        dice_calculator, player_stats)
from inventory import max_items, Inventory
from storage import Sheet

OWNER: Optional[str] = None      # id da conta logada; preenchido por login() antes do menu

# Os mesmos nomes que o calc_debuffs reconhece (ele ignora qualquer outro).
CONDITIONS = ("slowed", "shaken", "knocked", "weakened", "enraged", "poisoned")

# (rótulo, chave do dice_calculator, chave do calc_debuffs)
ATRIBUTOS = [("Vigor", "vigor_dice", "vigor"),
             ("Destreza", "dexterity_dice", "dexterity"),
             ("Might", "might_dice", "might"),
             ("Vontade", "willpower_dice", "willpower")]


def login() -> str:
    """Entra numa conta existente ou cria uma. Devolve o id do usuário (o dono das fichas)."""
    while True:
        option = input("1) Entrar   2) Criar conta   0) Sair > ").strip()
        if option == "0":
            raise SystemExit
        if option not in ("1", "2"):
            continue
        username = input("Usuário: ")
        password = getpass.getpass("Senha: ")
        try:
            if option == "1":
                return auth.login_user(username, password)
            return auth.register_user(username, password)
        except ValueError as err:
            print(f"Error: {err}")


def show_inventory(inventory) -> None:
    items = inventory.list_items()
    total = sum(quantity for _, quantity in items)       # cada unidade vale 1
    print(f"\nInventário ({total}/{max_items} itens)")
    if not items:
        print("  (vazio)")
    for name, quantity in items:
        print(f"  {name} x{quantity}")


def show_sheet(sheet: Sheet) -> None:
    health, mana, armor, magic_armor = player_stats(sheet.attrs)
    now = calc_debuffs(sheet.attrs, sheet.conditions)     # dados já com as condições
    print(f"\n=== {sheet.name} (nível {sheet.attrs[0]}) ===")
    print(f"PV: {health}    PM: {mana}    Armadura: {armor}    Armadura mágica: {magic_armor}")
    for rotulo, dice_key, debuff_key in ATRIBUTOS:
        base = dice_calculator(dice_key, sheet.attrs)
        note = f"  (base d{base})" if now[debuff_key] != base else ""
        print(f"{rotulo}: d{now[debuff_key]}{note}")
    print(f"Condições: {', '.join(sheet.conditions) or 'nenhuma'}")
    show_inventory(Inventory.from_dict(sheet.inventory))


def choose_sheet():
    """Mostra a lista de fichas e devolve (id, nome) da escolhida, ou None."""
    sheets = storage.list_sheets(OWNER)
    if not sheets:
        print("Nenhuma ficha salva ainda.")
        return None
    for n, (_, name) in enumerate(sheets, start=1):
        print(f"{n}) {name}")
    try:
        pick = int(input("Número da ficha: "))
    except ValueError:
        return None
    return sheets[pick - 1] if 1 <= pick <= len(sheets) else None


def inventory_menu(id_: str) -> None:
    sheet = storage.load_sheet(id_, OWNER)
    inventory = Inventory.from_dict(sheet.inventory)
    while True:
        show_inventory(inventory)
        option = input("a) adicionar   r) remover   v) voltar > ").strip().lower()
        if option == "v":
            break
        if option not in ("a", "r"):
            continue
        try:
            item = input("Nome do item: ")
            quantity = int(input("Quantidade (padrão 1): ").strip() or 1)
            if option == "a":
                inventory.add_item(item, quantity)
            else:
                inventory.remove_item(item, quantity)
            sheet = sheet._replace(inventory=inventory.to_dict())
            storage.save_sheet(id_, sheet, OWNER)    # salva a ficha inteira a cada mudança
        except ValueError as err:
            print(f"Error: {err}")


def conditions_menu(id_: str) -> None:
    sheet = storage.load_sheet(id_, OWNER)
    active = set(sheet.conditions)
    while True:
        print("\nCondições (as ligadas reduzem os dados):")
        for n, name in enumerate(CONDITIONS, start=1):
            print(f"  {n}) [{'x' if name in active else ' '}] {name}")
        option = input("Número para ligar/desligar   v) voltar > ").strip().lower()
        if option == "v":
            break
        try:
            n = int(option)
        except ValueError:
            continue
        if not 1 <= n <= len(CONDITIONS):
            continue
        active ^= {CONDITIONS[n - 1]}
        sheet = sheet._replace(conditions=sorted(active))
        storage.save_sheet(id_, sheet, OWNER)


def main() -> None:
    global OWNER
    OWNER = login()
    while True:
        print("\n1) Nova ficha   2) Abrir   3) Editar atributos   "
              "4) Inventário   5) Condições   6) Excluir   0) Sair")
        option = input("> ").strip()
        try:
            if option == "1":
                name = input("Nome do jogador: ").strip() or "Sem nome"
                attrs = choose_player_attributes()          # o SEU código
                sheet = Sheet(name, attrs, {}, [])
                storage.save_sheet(storage.new_id(), sheet, OWNER)
                show_sheet(sheet)

            elif option in ("2", "3", "4", "5", "6"):
                chosen = choose_sheet()
                if chosen is None:
                    continue
                id_, _ = chosen
                if option == "2":
                    show_sheet(storage.load_sheet(id_, OWNER))
                elif option == "3":
                    sheet = storage.load_sheet(id_, OWNER)
                    # _replace troca só os atributos: inventário e condições ficam
                    sheet = sheet._replace(attrs=choose_player_attributes())
                    storage.save_sheet(id_, sheet, OWNER)
                    show_sheet(sheet)
                elif option == "4":
                    inventory_menu(id_)
                elif option == "5":
                    conditions_menu(id_)
                else:
                    storage.delete_sheet(id_, OWNER)
                    print("Ficha excluída.")

            elif option == "0":
                break

        except ValueError as err:
            print(f"Error: {err}")


if __name__ == "__main__":
    main()
