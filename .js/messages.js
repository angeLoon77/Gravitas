/** Traduz as mensagens de erro da API (em inglês) para o jogador. O que não conhecer, mostra como veio. */

const EXACT = {
  "Invalid username or password": "Usuário ou senha incorretos.",
  "Username already taken": "Esse nome de usuário já está em uso.",
  "Username and password are required.": "Digite o usuário e a senha.",
  "Username must have 3-20 characters: letters, numbers or underscore":
    "O usuário deve ter de 3 a 20 caracteres: letras, números ou _.",
  "Login required.": "Você precisa entrar para continuar.",
  "Internal Server Error":
    "Erro no servidor (o banco pode não ter respondido). Tente de novo em instantes.",
  "Cross-site request blocked.":
    "Este site não está liberado na API (confira FICHA_ALLOWED_ORIGINS no servidor).",
  "The quantity cannot be less or equal to 0": "A quantidade deve ser maior que zero.",
  "The item name cannot be empty": "Digite o nome do item.",
  "Item name cannot be empty.": "Digite o nome do item.",
  "Name cannot be empty.": "O nome não pode ficar vazio.",
  "Quantity must be a whole number.": "A quantidade deve ser um número inteiro.",
  "Level must be a whole number.": "O nível deve ser um número inteiro.",
  "Level must be at least 1.": "O nível deve ser pelo menos 1.",
  "This item is not on your inventory!": "Esse item não está no inventário.",
  "You can't remove more items than you have": "Você não tem tantos itens para remover.",
  "You can only assign a maximum of 4 points to each attribute.": "Cada atributo aceita no máximo 4 pontos.",
  "You must assign at least 1 point to each attribute.": "Cada atributo precisa de pelo menos 1 ponto.",
  "Invalid invite code.": "Código de convite inválido.",
  "Only the GM can do this.": "Só o mestre pode fazer isso.",
  "Player not found in this campaign.": "Jogador não encontrado nesta campanha.",
  "The GM cannot leave; delete the campaign instead.": "O mestre não pode sair: exclua a campanha.",
  "The GM does not bring a sheet.": "O mestre não leva ficha para a campanha.",
  "This campaign is full.": "Esta campanha está cheia.",
  "You are the GM of this campaign.": "Você é o mestre desta campanha.",
  "Could not create a campaign, try again.": "Não deu para criar agora. Tente de novo.",
  "Could not create a code, try again.": "Não deu para criar o código agora. Tente de novo.",
  "Could not reach the server. Check your connection and try again.":
    "Não foi possível falar com o servidor. Confira a conexão e tente de novo.",
};

const PATTERNS = [
  [/^Too many failed attempts\. Try again in (\d+) minute\(s\)\.$/,
    (m) => `Muitas tentativas erradas. Tente de novo em ${m[1]} minuto(s).`],
  [/^Password must have (\d+)-(\d+) characters$/,
    (m) => `A senha deve ter de ${m[1]} a ${m[2]} caracteres.`],
  [/^Cannot add (\d+) (.+) item\(s\): only (\d+) free$/,
    (m) => `Não cabe: só há ${m[3]} espaço(s) livre(s) no inventário.`],
  [/^A campaign can have at most (\d+) NPCs\.$/, (m) => `Uma campanha aceita no máximo ${m[1]} NPCs.`],
  [/^Name must have at most (\d+) characters\.$/, (m) => `O nome aceita no máximo ${m[1]} caracteres.`],
  [/^You can be the GM of at most (\d+) campaigns\.$/, (m) => `Você pode ser mestre de no máximo ${m[1]} campanhas.`],
  [/^campaign .* not found$/i, () => "Campanha não encontrada."],
  [/not found/i, () => "Ficha não encontrada."],
];

export function translate(err) {
  const message = err && err.message ? String(err.message) : String(err);
  if (Object.hasOwn(EXACT, message)) return EXACT[message];
  for (const [pattern, build] of PATTERNS) {
    const match = message.match(pattern);
    if (match) return build(match);
  }
  return message;
}