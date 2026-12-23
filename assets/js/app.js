import { MESES, noites, plural, textoHospedes, linkWhatsApp, linkBooking } from "./reserva.js";

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];

// o número vem do link que o build.py escreve na página: um lugar só para trocar
const WHATSAPP = $("#btn-alugar").href.match(/wa\.me\/(\d+)/)[1];
const BOOKING = $("#btn-booking").href.split("?")[0];

function registrar(evento) {
  window.dataLayer?.push({ event: evento });
  window.fbq?.("track", "Contact", { content_name: evento });
}

// ---------- topo ----------
const topo = $(".topo");
const aoRolar = () => topo.classList.toggle("solido", scrollY > 40);
addEventListener("scroll", aoRolar, { passive: true });
aoRolar();

// ---------- estado da reserva ----------
const hoje = new Date();
hoje.setHours(0, 0, 0, 0);
const estado = { entrada: null, saida: null, adultos: 2, criancas: 0 };
let previa = null; // dia sob o mouse enquanto escolhe a saída

// ---------- calendário ----------
const mesesEl = $("#cal-meses");
const primeiroMes = new Date(hoje.getFullYear(), hoje.getMonth(), 1);
const ultimoMes = new Date(hoje.getFullYear() + 1, hoje.getMonth(), 1);
let vista = primeiroMes;
const doisMeses = matchMedia("(min-width: 1100px)");

function desenharCalendario() {
  const qtd = doisMeses.matches ? 2 : 1;
  mesesEl.classList.toggle("dois", qtd === 2);
  mesesEl.innerHTML = "";
  for (let i = 0; i < qtd; i++) {
    const mes = new Date(vista.getFullYear(), vista.getMonth() + i, 1);
    const bloco = document.createElement("div");
    bloco.className = "cal-mes";
    let html = `<h3>${MESES[mes.getMonth()]} ${mes.getFullYear()}</h3><div class="cal-grade">`;
    html += ["D", "S", "T", "Q", "Q", "S", "S"].map((l, j) =>
      `<abbr title="${["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"][j]}">${l}</abbr>`).join("");
    html += "<span></span>".repeat(mes.getDay());
    const dias = new Date(mes.getFullYear(), mes.getMonth() + 1, 0).getDate();
    for (let d = 1; d <= dias; d++) {
      const data = new Date(mes.getFullYear(), mes.getMonth(), d);
      html += `<button type="button" class="dia${+data === +hoje ? " hoje" : ""}" data-t="${+data}"` +
        ` aria-label="${d} de ${MESES[mes.getMonth()]}"${data < hoje ? " disabled" : ""}>${d}</button>`;
    }
    bloco.innerHTML = html + "</div>";
    mesesEl.append(bloco);
  }
  $("#cal-ant").disabled = +vista <= +primeiroMes;
  $("#cal-prox").disabled = new Date(vista.getFullYear(), vista.getMonth() + qtd - 1, 1) >= ultimoMes;
  pintar();
}

function pintar() {
  const { entrada, saida } = estado;
  const fim = saida ?? (entrada && previa > entrada ? previa : null);
  for (const b of $$(".dia", mesesEl)) {
    const t = +b.dataset.t;
    b.classList.toggle("inicio", t === entrada);
    b.classList.toggle("tem-fim", !!fim);
    b.classList.toggle("fim", t === fim);
    b.classList.toggle("meio", !!fim && t > entrada && t < fim);
    b.setAttribute("aria-pressed", t === entrada || t === saida);
  }
}

mesesEl.addEventListener("click", (ev) => {
  const b = ev.target.closest(".dia");
  if (!b || b.disabled) return;
  const t = +b.dataset.t;
  if (!estado.entrada || estado.saida || t < estado.entrada) {
    estado.entrada = t;
    estado.saida = null;
  } else if (t > estado.entrada) {
    estado.saida = t;
  }
  previa = null;
  pintar();
  atualizar();
});
mesesEl.addEventListener("mouseover", (ev) => {
  const b = ev.target.closest(".dia");
  if (!b || !estado.entrada || estado.saida) return;
  previa = +b.dataset.t;
  pintar();
});
mesesEl.addEventListener("mouseleave", () => { previa = null; pintar(); });

$("#cal-ant").addEventListener("click", () => {
  vista = new Date(vista.getFullYear(), vista.getMonth() - 1, 1);
  desenharCalendario();
});
$("#cal-prox").addEventListener("click", () => {
  vista = new Date(vista.getFullYear(), vista.getMonth() + 1, 1);
  desenharCalendario();
});
doisMeses.addEventListener("change", desenharCalendario);

