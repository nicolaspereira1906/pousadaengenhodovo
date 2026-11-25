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
  const aba = {
    getDataRange: () => ({ getValues: () => linhas }), appendRow: (l) => linhas.push(l), getLastRow: () => linhas.length,
    getRange: (i, c) => ({ setValue(v) { linhas[i - 1][c - 1] = v; return this; }, setNumberFormat() { return this; } })
  };
  const props = { USUARIO: "dono", SENHA: "certa", USUARIO_CAMAREIRA: "cam", SENHA_CAMAREIRA: "outra" };
  const ctx = {
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    Utilities: { formatDate, sleep() {}, getUuid: () => Math.random().toString(36).slice(2),
      parseDate: (s) => new Date(s.replace(" ", "T") + (s.length > 10 ? ":00" : "T00:00:00") + "-03:00") },
    CacheService: { getScriptCache: () => ({ get: (k) => cache.get(k), put: (k, v) => cache.set(k, v), remove: (k) => cache.delete(k) }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] }) },
    SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheetByName: () => aba }) },
    ContentService: { createTextOutput: (t) => ({ setMimeType: () => JSON.parse(t) }), MimeType: {} }
  };
  vm.createContext(ctx);
  vm.runInContext(codigo, ctx);
  const post = (o) => ctx.doPost({ postData: { contents: JSON.stringify(o) } });
  const login = (usuario, senha) => post({ acao: "login", usuario, senha });
  return { ctx, post, login, linhas, token: login("dono", "certa").token };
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
