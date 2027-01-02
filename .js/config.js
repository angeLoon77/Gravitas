// Endereço da Gravitas API.
// Troque pelo endereço do seu serviço no Render (sem barra no fim).
const PRODUCTION_API = "https://gravitas-api-6vxc.onrender.com";

// Abrindo o site em localhost: true usa a API do seu computador (http://127.0.0.1:5000, é
// preciso estar rodando); false usa a API de produção (o endereço de localhost precisa estar
// em FICHA_ALLOWED_ORIGINS lá no Render).
const USE_LOCAL_API_ON_LOCALHOST = false;

const isLocal = ["localhost", "127.0.0.1"].includes(globalThis.location?.hostname);

export const API_URL = isLocal && USE_LOCAL_API_ON_LOCALHOST ? "http://127.0.0.1:5000" : PRODUCTION_API;