// ---------- hóspedes ----------
for (const c of $$(".contador")) {
  const campo = c.dataset.campo;
  const [menos, mais] = $$("button", c);
  const saidaEl = $("output", c);
  const mostrar = () => {
    saidaEl.value = estado[campo];
    menos.disabled = estado[campo] <= +c.dataset.min;
    mais.disabled = estado[campo] >= +c.dataset.max;
  };
  c.addEventListener("click", (ev) => {
    const passo = +ev.target.closest("button")?.dataset.passo || 0;
    if (!passo) return;
    estado[campo] = Math.min(+c.dataset.max, Math.max(+c.dataset.min, estado[campo] + passo));
    mostrar();
    atualizar();
  });
  mostrar();
}

// ---------- resumo e botões ----------
const btnAlugar = $("#btn-alugar");
const barra = $("#barra-movel");
const barraBtn = $("#barra-btn");

function dados() {
  return { ...estado, entrada: estado.entrada && new Date(estado.entrada), saida: estado.saida && new Date(estado.saida) };
}

function atualizar() {
  const d = dados();
  const pronto = !!(d.entrada && d.saida);
  const curta = (x) => `${x.getDate()} ${MESES[x.getMonth()].slice(0, 3)}`;

  $("#dica").innerHTML = !d.entrada ? "Toque na data de <b>entrada</b>"
    : !d.saida ? "Agora toque na data de <b>saída</b>" : "Para mudar, toque em outra data de entrada.";

  let resumo = "";
  if (pronto) {
    resumo = `${curta(d.entrada)} → ${curta(d.saida)} · ${plural(noites(d.entrada, d.saida), "noite", "noites")}` +
      ` · ${textoHospedes(d)}`;
  }
  $("#resumo").textContent = resumo;

  btnAlugar.setAttribute("aria-disabled", !pronto);
  btnAlugar.classList.toggle("pronto", pronto);
  btnAlugar.href = pronto ? linkWhatsApp(WHATSAPP, d) : `https://wa.me/${WHATSAPP}`;
  $("#btn-booking").href = linkBooking(BOOKING, d);

  $("#barra-resumo").textContent = pronto ? resumo : d.entrada ? "Falta a data de saída" : "Escolha suas datas";
  barraBtn.textContent = pronto ? "Quero alugar!" : "Ver datas";
  barraBtn.href = pronto ? btnAlugar.href : "#reservar";
  barraBtn.target = pronto ? "_blank" : "";
  barraBtn.classList.toggle("pronto", pronto);
  marcarPassos(pronto);
}

// ---------- passos da reserva (Steps) ----------
function marcarPassos(pronto) {
  let ol = $(".passos");
  if (!ol) {
    ol = document.createElement("ol");
    ol.className = "passos";
    ol.innerHTML = "<li>Datas</li><li>Hóspedes</li><li>WhatsApp</li>";
    $("#dica").before(ol);
  }
  [...ol.children].forEach((li, i) => {
    const feito = pronto && i < 2, agora = i === (pronto ? 2 : 0);
    li.className = feito ? "feito" : agora ? "agora" : "";
    li.toggleAttribute("aria-current", agora);
  });
}

btnAlugar.addEventListener("click", (ev) => {
  if (btnAlugar.getAttribute("aria-disabled") === "true") {
    ev.preventDefault();
    const dica = $("#dica");
    dica.animate([{ color: "#a8641f", scale: 1.06 }, { scale: 1 }], { duration: 600 });
    return;
  }
  registrar("whatsapp_reserva");
});
barraBtn.addEventListener("click", () => { if (barraBtn.target) registrar("whatsapp_reserva"); });
$("#btn-booking").addEventListener("click", () => registrar("booking"));
for (const a of $$("[data-evento]")) a.addEventListener("click", () => registrar(a.dataset.evento));

// a barra do celular aparece quando o formulário sai da tela
new IntersectionObserver(([e]) => barra.classList.toggle("visivel", !e.isIntersecting && scrollY > 200))
  .observe($("#reservar"));

desenharCalendario();
atualizar();

// ---------- galeria ----------
const fotos = $$(".foto");
for (const f of $$(".filtros button")) {
  f.addEventListener("click", () => {
    for (const o of $$(".filtros button")) {
      o.classList.toggle("ativo", o === f);
      o.setAttribute("aria-pressed", o === f);
    }
    for (const foto of fotos) foto.hidden = !!f.dataset.filtro && foto.dataset.cat !== f.dataset.filtro;
    $("#galeria").closest(".carrossel").atualizar?.();
  });
}

