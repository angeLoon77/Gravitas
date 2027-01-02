import { GravitasClient } from "./gravitas-client.js";
import { API_URL } from "./config.js";
import { init } from "./app.js";

if (API_URL.includes("PRODUCTION_API")) {
  document.getElementById("app").textContent = "Configure o endereço da API em js/config.js.";
} else {
  // 90 s: no plano gratuito a primeira chamada pode esperar o Render e o Neon acordarem
  init({ api: new GravitasClient(API_URL, { timeoutMs: 90000 }) }).start();
}
