// @ts-nocheck
// Função "estoque" do Supabase: servidor do Estoque Central (ver servidor.js).
// Não há chave escrita aqui: as do Supabase vêm do ambiente e as dos sites ficam no banco, digitadas na ferramenta.
import postgres from "npm:postgres@3.4.7";
import { criarBanco, opcoesPostgres } from "./banco.js";
import { criarServidor } from "./servidor.js";

const sql = postgres(Deno.env.get("SUPABASE_DB_URL"), opcoesPostgres);
const base = Deno.env.get("ESTOQUE_BASE") || `${Deno.env.get("SUPABASE_URL")}/functions/v1/estoque`;
const env = Object.fromEntries(["ML_API", "ML_LOGIN", "SHOPEE_API", "SHOPEE_LOGIN"].map((k) => [k, Deno.env.get(k)]));
const depois = (p) => (globalThis.EdgeRuntime?.waitUntil ? EdgeRuntime.waitUntil(p) : p);

const tratar = criarServidor({ banco: criarBanco(sql), base, env, depois });
const porta = Number(Deno.env.get("PORTA") || 0); // só nos testes locais
if (porta) Deno.serve({ port: porta, hostname: "127.0.0.1" }, tratar); else Deno.serve(tratar);
