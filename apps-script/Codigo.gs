// Pousada Engenho do Vô: back-end da área privada (/gestao).
// Fica na planilha "Hóspedes e Pagamentos" (Extensões > Apps Script).
// Colunas da aba "Registros":
//   A Data | B Quarto | C Hóspedes | D Valor (R$) | E Forma de pagamento | F Check-in (data e hora) | G Check-out (12:00) | H Café | I Limpeza | J Encerrada em | K Recebido
//   Coluna I: "Pendente" ao cadastrar a locação; ao marcar o quarto como limpo vira "Limpo em dd/mm/aaaa hh:mm (quem)".
//   Linhas antigas, com a coluna I vazia, são ignoradas (não geram limpeza pendente).
//   Coluna K: "Sim" ou "Não" (já recebido). A camareira só recebe uma indicação de pago ou não, nunca valores.
//   Coluna J: preenchida quando o admin encerra a estadia ANTES do meio-dia (o quarto vira "pronto para limpeza" na hora).
//
// Dois acessos, definidos em Configurações do projeto > Propriedades do script:
//   USUARIO e SENHA                        -> administração (vê tudo, lança e edita)
//   USUARIO_CAMAREIRA e SENHA_CAMAREIRA    -> camareira (só vê livre/ocupado/pronto para limpeza, hóspedes e café de HOJE)
// Nenhuma senha fica neste arquivo.

const ABA = 'Registros';
const FUSO = 'America/Sao_Paulo';
const HORA_CHECKOUT = '12:00'; // check-out sempre ao meio-dia
const VERSAO = 'v15-validacao';
// Café da manhã: check-in de 00:00 até este horário conta o café no MESMO dia (chegou cedo ou de madrugada).
// Check-in depois disso (ex.: de 12:00 a 00:00) conta o quarto como ocupado no dia, mas o café só a partir do dia seguinte,
// e continua até o check-out. Quem chegou em dias anteriores conta sempre.
const HORA_LIMITE_CAFE = '09:00';
const SESSAO_SEGUNDOS = 6 * 60 * 60; // 6 horas (máximo do CacheService)
const MAX_ERROS = 5;                 // erros de login antes de bloquear
const BLOQUEIO_SEGUNDOS = 15 * 60;
const QUARTOS = 9;
const PAGAMENTOS = ['PIX', 'Dinheiro', 'Cartão de débito', 'Cartão de crédito']; // a mesma lista de gestao/gestao.js
const OCUPADA = 'A planilha está ocupada. Tente de novo em alguns segundos.';

function doPost(e) {
  try {
    const d = JSON.parse(e.postData.contents);

    if (d.acao === 'login') return entrar(d);

    const papel = papelDaSessao(d.token);
    if (!papel) return saida({ ok: false, erro: 'sessao' });
    // sair: a sessão deixa de valer no servidor, não só no aparelho
    if (d.acao === 'sair') { CacheService.getScriptCache().remove('s_' + d.token); return saida({ ok: true }); }
    if (d.acao === 'listar') return atender(d, papel);
    return comTrava(() => atender(d, papel)); // quem grava entra em fila; quem só lê, não
  } catch (err) {
    return saida({ ok: false, erro: String(err) });
  }
}

function comTrava(acao) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) return saida({ ok: false, erro: OCUPADA });
  try {
    const resposta = acao();
    SpreadsheetApp.flush(); // grava antes de soltar a trava, para o próximo da fila enxergar
    return resposta;
  } finally {
    lock.releaseLock();
  }
}

