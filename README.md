# Pools de Liquidez · Criptotribu

Rendimiento real de las pools de liquidez, con comparación frente a HOLD.

- **Solana (Orca)**: se lee directamente de la blockchain al abrir la página.
- **EVM (MetaMask)**: datos en vivo de la API de Krystal.
- Histórico de posiciones cerradas: exportación de Orca.

## Clave de RPC

Por defecto usa `solana-rpc.publicnode.com`, que acepta peticiones desde el navegador.
Aguanta tráfico moderado.
Para que aguante tráfico, saca una clave gratuita en [helius.dev](https://helius.dev)
y cámbiala en `index.html`:

```js
const RPC_SOLANA = "https://mainnet.helius-rpc.com/?api-key=TU-CLAVE";
```

La clave se puede restringir por dominio desde el panel de Helius.

## Cosas que conviene saber

- El RPC público (`solana-rpc.publicnode.com`) solo acepta **10 cuentas por
  petición** y rechaza los métodos indexados (`getTokenAccountsByOwner`). Por eso
  las posiciones de Orca van escritas a mano en `POSICIONES_ORCA` y las peticiones
  se parten de diez en diez.
- Si abres una posición nueva en Orca hay que añadirla a `POSICIONES_ORCA`, o
  poner una clave de Helius en `CLAVE_HELIUS` y se descubren solas.
- Las comisiones pendientes no se leen de un campo: hay que sumar `fee_owed` más
  lo devengado desde el último apunte, restando el crecimiento de fuera del rango
  con los *tick arrays* del pool. Orca usa dos formatos de tick array y el código
  trata los dos.
- Como todas las pools son contra USDC, el precio del propio pool ya da el precio
  en dólares del otro token. No hace falta CoinGecko, que además no cotiza las
  acciones tokenizadas de Solana.
