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
