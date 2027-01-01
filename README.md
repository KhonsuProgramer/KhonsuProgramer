# Khonsu Replay

Simulador de **backtesting y replay de mercado** para practicar trading vela a vela: avanzas, retrocedes y operas sobre el histórico como si fuera en vivo. Funciona en **PC** (Windows, macOS y Linux, con Electron), en **Android** (con Capacitor) y en el navegador como **PWA** instalable.

> El nombre se cambia en `src/config.ts` (y en `index.html`, `public/manifest.webmanifest`, `capacitor.config.json` y `desktop/package.json`).

## Funciones

**Replay y ejecución**
- Reproducción y rebobinado: avance vela a vela o de 10 en 10, play/pausa con velocidad ajustable, retroceso, salto a fecha y a la siguiente apertura de sesión (Londres / Nueva York).
- Datos sintéticos realistas (deterministas por semilla) o importación de CSV propios: MetaTrader, TradingView, ticks bid/ask (se convierten a velas de 1 s), con o sin cabecera y con varios formatos de fecha.
- Órdenes a mercado, limitadas y stop; SL/TP arrastrables en el gráfico; cierre parcial; modificación de órdenes.
- Spreads, comisiones por lote y slippage por instrumento. Relleno intravela conservador o por recorrido de la vela.
- Breakeven automático (por R o por pips, con margen) y trailing stop.
- Calculadora de riesgo/recompensa y tamaño de posición (% del balance, importe fijo o lotes) que incluye la comisión.
- Modo Scalper: compra/venta en un clic, velocidades de hasta 240 velas/s y atajos de teclado (pulsa `?` para verlos).
- Multigráfico: hasta 2 gráficos en el plan Intermediate y hasta 8 en Pro, con símbolos y temporalidades independientes sincronizados al mismo reloj.

**Fondeo, análisis y comunidad**
- Simulador de empresa de fondeo: objetivo de beneficio, pérdida diaria máxima, pérdida total máxima (estática o trailing) y días mínimos de operativa, con plantillas de una y dos fases y cuenta fondeada.
- Análisis de drawdown: máximo, actual, peor intravela, tiempo de recuperación y curva de drawdown.
- Khonsu Journal: diario con notas, etiquetas, emoción, valoración, setup, MAE/MFE y captura del gráfico; exportación a CSV.
- Analíticas: tasa de acierto, factor de beneficio, expectativa, R, rachas y resultados por día, hora, sesión, símbolo y setup.
- Simulación de Monte Carlo: remuestreo de operaciones en R o en %, interés compuesto, riesgo de ruina y probabilidad de superar la prueba de fondeo.
- Khonsu Script: lenguaje (JavaScript con funciones de análisis técnico) para crear indicadores y señales; incluye SMA, EMA, Bollinger, VWAP, RSI, MACD, ATR y fractales como ejemplos.
- Batallas Khonsu: retos con el mercado y las fechas ocultos que se comparten con un código; los resultados van firmados y forman una clasificación.

**Inteligencia artificial**
- Mentor IA local (los dos planes): detecta patrones de tus operaciones (operar por venganza, sobreoperar, operar sin stop, cortar ganancias, aguantar pérdidas…) y analiza el gráfico (tendencia, soportes y resistencias).
- Chat con Claude (plan Pro): preguntas sobre tus estadísticas, tu estrategia o el gráfico actual (puede adjuntar una imagen del gráfico). Necesita tu propia clave de la API de Anthropic, que se configura en **Ajustes** y se guarda solo en el dispositivo.

## Planes

| | Intermediate | Pro |
|---|---|---|
| Gráficos simultáneos | 2 | 8 |
| Historial del diario | 6 meses | Indefinido |
| Sesiones / operaciones por sesión | 10 / 500 | Ilimitadas |
| Datos de segundos | — | Sí |
| Futuros y CME (ES, NQ, MES, YM, CL, GC, 6E) | — | Sí |
| IA | Mentor local | Mentor local + chat con Claude |

El plan se elige en **Ajustes** y se aplica en local. Para cobrar suscripciones de verdad hace falta un servidor con pagos y licencias, que no forma parte de este proyecto.

## Desarrollo

Requisitos: Node.js 20 o superior.

```bash
npm install
npm run dev        # servidor de desarrollo en http://localhost:5173
npm test           # pruebas del motor (vitest)
npm run build      # compilación web en dist/
```

### PC (Windows, macOS, Linux)

```bash
cd desktop
npm install
npm start          # compila la web y abre la aplicación
npm run dist:win   # instalador .exe y versión portable en desktop/release/
npm run dist:mac   # .dmg (se ejecuta en un Mac)
npm run dist:linux # AppImage y .deb
```

El instalador NSIS se compila mejor en Windows: desde Linux o macOS, electron-builder necesita Wine. El flujo de GitHub Actions `.github/workflows/windows-installer.yml` lo compila en un runner de Windows en cada push que toca la aplicación; cuando el flujo está en la rama principal, también se puede lanzar a mano desde **Actions > Instalador de Windows > Run workflow**. El instalador y la versión portable quedan en el artefacto `khonsu-replay-windows` de esa ejecución.

### Android

Requiere Android Studio (con el SDK de Android).

```bash
npm run android:sync   # compila la web y la copia al proyecto android/
npm run android:open   # abre el proyecto en Android Studio
```

Desde Android Studio: **Build > Build Bundle(s) / APK(s)** para generar el APK o el AAB para Google Play.

Sin Android Studio, con el SDK de Android y JDK 21 instalados:

```bash
npm run android:sync
cd android && ./gradlew assembleDebug   # APK en android/app/build/outputs/apk/debug/app-debug.apk
```

El flujo de GitHub Actions `.github/workflows/android-apk.yml` hace lo mismo en cada push que toca la aplicación y deja el APK en el artefacto `khonsu-replay-android`.

El APK de depuración sirve para instalarlo directamente en el móvil. Para publicar en Google Play hay que firmar una versión de lanzamiento (`./gradlew bundleRelease`) con tu propia clave; guarda esa clave a salvo, porque todas las actualizaciones deben firmarse con ella.

### PWA

`npm run build` genera en `dist/` una web instalable (con service worker) que puedes publicar en cualquier hosting estático.

## Datos

- Los datos sintéticos están generados por ordenador: sirven para practicar, no son precios reales, y el gráfico lo indica con una marca de agua. Para backtesting sobre el mercado real, importa tus CSV en **Sesiones > Importar datos**.
- Todo se guarda en el dispositivo (localStorage e IndexedDB). En **Ajustes** puedes exportar y restaurar una copia de seguridad en JSON.

## Estructura

```
src/core/     motor de ejecución, datos, indicadores, scripts, estadísticas, Monte Carlo, IA
src/store/    estado de la aplicación (persistente) y del replay
src/ui/       pantallas y componentes (React)
tests/        pruebas del motor
desktop/      envoltorio de escritorio (Electron)
android/      proyecto Android (Capacitor)
```

Los gráficos usan [Lightweight Charts](https://www.tradingview.com/lightweight-charts/) de TradingView (licencia Apache 2.0).
