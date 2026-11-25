// Roda o apps-script/Codigo.gs de verdade, com planilha, cache e relógio do Google simulados
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const codigo = readFileSync(new URL("../apps-script/Codigo.gs", import.meta.url), "utf8");

function formatDate(d, fuso, f) {
  if (isNaN(d)) throw new Error("Invalid time value");
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: fuso, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(d).map((x) => [x.type, x.value]));
  return f.replace("yyyy", p.year).replace("MM", p.month).replace("dd", p.day).replace("HH", p.hour).replace("mm", p.minute);
}

function servidor() {
  const cache = new Map(), linhas = [["cabeçalho"]];
  const trava = { ocupada: false, presa: false, dormiuTravado: [] };
  const pegar = () => (trava.ocupada ? false : (trava.presa = true));
  const aba = {
    getDataRange: () => ({ getValues: () => linhas }), appendRow: (l) => linhas.push(l), getLastRow: () => linhas.length,
    getRange: (i, c) => ({ setValue(v) { linhas[i - 1][c - 1] = v; return this; }, setNumberFormat() { return this; } })
  };
  const props = { USUARIO: "dono", SENHA: "certa", USUARIO_CAMAREIRA: "cam", SENHA_CAMAREIRA: "outra" };
  const ctx = {
    LockService: { getScriptLock: () => ({ tryLock: pegar, waitLock() { if (!pegar()) throw new Error("Lock timeout"); }, releaseLock() { trava.presa = false; } }) },
    Utilities: { formatDate, sleep() { trava.dormiuTravado.push(trava.presa); }, getUuid: () => Math.random().toString(36).slice(2),
      parseDate: (s) => new Date(s.replace(" ", "T") + (s.length > 10 ? ":00" : "T00:00:00") + "-03:00") },
    CacheService: { getScriptCache: () => ({ get: (k) => cache.get(k), put: (k, v) => cache.set(k, v), remove: (k) => cache.delete(k) }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] }) },
    SpreadsheetApp: { flush() {}, getActiveSpreadsheet: () => ({ getSheetByName: () => aba }) },
    ContentService: { createTextOutput: (t) => ({ setMimeType: () => JSON.parse(t) }), MimeType: {} }
  };
  vm.createContext(ctx);
  vm.runInContext(codigo, ctx);
  const post = (o) => ctx.doPost({ postData: { contents: JSON.stringify(o) } });
  const login = (usuario, senha) => post({ acao: "login", usuario, senha });
  return { ctx, post, login, linhas, trava, token: login("dono", "certa").token };
}

const reserva = (token, mais = {}) => ({ token, acao: "salvar", data: "2030-01-10", quarto: 3, hospedes: 2, valor: 300, pagamento: "PIX",
  cafe: "Com café", recebido: "Sim", checkIn: "2030-01-10", checkInHora: "08:30", checkOut: "2030-01-12", ...mais });

test("recusa reserva que bate com outra no mesmo quarto", () => {
  const s = servidor();
  assert.equal(s.post(reserva(s.token)).ok, true);
  assert.equal(s.post(reserva(s.token)).ok, false, "mesma reserva de novo");
  assert.match(s.post(reserva(s.token, { checkIn: "2030-01-11", checkOut: "2030-01-15" })).erro, /já está ocupado/);
  assert.equal(s.post(reserva(s.token, { checkIn: "2030-01-12", checkOut: "2030-01-13" })).ok, true, "entra no dia da saída");
  assert.equal(s.post(reserva(s.token, { quarto: 4 })).ok, true, "outro quarto");
  assert.equal(s.linhas.length - 1, 3);
});

test("erros de um estranho não bloqueiam o dono; erros no mesmo usuário bloqueiam", () => {
  const s = servidor();
  for (let i = 0; i < 6; i++) s.login("estranho", "x");
  assert.equal(s.login("dono", "certa").ok, true);
  for (let i = 0; i < 5; i++) s.login("cam", "errada");
  assert.match(s.login("cam", "outra").erro, /Muitas tentativas/);
  assert.equal(s.login("dono", "certa").ok, true);
});

