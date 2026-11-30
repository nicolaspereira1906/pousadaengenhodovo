// Contratos do site publicado: o que o Tag Manager e o Google Ads esperam, e o telefone igual em todo lugar
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const ler = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const html = ler("index.html"), app = ler("assets/js/app.js");

test("eventos e links que o Tag Manager usa para contar conversões", () => {
  assert.ok(app.includes('registrar("whatsapp_reserva")'), "conversão de reserva (evento whatsapp_reserva)");
  assert.ok(app.includes('registrar("booking")'), "evento booking");
  assert.ok(html.includes("text=Quero%20fazer%20uma%20reserva%20para%20o%20meu%20grupo!"), "conversão de grupos (texto do link)");
  assert.ok(html.includes('data-evento="whatsapp_grupo"'));
  assert.ok(html.includes("goo.gl/maps/BaufBAtkaAd3ufWb7"), "evento Como_Chegar (link do mapa)");
  assert.ok(html.includes("GTM-THXBS4L"));
});

test("tag do Google Ads uma vez, e nenhum código de conversão direto na página (o Tag Manager já envia)", () => {
  for (const pagina of [html, ler("politica-de-privacidade.html")]) {
    assert.equal(pagina.split("gtag/js?id=AW-10966836854").length - 1, 1);
    assert.doesNotMatch(pagina, /gtag\(\s*['"]event['"]\s*,\s*['"]conversion/);
  }
});

test("o telefone é o mesmo em todo o site", () => {
  const numero = ler("build.py").match(/^WHATSAPP = "55(\d{2})(\d{5})(\d{4})"/m);
  const [, ddd, a, b] = numero;
  const completo = `55${ddd}${a}${b}`;
  for (const [nome, texto] of Object.entries({ "index.html": html, "llms.txt": ler("llms.txt"), "privacidade": ler("politica-de-privacidade.html") })) {
    for (const [, n] of texto.matchAll(/wa\.me\/(\d+)/g)) assert.equal(n, completo, `${nome}: link`);
    for (const [achado] of texto.matchAll(/(\+55 |\()\d{2}\)? 9\d{4}-\d{4}/g)) {
      assert.equal(achado.replace(/\D/g, "").replace(/^55(?=\d{11})/, ""), `${ddd}${a}${b}`, `${nome}: ${achado}`);
    }
  }
  assert.doesNotMatch(app, /\d{12,13}/, "app.js lê o número do link da página");
  assert.doesNotMatch(ler("template.html"), /98877/, "template usa os marcadores do build.py");
});

test("reels: nada do Instagram carrega antes do clique, e há saída para o app do Instagram", () => {
  assert.doesNotMatch(html, /instagram\.com\/embed\.js|<iframe[^>]+instagram\.com|cdninstagram/);
  for (const id of ["DRCl1c9ANzF", "DU5fy80CC2A"]) {
    assert.ok(html.includes(`class="ig" data-id="${id}"`), `capa do reel ${id}`);
    assert.ok(html.includes(`href="https://www.instagram.com/reel/${id}/"`), `link do reel ${id}`);
  }
  assert.ok(app.includes("https://www.instagram.com/reel/${b.dataset.id}/embed/"));
  assert.match(ler("politica-de-privacidade.html"), /YouTube e do Instagram só carregam quando você clica/);
});
