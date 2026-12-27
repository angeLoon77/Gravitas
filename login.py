import hashlib
import hmac
import json
import os
import re
import secrets
import uuid
from pathlib import Path

folder = Path(__file__).resolve().parent / "users"

USERNAME_RE = re.compile(r"[a-z0-9_]{3,20}")
MIN_PASSWORD = 8
MAX_PASSWORD = 32
ITERATIONS = 600_000
INVALID_LOGIN = "Invalid username or password"


def _normalize(username: str) -> str:
    username = username.strip().lower()
    # o username vira nome de arquivo, então só aceita letras, números e _
    if not USERNAME_RE.fullmatch(username):
        raise ValueError(
            "Username must have 3-20 characters: letters, numbers or underscore")
    return username


def _path(username: str) -> Path:
    return folder / f"{username}.json"


def _hash_password(password: str, salt: bytes, iterations: int) -> bytes:
    return hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, iterations)


def register_user(username: str, password: str) -> str:
    """Cria a conta e devolve o id do usuário (é esse id que vira o dono das fichas)."""
    username = _normalize(username)

    if not MIN_PASSWORD <= len(password) <= MAX_PASSWORD:
        raise ValueError(
            f"Password must have {MIN_PASSWORD}-{MAX_PASSWORD} characters")

    file_path = _path(username)
    if file_path.exists():
        raise ValueError("Username already taken")

    salt = secrets.token_bytes(16)
    user_id = uuid.uuid4().hex
    content = {
        "id": user_id,
        "username": username,
        "salt": salt.hex(),
        "hash": _hash_password(password, salt, ITERATIONS).hex(),
        "iterations": ITERATIONS,
    }

    folder.mkdir(exist_ok=True)
    # mesmo esquema do database.py: escreve num temporário e troca pelo definitivo
    temporary = file_path.with_suffix(".tmp")
    temporary.write_text(json.dumps(content, indent=2), encoding="utf-8")
    os.replace(temporary, file_path)
    return user_id


def login_user(username: str, password: str) -> str:
    """Confere usuário e senha e devolve o id do usuário. Erro igual para qualquer falha."""
    try:
        username = _normalize(username)
        data = json.loads(_path(username).read_text(encoding="utf-8"))
        salt = bytes.fromhex(data["salt"])
        expected = bytes.fromhex(data["hash"])
        iterations = int(data["iterations"])
        user_id = str(data["id"])
    except FileNotFoundError:
        # gasta o mesmo tempo de um login real, para não revelar se o usuário existe
        _hash_password(password, b"\x00" * 16, ITERATIONS)
        raise ValueError(INVALID_LOGIN) from None
    except (ValueError, KeyError, TypeError):
        raise ValueError(INVALID_LOGIN) from None

    candidate = _hash_password(password, salt, iterations)
    if not hmac.compare_digest(candidate, expected):
        raise ValueError(INVALID_LOGIN)
    return user_id


def delete_user(username: str) -> None:
    _path(_normalize(username)).unlink(missing_ok=True)


if __name__ == "__main__":
    created = []

    def expect_error(label, func, *args):
        try:
            func(*args)
            print(f"{label}: FALHOU (não deu erro)")
        except ValueError as err:
            print(f"{label}: Error: {err}")

    try:
        created.append("test_user")
        user_id = register_user("Test_User ", "senha-segura-123")
        print("1 registrou:", user_id)

        print("2 login certo (mesmo id):", login_user("test_user", "senha-segura-123") == user_id)

        expect_error("3 senha errada", login_user, "test_user", "senha-errada-123")
        expect_error("4 usuario inexistente", login_user, "ninguem", "senha-segura-123")
        expect_error("5 usuario repetido", register_user, "TEST_USER", "outra-senha-123")
        expect_error("6 username perigoso", register_user, "../users/x", "senha-segura-123")
        expect_error("7 senha curta", register_user, "test_user2", "123")
    finally:
        for username in created:
            delete_user(username)

    print("arquivos restantes:", [p.name for p in folder.glob("*")] if folder.exists() else [])