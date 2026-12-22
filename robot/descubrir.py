#!/usr/bin/env python3
"""Descubre las posiciones de liquidez de Solana de la billetera Phantom y las
escribe en posiciones.json, para que la página no dependa de una lista a mano.

Se ejecuta en GitHub cada hora. Desde un servidor sí se puede preguntar
"qué posiciones tiene esta billetera"; desde el navegador, no: los RPC
gratuitos lo rechazan. Por eso el trabajo se hace aquí y la página solo lee
el resultado.
"""
import json, hashlib, base64, time, urllib.request, sys, os

BILLETERA = "EWgXmKS4WorofDPFnmahqe7CGK9HpJLdpJgw2XxoiU9s"
RPCS = ["https://api.mainnet-beta.solana.com", "https://solana-rpc.publicnode.com"]
TOKEN_2022 = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"
TOKEN_SPL  = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
PROGRAMAS = {
    "orca":    "whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc",
    "raydium": "CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK",
    "meteora": "cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG",
}
B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"

def a_bytes(s):
    n = 0
    for c in s:
        n = n * 58 + B58.index(c)
    return b"\0" * (len(s) - len(s.lstrip("1"))) + n.to_bytes((n.bit_length() + 7) // 8, "big")

def a_b58(b):
    n = int.from_bytes(b, "big"); s = ""
    while n:
        s = B58[n % 58] + s; n //= 58
    return "1" * (len(b) - len(b.lstrip(b"\0"))) + s

def rpc(metodo, params):
    ultimo = None
    for intento in range(6):
        for url in RPCS:
            try:
                pet = urllib.request.Request(
                    url, json.dumps({"jsonrpc": "2.0", "id": 1, "method": metodo,
                                     "params": params}).encode(),
                    {"content-type": "application/json", "user-agent": "pools-criptotribu"})
                r = json.loads(urllib.request.urlopen(pet, timeout=30).read())
                if "error" in r:
                    raise RuntimeError(r["error"].get("message", "error"))
                return r["result"]
            except Exception as e:
                ultimo = e
        time.sleep(2 * (intento + 1))
    raise RuntimeError(f"ningún RPC respondió a {metodo}: {ultimo}")

def cuentas(dirs, enc="base64"):
    salida = []
    for i in range(0, len(dirs), 10):          # los RPC gratuitos cortan a 10
        salida += rpc("getMultipleAccounts", [dirs[i:i + 10], {"encoding": enc}])["value"]
        time.sleep(.3)
    return salida

crudo = lambda v: base64.b64decode(v["data"][0]) if v else None
u     = lambda b, o, n: int.from_bytes(b[o:o + n], "little")

def pda(semilla, mint, programa):
    """Las direcciones candidatas; luego nos quedamos con la que exista."""
    return [a_b58(hashlib.sha256(semilla + a_bytes(mint) + bytes([bump]) +
                                 a_bytes(programa) + b"ProgramDerivedAddress").digest())
            for bump in range(255, 245, -1)]

def simbolo(mint, cache):
    if mint in cache:
        return cache[mint]
    try:
        j = json.loads(urllib.request.urlopen(urllib.request.Request(
            "https://lite-api.jup.ag/tokens/v2/search?query=" + mint,
            headers={"user-agent": "pools-criptotribu"}), timeout=20).read())
        s = (j[0].get("symbol") if isinstance(j, list) and j else None) or mint[:5]
    except Exception:
        s = mint[:5]
    cache[mint] = s
    return s

def main():
    # 1. los NFT que representan una posición
    mints = []
    for prog in (TOKEN_2022, TOKEN_SPL):
        try:
            r = rpc("getTokenAccountsByOwner", [BILLETERA, {"programId": prog},
                                                {"encoding": "jsonParsed"}])
        except Exception as e:
            print(f"  aviso: no pude listar {prog[:8]}…: {e}", file=sys.stderr)
            continue
        for c in r["value"]:
            i = c["account"]["data"]["parsed"]["info"]
            if i["tokenAmount"]["uiAmount"] == 1 and i["tokenAmount"]["decimals"] == 0:
                mints.append(i["mint"])
    print(f"{len(mints)} NFT que pueden ser posiciones")

    # 2. a qué protocolo pertenece cada uno
    cand, de_quien = [], []
    for m in mints:
        for tipo, prog in PROGRAMAS.items():
            for d in pda(b"position", m, prog):
                cand.append(d); de_quien.append((m, tipo))
    halladas = {}
    for v, d, (m, tipo) in zip(cuentas(cand), cand, de_quien):
        b = crudo(v)
        if b and len(b) > 200 and m not in halladas:
            halladas[m] = {"tipo": tipo, "pos": d, "bytes": b}
    print(f"{len(halladas)} posiciones encontradas")

    # 3. las que siguen con dinero dentro, y de qué par son
    cache, salida = {}, []
    pools = {}
    for m, x in halladas.items():
        b = x["bytes"]
        pools[m] = a_b58(b[41:73]) if x["tipo"] == "raydium" else a_b58(b[8:40])
    info = {p: crudo(v) for p, v in zip(dict.fromkeys(pools.values()),
                                        cuentas(list(dict.fromkeys(pools.values()))))}
    for m, x in halladas.items():
        b, tipo = x["bytes"], x["tipo"]
        L = u(b, 72, 16) if tipo == "orca" else u(b, 81, 16) if tipo == "raydium" else u(b, 152, 16)
        if L == 0:
            continue                                   # cerrada: fuera
        w = info.get(pools[m])
        if not w:
            continue
        if tipo == "orca":      a, c = a_b58(w[101:133]), a_b58(w[181:213])
        elif tipo == "raydium": a, c = a_b58(w[73:105]),  a_b58(w[105:137])
        else:                   a, c = a_b58(w[168:200]), a_b58(w[200:232])
        salida.append({"tipo": tipo, "par": f"{simbolo(a, cache)}/{simbolo(c, cache)}",
                       "pos": x["pos"], "cartera": "Phantom", "red": "solana",
                       "proto": {"orca": "Orca", "raydium": "Raydium", "meteora": "Meteora"}[tipo]})
    salida.sort(key=lambda p: p["par"])

    doc = {"generado": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
           "billetera": BILLETERA, "posiciones": salida}
    destino = os.path.join(os.path.dirname(__file__), "..", "posiciones.json")
    antes = None
    if os.path.exists(destino):
        try:
            antes = json.load(open(destino)).get("posiciones")
        except Exception:
            pass
    if antes == salida:
        print("sin cambios, no reescribo")
        return
    json.dump(doc, open(destino, "w"), ensure_ascii=False, indent=1)
    print(f"escritas {len(salida)} posiciones:")
    for p in salida:
        print(f"  {p['par']:16} {p['proto']:8} {p['pos']}")

if __name__ == "__main__":
    main()