test("linha incompleta na planilha não derruba a lista nem as ações", () => {
  const s = servidor();
  s.linhas.push(["", 3, 1, 0, "PIX", "", "", "", "Pendente", "", ""]);
  assert.equal(s.post(reserva(s.token)).ok, true);
  const lista = s.post({ acao: "listar", token: s.token });
  assert.equal(lista.ok, true);
  assert.equal(lista.registros.length, 1);
  assert.equal(s.post({ acao: "recebido", token: s.token, quarto: 3, checkIn: "2030-01-10", recebido: "Não" }).ok, true);
  assert.doesNotMatch(String(s.post({ acao: "limpar", token: s.token, quarto: 3 }).erro), /Invalid/);
});

test("data lançada sem preencher não derruba a lista", () => {
  const s = servidor();
  s.post(reserva(s.token));
  s.linhas[1][0] = "";
  assert.equal(s.post({ acao: "listar", token: s.token }).registros[0].data, "");
});

test("reserva para outro dia entra com chegada 12:00 e não conta café no dia da chegada", () => {
  const s = servidor();
  s.post(reserva(s.token)); // digitada às 08:30, para uma data que não é hoje
  assert.equal(s.post({ acao: "listar", token: s.token }).registros[0].checkInHora, "12:00");
  assert.equal(s.ctx.listarCamareira({ getDataRange: () => ({ getValues: () => s.linhas }) }, "2030-01-10", "10:00")[0].cafeHoje, false);
});

test("check-in de hoje mantém a hora do registro", () => {
  const s = servidor();
  const hoje = formatDate(new Date(), "America/Sao_Paulo", "yyyy-MM-dd");
  s.post(reserva(s.token, { checkIn: hoje, checkOut: "2099-01-01", checkInHora: "08:30" }));
  assert.equal(s.post({ acao: "listar", token: s.token }).registros[0].checkInHora, "08:30");
});

test("recusa dados inválidos sem gravar nada", () => {
  const s = servidor();
  const ruins = {
    "quarto 99": { quarto: 99 }, "quarto 0": { quarto: 0 }, "sem hóspedes": { hospedes: 0 }, "meio hóspede": { hospedes: 1.5 },
    "valor texto": { valor: "abc" }, "valor zero": { valor: 0 }, "valor negativo": { valor: -5 },
    "pagamento fora da lista": { pagamento: "=HYPERLINK(1)" }, "saída antes da entrada": { checkIn: "2030-02-05", checkOut: "2030-02-01" },
    "saída no mesmo dia": { checkOut: "2030-01-10" }, "data inexistente": { checkOut: "2030-02-31" }, "data vazia": { checkIn: "" },
    "data do lançamento ruim": { data: "ontem" }
  };
  for (const [nome, mais] of Object.entries(ruins)) assert.equal(s.post(reserva(s.token, mais)).ok, false, nome);
  assert.equal(s.linhas.length, 1);
});

test("o servidor aceita exatamente as formas de pagamento da tela", () => {
  const tela = readFileSync(new URL("../gestao/gestao.js", import.meta.url), "utf8").match(/const PAGAMENTOS = (\[.*?\]);/)[1];
  const s = servidor();
  JSON.parse(tela).forEach((p, i) => assert.equal(s.post(reserva(s.token, { quarto: i + 1, pagamento: p })).ok, true, p));
});

test("sair encerra a sessão no servidor, para os dois perfis", () => {
  const s = servidor();
  for (const [u, p] of [["dono", "certa"], ["cam", "outra"]]) {
    const token = s.login(u, p).token;
    assert.equal(s.post({ acao: "sair", token }).ok, true);
    assert.equal(s.post({ acao: "listar", token }).erro, "sessao");
  }
});

test("a trava só vale para gravar; ler e entrar não entram na fila de quem grava", () => {
  const s = servidor();
  s.trava.ocupada = true; // outra gravação segurando a trava
  assert.equal(s.post({ acao: "listar", token: s.token }).ok, true);
  assert.match(s.post(reserva(s.token)).erro, /ocupada/);
  assert.equal(s.linhas.length, 1);
});

test("a espera da senha errada acontece fora da trava", () => {
  const s = servidor();
  s.login("dono", "errada");
  assert.deepEqual(s.trava.dormiuTravado, [false]);
});

test("a ação checkout, sem uso, não existe mais", () => {
  const s = servidor();
  s.post(reserva(s.token));
  assert.equal(s.post({ acao: "checkout", token: s.token, quarto: 3, checkIn: "2030-01-10", checkOut: "2031-01-01" }).ok, false);
});