function atender(d, papel) {
    const aba = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(ABA);
    const agora = new Date();
    const hoje = Utilities.formatDate(agora, FUSO, 'yyyy-MM-dd');
    const hora = Utilities.formatDate(agora, FUSO, 'HH:mm'); // hora do servidor: o relógio do celular não manda

    if (d.acao === 'listar') {
      // A camareira NUNCA recebe valor, forma de pagamento ou datas de outros dias: o filtro é aqui, no servidor.
      const registros = papel === 'admin' ? listar(aba) : listarCamareira(aba, hoje, hora);
      return saida({ ok: true, papel: papel, hoje: hoje, hora: hora, registros: registros });
    }

    // Marcar quarto limpo: admin e camareira podem. Só vale para quarto que está "pronto para limpeza".
    if (d.acao === 'limpar') {
      const carimbo = 'Limpo em ' + Utilities.formatDate(agora, FUSO, 'dd/MM/yyyy HH:mm') + ' (' + (papel === 'admin' ? 'administração' : 'camareira') + ')';
      const valores = aba.getDataRange().getValues();
      let n = 0;
      for (let i = 1; i < valores.length; i++) {
        const l = valores[i];
        if (Number(l[1]) !== Number(d.quarto) || !temDatas(l)) continue;
        const ci = Utilities.formatDate(new Date(l[5]), FUSO, 'yyyy-MM-dd');
        const co = Utilities.formatDate(new Date(l[6]), FUSO, 'yyyy-MM-dd');
        if (precisaLimpeza(String(l[8] || ''), ci, co, hoje, hora, String(l[9] || '') !== '')) { aba.getRange(i + 1, 9).setValue(carimbo); n++; }
      }
      if (!n) return saida({ ok: false, erro: 'Este quarto não está pronto para limpeza.' });
      return saida({ ok: true });
    }

    if (papel !== 'admin') return saida({ ok: false, erro: 'Sem permissão para esta ação.' });

    if (d.acao === 'salvar') {
      const invalido = problemaNaReserva(d);
      if (invalido) return saida({ ok: false, erro: invalido });
      // a tela pode estar desatualizada (outro celular, reenvio): quem decide se o quarto está livre é o servidor
      const ci = diaDe(paraData(d.checkIn, HORA_CHECKOUT)), co = diaDe(paraData(d.checkOut, HORA_CHECKOUT));
      const bate = listar(aba).find((r) => r.quarto === Number(d.quarto) && ci < r.checkOut && r.checkIn < co);
      if (bate) return saida({ ok: false, erro: 'Este quarto já está ocupado de ' + brasil(bate.checkIn) + ' até ' + brasil(bate.checkOut) + '. Atualize a tela.' });
      // hora do relógio só vale para quem chega hoje; senão a hora digitada mudaria o café do dia da chegada
      const horaChegada = ci === hoje ? d.checkInHora : HORA_CHECKOUT;
      aba.appendRow([
        soData(d.data), Number(d.quarto), Number(d.hospedes), Number(d.valor),
        String(d.pagamento), paraData(d.checkIn, horaChegada), paraData(d.checkOut, HORA_CHECKOUT),
        d.cafe === 'Com café' ? 'Com café' : 'Sem café',
        'Pendente', // limpeza: vira "Limpo em ..." quando o quarto for marcado como limpo depois do check-out
        '', // J: Encerrada em (preenchida só se o admin encerrar antes do meio-dia)
        d.recebido === 'Sim' ? 'Sim' : 'Não' // K: já recebido
      ]);
      // formatos explícitos: o Sheets sozinho trocaria a coluna Data para data e hora
      const linha = aba.getLastRow();
      aba.getRange(linha, 1).setNumberFormat('dd/mm/yyyy');
      aba.getRange(linha, 4).setNumberFormat('"R$" #,##0.00');
      aba.getRange(linha, 6, 1, 2).setNumberFormat('dd/mm/yyyy hh:mm');
      return saida({ ok: true });
    }

    // Admin marca se a estadia já foi recebida (Sim) ou ainda não (Não). A tela indica qual estadia pelo check-in.
    if (d.acao === 'recebido') {
      if (!d.checkIn) return saida({ ok: false, erro: 'Estadia não informada.' });
      const valores = aba.getDataRange().getValues();
      for (let i = valores.length - 1; i >= 1; i--) {
        const l = valores[i];
        if (Number(l[1]) !== Number(d.quarto) || !temDatas(l)) continue;
        if (Utilities.formatDate(new Date(l[5]), FUSO, 'yyyy-MM-dd') !== d.checkIn) continue;
        aba.getRange(i + 1, 11).setValue(d.recebido === 'Sim' || d.recebido === true ? 'Sim' : 'Não');
        return saida({ ok: true });
      }
      return saida({ ok: false, erro: 'Estadia não encontrada' });
    }

    // Encerrar a estadia agora (check-out antecipado ou na hora): o quarto vira "pronto para limpeza" para admin e camareira.
    if (d.acao === 'encerrar') {
      const valores = aba.getDataRange().getValues();
      for (let i = valores.length - 1; i >= 1; i--) {
        const l = valores[i];
        if (Number(l[1]) !== Number(d.quarto) || !temDatas(l)) continue;
        const ci = Utilities.formatDate(new Date(l[5]), FUSO, 'yyyy-MM-dd');
        const co = Utilities.formatDate(new Date(l[6]), FUSO, 'yyyy-MM-dd');
        if (d.checkIn && ci !== d.checkIn) continue; // a tela indica qual estadia (importa na troca de hóspede no mesmo dia)
        const encerrada = String(l[9] || '') !== '';
        const limpeza = String(l[8] || '');
        // estadia ativa: já começou, ainda não terminou, não foi encerrada nem está pronta para limpeza
        if (encerrada || limpeza.indexOf('Limpo') === 0 || ci > hoje || co < hoje) continue;
        if (precisaLimpeza(limpeza, ci, co, hoje, hora, false)) continue;
        if (co > hoje) aba.getRange(i + 1, 7).setValue(paraData(hoje, HORA_CHECKOUT)).setNumberFormat('dd/mm/yyyy hh:mm'); // check-out passa a ser hoje
        // d.limpo: o admin escolheu "Livre" direto (quarto já está limpo); senão fica "Pendente" = pronto para limpeza
        // (inclusive linhas antigas passam a ter controle de limpeza)
        aba.getRange(i + 1, 9).setValue(d.limpo ? 'Limpo em ' + Utilities.formatDate(agora, FUSO, 'dd/MM/yyyy HH:mm') + ' (administração)' : 'Pendente');
        aba.getRange(i + 1, 10).setValue('Encerrada em ' + Utilities.formatDate(agora, FUSO, 'dd/MM/yyyy HH:mm') + ' (administração)');
        return saida({ ok: true });
      }
      return saida({ ok: false, erro: 'Não há estadia ativa neste quarto para encerrar.' });
    }

    return saida({ ok: false, erro: 'Ação desconhecida' });
}

