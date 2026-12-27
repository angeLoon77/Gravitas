"""Site da ficha (Flask).

Rode com:   python app.py
e abra:     http://127.0.0.1:5000

Este arquivo só recebe os pedidos do navegador e chama o service.py. Nenhuma
regra de jogo mora aqui.
"""
from flask import Flask, jsonify, render_template, request

import service

app = Flask(__name__)


def _json() -> dict:
    data = request.get_json(silent=True)
    return data if isinstance(data, dict) else {}


@app.errorhandler(ValueError)
def _erro(err):
    """Qualquer ValueError das regras vira uma resposta JSON que a tela mostra."""
    texto = str(err)
    return jsonify(error=texto), (404 if "not found" in texto else 400)


@app.get("/")
def index():
    return render_template("ficha.html")


@app.get("/api/sheets")
def list_sheets():
    return jsonify(service.list_sheets())


@app.post("/api/sheets")
def create_sheet():
    id_ = service.create(_json().get("name"))
    return jsonify(service.view(id_)), 201


@app.get("/api/sheets/<id_>")
def get_sheet(id_):
    return jsonify(service.view(id_))


@app.patch("/api/sheets/<id_>")
def update_sheet(id_):
    body = _json()
    service.update_profile(id_, name=body.get("name"), level=body.get("level"),
                           points=body.get("points"))
    return jsonify(service.view(id_))


@app.post("/api/sheets/<id_>/vitals")
def vitals(id_):
    body = _json()
    service.change_vitals(id_, body.get("hp", 0), body.get("mp", 0))
    return jsonify(service.view(id_))


@app.put("/api/sheets/<id_>/conditions/<key>")
def condition(id_, key):
    service.set_condition(id_, key, _json().get("active"))
    return jsonify(service.view(id_))


@app.post("/api/sheets/<id_>/inventory/add")
def inventory_add(id_):
    body = _json()
    service.add_item(id_, body.get("name"), body.get("quantity", 1))
    return jsonify(service.view(id_))


@app.post("/api/sheets/<id_>/inventory/remove")
def inventory_remove(id_):
    body = _json()
    service.remove_item(id_, body.get("name"), body.get("quantity", 1))
    return jsonify(service.view(id_))


@app.delete("/api/sheets/<id_>")
def delete_sheet(id_):
    service.delete(id_)
    return jsonify(ok=True)


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5000, debug=False)
