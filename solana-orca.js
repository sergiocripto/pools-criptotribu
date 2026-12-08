/* ===========================================================================
   Lector de posiciones de Orca directamente de la blockchain de Solana.
   Sin librerías. Funciona en el navegador de quien abra la página.

   Cómo va:
     1. Pregunta qué NFT de posición tiene la billetera (programa Token-2022)
     2. Deriva la dirección de cada posición y las pide TODAS de una vez
     3. Decodifica liquidez, rango de ticks y comisiones pendientes
     4. Lee la cuenta del pool para el precio actual
     5. Convierte a cantidades de token y a dólares
   =========================================================================== */

const ORCA_PROGRAMA = "whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc";
const TOKEN_2022    = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function b58aBytes(s){
  let n = 0n;
  for (const c of s) n = n * 58n + BigInt(B58.indexOf(c));
  const h = n.toString(16);
  const b = new Uint8Array((h.length % 2 ? "0" + h : h).match(/../g).map(x => parseInt(x, 16)));
  let ceros = 0; while (ceros < s.length && s[ceros] === "1") ceros++;
  const out = new Uint8Array(ceros + b.length); out.set(b, ceros); return out;
}
function bytesAB58(b){
  let n = 0n; for (const x of b) n = n * 256n + BigInt(x);
  let s = ""; while (n > 0n){ s = B58[Number(n % 58n)] + s; n /= 58n; }
  let ceros = 0; while (ceros < b.length && b[ceros] === 0) ceros++;
  return "1".repeat(ceros) + s;
}
const leU = (b, o, n) => { let v = 0n; for (let i = n - 1; i >= 0; i--) v = v * 256n + BigInt(b[o + i]); return v; };
const leI32 = (b, o) => new DataView(b.buffer, b.byteOffset).getInt32(o, true);

/* ---- RPC ---- */
function hacerRpc(url){
  let id = 0;
  return async function (metodo, params){
    const r = await fetch(url, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method: metodo, params })
    });
    if (!r.ok) throw new Error("RPC " + r.status);
    const j = await r.json();
    if (j.error) throw new Error(j.error.message);
    return j.result;
  };
}

/* ---- derivar la dirección de la posición a partir del NFT ----
   Probamos varios bumps y resolvemos con una sola petición al RPC. */
async function derivar(mint){
  const sem = b58aBytes("position"), m = b58aBytes(mint), pr = b58aBytes(ORCA_PROGRAMA);
  const pda = new TextEncoder().encode("ProgramDerivedAddress");
  const salida = [];
  for (let bump = 255; bump > 245; bump--){
    const buf = new Uint8Array(sem.length + m.length + 1 + pr.length + pda.length);
    let o = 0;
    buf.set(sem, o); o += sem.length;
    buf.set(m, o);   o += m.length;
    buf[o++] = bump;
    buf.set(pr, o);  o += pr.length;
    buf.set(pda, o);
    const h = new Uint8Array(await crypto.subtle.digest("SHA-256", buf));
    salida.push(bytesAB58(h));
  }
  return salida;
}

const Q64 = 2n ** 64n;
const raizDeTick = t => BigInt(Math.floor(Math.pow(1.0001, t / 2) * 2 ** 64));

/* Cantidades de cada token según dónde esté el precio respecto al rango */
function cantidades(L, sp, sa, sb){
  if (sp <= sa) return [ (L * Q64 * (sb - sa)) / (sa * sb), 0n ];
  if (sp <  sb) return [ (L * Q64 * (sb - sp)) / (sp * sb), (L * (sp - sa)) / Q64 ];
  return [ 0n, (L * (sb - sa)) / Q64 ];
}

/**
 * Devuelve las posiciones de Orca de una billetera, leídas de la cadena.
 * @param {string} billetera  dirección de Phantom
 * @param {string} rpcUrl     RPC de Solana (Helius recomendado)
 */