function doGet() {
  return saida({ ok: true, versao: VERSAO, mensagem: 'Área privada da pousada. Use o site para entrar.' });
}

function entrar(d) {
  let errou = false;
  const resposta = comTrava(() => conferirLogin(d, () => { errou = true; })); // contagem de erros sem corrida
  if (errou) Utilities.sleep(1500); // a espera fica fora da trava, para não segurar os outros
  return resposta;
}

function conferirLogin(d, marcarErro) {
  const cache = CacheService.getScriptCache();
  // um contador por usuário: quem não sabe o nome de usuário não consegue bloquear o dono
  const chaveErros = 'erros_' + String(d.usuario || '').slice(0, 100);
  if (Number(cache.get(chaveErros) || 0) >= MAX_ERROS) {
    return saida({ ok: false, erro: 'Muitas tentativas. Aguarde 15 minutos.' });
  }
  const props = PropertiesService.getScriptProperties();
  const usuario = String(d.usuario || ''), senha = String(d.senha || '');

  const admin = props.getProperty('USUARIO') && props.getProperty('SENHA')
    ? iguais(usuario, props.getProperty('USUARIO')) & iguais(senha, props.getProperty('SENHA')) : 0;
  const camareira = props.getProperty('USUARIO_CAMAREIRA') && props.getProperty('SENHA_CAMAREIRA')
    ? iguais(usuario, props.getProperty('USUARIO_CAMAREIRA')) & iguais(senha, props.getProperty('SENHA_CAMAREIRA')) : 0;

  if (!props.getProperty('USUARIO') && !props.getProperty('USUARIO_CAMAREIRA')) {
    return saida({ ok: false, erro: 'Acesso ainda não configurado na planilha.' });
  }
  const papel = admin ? 'admin' : camareira ? 'camareira' : null;
  if (!papel) {
    marcarErro();
    cache.put(chaveErros, String(Number(cache.get(chaveErros) || 0) + 1), BLOQUEIO_SEGUNDOS);
    return saida({ ok: false, erro: 'Usuário ou senha incorretos.' });
  }
  cache.remove(chaveErros);
  const token = Utilities.getUuid() + Utilities.getUuid();
  cache.put('s_' + token, papel, SESSAO_SEGUNDOS);
  return saida({ ok: true, token: token, papel: papel });
}

