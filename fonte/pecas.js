// Peças pequenas da tela: texto seguro, ícones, números e datas em português.
import {ICONES} from "./icones.js";

export class Cru { constructor(s) { this.s = s; } toString() { return this.s; } }
const TROCA = {"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"};
export const esc = s => String(s ?? "").replace(/[&<>"']/g, c => TROCA[c]);
const peca = v => (v instanceof Cru ? v.s : Array.isArray(v) ? v.map(peca).join("") : v === false || v === null || v === undefined ? "" : esc(v));
/** Modelo de HTML que protege tudo o que entra: nome de produto nunca vira código. */
export const h = (p, ...v) => new Cru(p.reduce((a, x, i) => a + x + (i < v.length ? peca(v[i]) : ""), ""));

export const ic = n => new Cru(`<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${ICONES[n] || ICONES.info}</svg>`);
/** Marca: três prateleiras e uma caixa chegando. */
export const MARCA = new Cru('<svg viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="9" fill="#fff"/><g fill="#2339c7"><rect x="7" y="8" width="18" height="4.200" rx="1.500"/><rect x="7" y="14" width="13" height="4.200" rx="1.500"/><rect x="7" y="20" width="8" height="4.200" rx="1.500"/></g><rect x="18" y="19.200" width="7" height="5.800" rx="1.700" fill="#ff7a4d"/></svg>');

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
export const hora = d => HORA.format(new Date(d));
const DIALONGO = new Intl.DateTimeFormat("pt-BR", {...FUSO, day: "numeric", month: "long"});
export function nomeDoDia(d) { const k = chaveDia(d); return k === chaveDia(Date.now()) ? "Hoje" : k === chaveDia(Date.now() - 86_400_000) ? "Ontem" : DIALONGO.format(new Date(d)); }
export function faz(d) {
  const s = Math.max(0, (Date.now() - Date.parse(d)) / 1000);
  return s < 60 ? "agora" : s < 3600 ? `há ${Math.floor(s / 60)} min` : s < 86_400 ? `há ${Math.floor(s / 3600)} h` : `há ${pl(Math.floor(s / 86_400), "dia", "dias")}`;
}
export const diaCurto = chave => { const [, m, d] = chave.split("-"); return `${Number(d)}/${Number(m)}`; };
export const semAcento = s => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
