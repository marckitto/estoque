// Peças pequenas da tela: texto seguro, ícones, números e datas em português.

export class Cru { constructor(s) { this.s = s; } toString() { return this.s; } }
const TROCA = {"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"};
export const esc = s => String(s ?? "").replace(/[&<>"']/g, c => TROCA[c]);
const peca = v => (v instanceof Cru ? v.s : Array.isArray(v) ? v.map(peca).join("") : v === false || v === null || v === undefined ? "" : esc(v));
/** Modelo de HTML que protege tudo o que entra: nome de produto nunca vira código. */
export const h = (p, ...v) => new Cru(p.reduce((a, x, i) => a + x + (i < v.length ? peca(v[i]) : ""), ""));

const DESENHOS = {
  inicio: "M4 11 12 4l8 7M6 9.5V20h12V9.5", caixa: "M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8", mover: "M8 20V5M4.5 8.5 8 5l3.5 3.5M16 4v15M12.5 15.5 16 19l3.5-3.5",
  canais: "M9 15l6-6M10.5 6.5l1.6-1.6a4.2 4.2 0 0 1 6 6l-1.6 1.6M13.5 17.500l-1.600 1.600a4.200 4.200 0 0 1-6-6l1.600-1.600", comprar: "M3 4h2.500l2 11h10l2-8H6.300M9 19.500h.01M16 19.500h.01", ajustes: "M4 7h9M17 7h3M4 17h3M11 17h9M15 4.800v4.400M9 14.800v4.400",
  busca: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14M20 20l-4-4", mais: "M12 5v14M5 12h14", menos: "M5 12h14", certo: "M5 12.500l4.500 4.500L19 7.500", x: "M6 6l12 12M18 6 6 18", alerta: "M12 4 2.800 20h18.400zM12 10v4.500M12 17.300h.01",
  volta: "M9 7 4.500 11.500 9 16M5 11.500h9a5 5 0 0 1 0 10h-2", entra: "M12 4v12M7 11l5 5 5-5M5 20h14", sai: "M12 16V4M7 9l5-5 5 5M5 20h14", contar: "M5 4v16M9 4v16M13 4v16M17 4v16M3 15 20 8", lapis: "M4 20l1-4L16.500 4.500l3 3L8 19z", link: "M14 5h5v5M19 5l-8 8M17 14v5H5V7h5",
  copiar: "M9 9h11v11H9zM5 15H4V4h11v1", camera: "M4 8h3.500L9 5.500h6L16.500 8H20v11H4zM12 16.500a3.200 3.200 0 1 0 0-6.400 3.200 3.200 0 0 0 0 6.400", casa: "M4 20V9l8-5 8 5v11M8 20v-8h8v8M8 16h8", seta: "M9 6l6 6-6 6", espera: "M12 7v5l3 2M12 20a8 8 0 1 0 0-16 8 8 0 0 0 0 16", olho: "M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12M12 14.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5",
  kit: "M4 4h7v7H4zM13 13h7v7h-7zM13 4h7v7h-7zM4 13h7v7H4z", carro: "M3 6h11v10H3zM14 9h4l3 3.500V16h-7M7.500 18.500a1.800 1.800 0 1 0 0-3.600 1.800 1.800 0 0 0 0 3.600M17 18.500a1.800 1.800 0 1 0 0-3.600 1.800 1.800 0 0 0 0 3.600",
};
export const ic = n => new Cru(`<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="${DESENHOS[n]}"/></svg>`);
export const MARCA = new Cru('<svg viewBox="0 0 32 32" aria-hidden="true"><rect x="1" y="1" width="30" height="30" rx="7" fill="var(--tinta-1)"/><g fill="var(--sup-1)"><rect x="7" y="8" width="18" height="4" rx="1"/><rect x="7" y="14" width="13" height="4" rx="1"/><rect x="7" y="20" width="7" height="4" rx="1"/></g><circle cx="22.500" cy="22" r="3" fill="var(--verde)"/></svg>');

const N0 = new Intl.NumberFormat("pt-BR"), N1 = new Intl.NumberFormat("pt-BR", {maximumFractionDigits: 1}), R2 = new Intl.NumberFormat("pt-BR", {style: "currency", currency: "BRL"}), R0 = new Intl.NumberFormat("pt-BR", {style: "currency", currency: "BRL", maximumFractionDigits: 0});
export const n0 = v => N0.format(v), n1 = v => N1.format(v), reais = v => (v === null || v === undefined ? "—" : R2.format(v)), reais0 = v => R0.format(v);
export const pl = (n, um, varios) => `${N0.format(n)} ${n === 1 ? um : varios}`;
export const sinal = n => (n > 0 ? "+" : n < 0 ? "−" : "") + N0.format(Math.abs(n));

const FUSO = {timeZone: "America/Sao_Paulo"};
const HORA = new Intl.DateTimeFormat("pt-BR", {...FUSO, hour: "2-digit", minute: "2-digit"}), DIAMES = new Intl.DateTimeFormat("pt-BR", {...FUSO, day: "numeric", month: "short"}), CHAVE = new Intl.DateTimeFormat("en-CA", {...FUSO, year: "numeric", month: "2-digit", day: "2-digit"});
export const chaveDia = d => CHAVE.format(new Date(d));
export function quando(d) {
  const x = new Date(d), hoje = chaveDia(Date.now());
  if (chaveDia(x) === hoje) return HORA.format(x);
  if (chaveDia(x) === chaveDia(Date.now() - 86_400_000)) return `ontem, ${HORA.format(x)}`;
  return DIAMES.format(x).replace(".", "");
}
export function faz(d) {
  const s = Math.max(0, (Date.now() - Date.parse(d)) / 1000);
  return s < 60 ? "agora" : s < 3600 ? `há ${Math.floor(s / 60)} min` : s < 86_400 ? `há ${Math.floor(s / 3600)} h` : `há ${pl(Math.floor(s / 86_400), "dia", "dias")}`;
}
export const diaCurto = chave => { const [, m, d] = chave.split("-"); return `${Number(d)}/${Number(m)}`; };
export const semAcento = s => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