// devolve 'admin', 'camareira' ou null. Sessões criadas antes desta versão guardavam '1' e eram do admin.
function papelDaSessao(token) {
  if (!token) return null;
  const v = CacheService.getScriptCache().get('s_' + token);
  if (v === 'camareira') return 'camareira';
  if (v === 'admin' || v === '1') return 'admin';
  return null;
}

// comparação sem parar no primeiro caractere diferente
function iguais(a, b) {
  let r = a.length === b.length ? 0 : 1;
  for (let i = 0; i < Math.max(a.length, b.length); i++) r |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return r === 0 ? 1 : 0;
}

// Data no formato aaaa-mm-dd que existe de verdade (31/02 não passa)
function diaExiste(txt) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(txt))) return false;
  const data = paraData(txt, HORA_CHECKOUT);
  return !isNaN(data.getTime()) && diaDe(data) === String(txt);
}

// Confere o que veio da tela antes de gravar; devolve o motivo da recusa ou ''
function problemaNaReserva(d) {
  const quarto = Number(d.quarto), hospedes = Number(d.hospedes), valor = Number(d.valor);
  if (!(Number.isInteger(quarto) && quarto >= 1 && quarto <= QUARTOS)) return 'Quarto inválido.';
  if (!(Number.isInteger(hospedes) && hospedes >= 1 && hospedes <= 99)) return 'Quantidade de hóspedes inválida.';
  if (!(isFinite(valor) && valor > 0)) return 'Valor inválido.';
  if (PAGAMENTOS.indexOf(d.pagamento) < 0) return 'Forma de pagamento inválida.';
  if (![d.data, d.checkIn, d.checkOut].every(diaExiste)) return 'Data inválida.';
  if (!(d.checkIn < d.checkOut)) return 'O check-out precisa ser depois do check-in.';
  return '';
}

// Linha digitada à mão sem check-in ou check-out válidos é ignorada, em vez de derrubar o painel inteiro
function dataValida(v) { return v !== '' && !isNaN(new Date(v).getTime()); }
function temDatas(l) { return dataValida(l[5]) && dataValida(l[6]); }
function diaDe(data) { return Utilities.formatDate(data, FUSO, 'yyyy-MM-dd'); }
function brasil(dia) { return dia.split('-').reverse().join('/'); }

function lerLinhas(aba) {
  return aba.getDataRange().getValues().slice(1).filter((l) => l[1] !== '' && temDatas(l));
}

function listar(aba) {
  return lerLinhas(aba).map((l) => ({
    data: dataValida(l[0]) ? diaDe(new Date(l[0])) : '',
    quarto: Number(l[1]),
    hospedes: Number(l[2]),
    valor: Number(l[3]),
    pagamento: String(l[4]),
    checkIn: Utilities.formatDate(new Date(l[5]), FUSO, 'yyyy-MM-dd'),
    checkInHora: Utilities.formatDate(new Date(l[5]), FUSO, 'HH:mm'),
    checkOut: Utilities.formatDate(new Date(l[6]), FUSO, 'yyyy-MM-dd'),
    cafe: String(l[7] || ''),
    limpeza: String(l[8] || ''),
    encerrado: String(l[9] || '') !== '',
    recebido: String(l[10] || '')
  }));
}