const lb = $("#lightbox");
let visiveis = [];
let atual = 0;
function mostrarFoto(i) {
  atual = (i + visiveis.length) % visiveis.length;
  const btn = $("button[data-full]", visiveis[atual]);
  $("#lb-img").src = btn.dataset.full;
  $("#lb-img").alt = $("img", btn).alt;
  $("#lb-legenda").textContent = $("figcaption, h3", visiveis[atual]).textContent;
}
document.addEventListener("click", (ev) => {
  const btn = ev.target.closest("button[data-full]");
  if (!btn) return;
  visiveis = [...btn.closest(".trilho").children].filter((f) => !f.hidden);
  mostrarFoto(visiveis.findIndex((f) => f.contains(btn)));
  lb.showModal();
});
$(".lb-fechar").addEventListener("click", () => lb.close());
$(".lb-ant").addEventListener("click", () => mostrarFoto(atual - 1));
$(".lb-prox").addEventListener("click", () => mostrarFoto(atual + 1));
lb.addEventListener("click", (ev) => { if (ev.target === lb) lb.close(); });
lb.addEventListener("keydown", (ev) => {
  if (ev.key === "ArrowLeft") mostrarFoto(atual - 1);
  if (ev.key === "ArrowRight") mostrarFoto(atual + 1);
});
let toqueX = 0;
lb.addEventListener("touchstart", (ev) => { toqueX = ev.touches[0].clientX; }, { passive: true });
lb.addEventListener("touchend", (ev) => {
  const dx = ev.changedTouches[0].clientX - toqueX;
  if (Math.abs(dx) > 50) mostrarFoto(atual + (dx < 0 ? 1 : -1));
});

// ---------- vídeos: YouTube e Instagram só carregam quando a pessoa clica ----------
const criarPlayer = (src, titulo) => {
  const f = document.createElement("iframe");
  f.src = src;
  f.title = titulo;
  f.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen";
  f.allowFullscreen = true;
  return f;
};
for (const b of $$(".yt")) {
  b.addEventListener("click", () => {
    const f = criarPlayer(`https://www.youtube-nocookie.com/embed/${b.dataset.id}?autoplay=1&rel=0`, b.getAttribute("aria-label"));
    b.replaceWith(f);
    f.focus();
  });
}
const janela = $("#reel-janela");
for (const b of $$(".ig")) {
  b.addEventListener("click", () => {
    janela.append(criarPlayer(`https://www.instagram.com/reel/${b.dataset.id}/embed/`, b.getAttribute("aria-label")));
    janela.showModal();
  });
}
$(".reel-fechar").addEventListener("click", () => janela.close());
janela.addEventListener("click", (ev) => { if (ev.target === janela) janela.close(); }); // toque fora do vídeo
janela.addEventListener("close", () => $("iframe", janela)?.remove()); // remover o player para o som

// ---------- tempo (Open-Meteo, grátis e sem chave) ----------
const TEMPO = [[0, "Sol"], [2, "Sol e nuvens"], [3, "Nublado"], [48, "Neblina"], [67, "Chuva"], [77, "Neve"], [82, "Pancadas"], [99, "Trovoadas"]];
const tempo = (codigo) => TEMPO.find(([max]) => codigo <= max)?.[1] ?? "";
fetch("https://api.open-meteo.com/v1/forecast?latitude=-22.7557&longitude=-46.1484" +
  "&daily=weather_code,temperature_2m_max,temperature_2m_min&timezone=America%2FSao_Paulo&forecast_days=5")
  .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
  .then(({ daily }) => {
    $("#clima-dias").innerHTML = daily.time.map((dia, i) => {
      const nome = i === 0 ? "hoje" : new Date(`${dia}T12:00`).toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", "");
      return `<div class="clima-dia"><b>${nome}</b><span>${tempo(daily.weather_code[i])}</span>` +
        `${Math.round(daily.temperature_2m_max[i])}° / ${Math.round(daily.temperature_2m_min[i])}°</div>`;
    }).join("");
    $("#clima").hidden = false;
  })
  .catch(() => {}); // sem previsão, o bloco continua escondido

// ---------- entrada dos blocos ao rolar ----------
const observador = new IntersectionObserver((itens) => {
  for (const i of itens) if (i.isIntersecting) { i.target.classList.add("visto"); observador.unobserve(i.target); }
}, { rootMargin: "0px 0px -8% 0px" });
for (const el of $$(".reveal")) observador.observe(el);

// ---------- notas do topo contam até o valor ----------
if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
  for (const el of $$(".nota-valor")) {
    const alvo = +el.dataset.alvo;
    const inicio = performance.now() + 1100;
    const passo = (agora) => {
      const t = Math.min(1, Math.max(0, (agora - inicio) / 1200));
      el.textContent = (alvo * (1 - (1 - t) ** 3)).toFixed(1).replace(".", ",");
      if (t < 1) requestAnimationFrame(passo);
    };
    requestAnimationFrame(passo);
  }
}

// ---------- mapa: no celular abre mostrando Camanducaia e Monte Verde ----------
const mapa = $(".mapa-ilustrado");
if (mapa) mapa.scrollLeft = (mapa.scrollWidth - mapa.clientWidth) * 0.3;