export async function posicionesOrca(billetera, rpcUrl){
  const rpc = hacerRpc(rpcUrl);

  // 1. NFT de posición que tiene la billetera
  const cuentas = await rpc("getTokenAccountsByOwner",
    [billetera, { programId: TOKEN_2022 }, { encoding: "jsonParsed" }]);
  const mints = cuentas.value
    .filter(c => c.account.data.parsed.info.tokenAmount.uiAmount === 1)
    .map(c => c.account.data.parsed.info.mint);
  if (!mints.length) return [];

  // 2. candidatos de dirección para todos, en una sola petición
  const candidatos = [], deQuien = [];
  for (const m of mints){
    for (const a of await derivar(m)){ candidatos.push(a); deQuien.push(m); }
  }
  const info = [];
  for (let i = 0; i < candidatos.length; i += 100){
    const t = await rpc("getMultipleAccounts",
      [candidatos.slice(i, i + 100), { encoding: "base64" }]);
    info.push(...t.value);
  }

  // 3. decodificar las que existen
  const brutas = [];
  const vistos = new Set();
  info.forEach((v, i) => {
    if (!v || vistos.has(deQuien[i])) return;
    vistos.add(deQuien[i]);
    const b = Uint8Array.from(atob(v.data[0]), c => c.charCodeAt(0));
    brutas.push({
      mint: deQuien[i], direccion: candidatos[i],
      pool: bytesAB58(b.slice(8, 40)),
      liquidez: leU(b, 72, 16),
      tickBajo: leI32(b, 88), tickAlto: leI32(b, 92),
      feeA: leU(b, 112, 8), feeB: leU(b, 136, 8),
    });
  });
  if (!brutas.length) return [];

  // 4. las cuentas de los pools, también de una vez
  const pools = [...new Set(brutas.map(p => p.pool))];
  const infoPools = (await rpc("getMultipleAccounts", [pools, { encoding: "base64" }])).value;
  const datosPool = {};
  pools.forEach((dir, i) => {
    const v = infoPools[i]; if (!v) return;
    const b = Uint8Array.from(atob(v.data[0]), c => c.charCodeAt(0));
    datosPool[dir] = {
      raizPrecio: leU(b, 65, 16),
      tick: leI32(b, 81),
      mintA: bytesAB58(b.slice(101, 133)),
      mintB: bytesAB58(b.slice(181, 213)),
    };
  });

  // 5. decimales de cada token, de una vez
  const tokens = [...new Set(Object.values(datosPool).flatMap(p => [p.mintA, p.mintB]))];
  const infoTok = (await rpc("getMultipleAccounts", [tokens, { encoding: "jsonParsed" }])).value;
  const dec = {};
  tokens.forEach((t, i) => { dec[t] = infoTok[i]?.data?.parsed?.info?.decimals ?? 9; });

  // 6. montar el resultado
  return brutas.map(p => {
    const w = datosPool[p.pool]; if (!w) return null;
    const sa = raizDeTick(p.tickBajo), sb = raizDeTick(p.tickAlto);
    const [a, b2] = cantidades(p.liquidez, w.raizPrecio, sa, sb);
    const dA = dec[w.mintA], dB = dec[w.mintB];
    return {
      mint: p.mint, pool: p.pool,
      dentroDeRango: p.tickBajo <= w.tick && w.tick <= p.tickAlto,
      tickBajo: p.tickBajo, tickAlto: p.tickAlto, tickAhora: w.tick,
      precioBajo: Math.pow(1.0001, p.tickBajo) * Math.pow(10, dA - dB),
      precioAlto: Math.pow(1.0001, p.tickAlto) * Math.pow(10, dA - dB),
      precioAhora: Math.pow(1.0001, w.tick) * Math.pow(10, dA - dB),
      mintA: w.mintA, mintB: w.mintB,
      cantidadA: Number(a) / 10 ** dA,
      cantidadB: Number(b2) / 10 ** dB,
      comisionA: Number(p.feeA) / 10 ** dA,
      comisionB: Number(p.feeB) / 10 ** dB,
    };
  }).filter(Boolean);
}

/** Precios en dólares por dirección de token, desde CoinGecko. */
export async function preciosPorMint(mints){
  const u = "https://api.coingecko.com/api/v3/simple/token_price/solana?contract_addresses="
          + mints.join(",") + "&vs_currencies=usd";
  try {
    const r = await fetch(u); if (!r.ok) return {};
    const j = await r.json();
    const out = {};
    for (const k in j) out[k.toLowerCase()] = j[k].usd;
    return out;
  } catch (e) { return {}; }
}