// Quarto pronto para limpeza: locação nova (coluna I = Pendente) cujo check-out já passou (ou que foi encerrada)
// (dias anteriores, ou hoje a partir das 12:00). Continua assim, mesmo em outro dia, até alguém marcar como limpo.
// Se a estadia foi encerrada pelo admin, o quarto está pronto para limpeza na hora, sem esperar o meio-dia.
function precisaLimpeza(limpeza, checkIn, checkOut, hoje, hora, encerrada) {
  if (limpeza !== 'Pendente') return false;
  if (encerrada) return true;
  return checkIn < checkOut && (checkOut < hoje || (checkOut === hoje && hora >= HORA_CHECKOUT));
}

// Para a camareira: só se está pago ('sim'), não pago ('nao') ou sem informação ('nd'). Nunca valor nem forma de pagamento.
function pagoDe(r) {
  return r.recebido === 'Sim' ? 'sim' : r.recebido === 'Não' ? 'nao' : 'nd';
}

// Camareira: só o que importa HOJE, sem valor, pagamento nem datas.
//  - situacao "ocupado": hóspede no quarto (hospedes e café); chegaHoje = o check-in é hoje
//  - situacao "saindo": check-out é hoje e ainda não deu meio-dia (hóspede ainda no quarto: hospedes e café)
//  - situacao "limpeza": quarto liberado (check-out passou do meio-dia) e ainda não marcado como limpo
function listarCamareira(aba, hoje, hora) {
  const saida = [], jaLimpeza = {};
  listar(aba).forEach((r) => {
    // conta no café de hoje: dormiu aqui na noite anterior ou chegou na madrugada (até HORA_LIMITE_CAFE)
    const cafeHoje = r.cafe === 'Com café' && (r.checkIn < hoje || (r.checkInHora || '99:99') <= HORA_LIMITE_CAFE);
    if (!r.encerrado && r.checkIn <= hoje && hoje < r.checkOut) {
      saida.push({ quarto: r.quarto, situacao: 'ocupado', hospedes: r.hospedes, cafe: r.cafe, chegaHoje: r.checkIn === hoje, cafeHoje: cafeHoje, pago: pagoDe(r) });
    } else if (!r.encerrado && r.checkOut === hoje && r.checkIn < r.checkOut && hora < HORA_CHECKOUT) {
      saida.push({ quarto: r.quarto, situacao: 'saindo', hospedes: r.hospedes, cafe: r.cafe, cafeHoje: cafeHoje, pago: pagoDe(r) });
    } else if (precisaLimpeza(r.limpeza, r.checkIn, r.checkOut, hoje, hora, r.encerrado) && !jaLimpeza[r.quarto]) {
      jaLimpeza[r.quarto] = true; // uma linha por quarto, mesmo que várias locações tenham ficado sem limpar
      saida.push({ quarto: r.quarto, situacao: 'limpeza' });
    }
  });
  return saida;
}

// Só a data (sem horário): meia-noite no fuso de São Paulo
function soData(txt) {
  const s = String(txt);
  let a, m, d;
  if (s.indexOf('/') >= 0) { [d, m, a] = s.split('/'); }
  else { [a, m, d] = s.split('-'); }
  return Utilities.parseDate(a + '-' + ('0' + m).slice(-2) + '-' + ('0' + d).slice(-2), FUSO, 'yyyy-MM-dd');
}

// Data (dd/mm/aaaa ou aaaa-mm-dd) + hora (HH:mm, padrão 12:00), no fuso de São Paulo
function paraData(txt, hora) {
  const s = String(txt);
  let a, m, d;
  if (s.indexOf('/') >= 0) { [d, m, a] = s.split('/'); }
  else { [a, m, d] = s.split('-'); }
  const h = /^\d{1,2}:\d{2}$/.test(String(hora || '')) ? String(hora) : '12:00';
  const texto = a + '-' + ('0' + m).slice(-2) + '-' + ('0' + d).slice(-2) + ' ' + ('0' + h).slice(-5);
  return Utilities.parseDate(texto, FUSO, 'yyyy-MM-dd HH:mm');
}

function saida(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