// ---------- slides: arrastar, setas, contador e troca automática ----------
const semMovimento = matchMedia("(prefers-reduced-motion: reduce)").matches;
const telaLarga = matchMedia("(min-width: 761px)");
function iniciarCarrossel(c) {
  const trilho = $(".trilho", c);
  const cont = $(".c-cont", c);
  const itens = () => [...trilho.children].filter((i) => !i.hidden);
  for (const el of trilho.children) el.classList.remove("reveal");
  let indice = 0;
  let timer = null;
  const parar = () => { clearInterval(timer); timer = null; };
  let escolhido = null; // item pedido pelas setas; vale até a pessoa rolar com o dedo ou o mouse
  const marcar = () => {
    const lista = itens();
    if (escolhido !== null) indice = escolhido;
    else {
      // celular: vale o item do meio. Computador (vários visíveis): o foco anda da esquerda (início) até a direita
      // (fim), para o primeiro e o último também ficarem em destaque
      const max = trilho.scrollWidth - trilho.clientWidth;
      const fracao = !telaLarga.matches ? 0.5 : max > 0 ? trilho.scrollLeft / max : 0;
      const foco = trilho.scrollLeft + trilho.clientWidth * fracao;
      let dist = Infinity;
      lista.forEach((el, i) => {
        const d = Math.abs(el.offsetLeft + el.clientWidth / 2 - foco);
        if (d < dist) { dist = d; indice = i; }
      });
    }
    lista.forEach((el, i) => el.classList.toggle("ativo", i === indice));
    cont.textContent = `${indice + 1} / ${lista.length}`;
  };
  const ir = (i) => {
    const lista = itens();
    escolhido = (i + lista.length) % lista.length;
    const el = lista[escolhido];
    trilho.scrollTo({ left: el.offsetLeft - (trilho.clientWidth - el.clientWidth) / 2, behavior: semMovimento ? "auto" : "smooth" });
    marcar();
  };
  let pedido = 0;
  trilho.addEventListener("scroll", () => { cancelAnimationFrame(pedido); pedido = requestAnimationFrame(marcar); }, { passive: true });
  $(".c-ant", c).addEventListener("click", () => { parar(); ir(indice - 1); });
  $(".c-prox", c).addEventListener("click", () => { parar(); ir(indice + 1); });
  // quem mexe no slide assume o controle: a troca automática para de vez
  let mexeu = false;
  for (const ev of ["pointerdown", "wheel", "keydown"]) trilho.addEventListener(ev, () => { mexeu = true; escolhido = null; parar(); }, { passive: true });
  if (c.hasAttribute("data-auto") && !semMovimento) {
    new IntersectionObserver(([e]) => {
      if (e.isIntersecting && !mexeu && !timer) timer = setInterval(() => ir(indice + 1), 4500);
      if (!e.isIntersecting) parar();
    }, { threshold: 0.5 }).observe(c);
  }
  c.atualizar = () => { escolhido = null; trilho.scrollTo({ left: 0 }); marcar(); };
  marcar();
}
$$(".carrossel").forEach(iniciarCarrossel);

// ---------- topo: as outras fotos só baixam depois que a página já abriu ----------
const carregarTopo = () => {
  for (const img of $$(".hero-fundo img[data-src]")) {
    img.srcset = img.dataset.srcset;
    img.src = img.dataset.src;
    img.removeAttribute("data-src");
  }
};
if (document.readyState === "complete") carregarTopo();
else addEventListener("load", carregarTopo);

// ---------- menu acompanha a seção na tela (Anchor) ----------
const elos = $$(".topo nav a");
const secoes = new IntersectionObserver((itens) => {
  for (const i of itens) {
    if (!i.isIntersecting) continue;
    for (const a of elos) a.classList.toggle("ativo", a.hash === `#${i.target.id}`);
  }
}, { rootMargin: "-40% 0px -55% 0px" });
for (const s of $$("section[id]")) secoes.observe(s);

// ---------- botão flutuante de voltar ao topo, com o quanto já foi lido (FloatButton) ----------
const subir = document.createElement("button");
subir.type = "button";
subir.className = "flutuante";
subir.setAttribute("aria-label", "Voltar ao topo");
subir.innerHTML = '<span aria-hidden="true">↑</span>';
subir.addEventListener("click", () => scrollTo({ top: 0, behavior: "smooth" }));
document.body.append(subir);
const medir = () => {
  const total = document.documentElement.scrollHeight - innerHeight;
  subir.style.setProperty("--lido", `${total > 0 ? Math.round((scrollY / total) * 100) : 0}%`);
  subir.classList.toggle("visivel", scrollY > innerHeight);
};
addEventListener("scroll", medir, { passive: true });
medir();
