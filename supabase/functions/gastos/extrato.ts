// Tira o texto do PDF do Extrato Combinado com a posição de cada pedaço (página, x, y), para lerExtrato() em logica.ts.
import { getDocumentProxy } from "npm:unpdf@3.0.0";
import type { Pedaco } from "./logica.ts";

export async function pedacosPDF(bytes: Uint8Array): Promise<Pedaco[]> {
  const pdf = await getDocumentProxy(bytes);
  const out: Pedaco[] = [];
  for (let p = 1; p <= Math.min(pdf.numPages, 30); p++) {
    const tc = await (await pdf.getPage(p)).getTextContent();
    for (const it of tc.items as any[]) {
      if (!it.str || !String(it.str).trim()) continue;
      out.push({ p, x: Math.round(it.transform[4] * 10) / 10, y: Math.round(it.transform[5] * 10) / 10, s: String(it.str) });
    }
  }
  return out;
}

export const base64 = (s: string) => Uint8Array.from(atob(String(s || "").replace(/\s/g, "")), (c) => c.charCodeAt(0));
