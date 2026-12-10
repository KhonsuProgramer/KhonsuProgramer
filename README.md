# KhonsuPad

Usa tu móvil Android como mando para juegos de PC **y** para juegos en la nube:
HUD táctil personalizable + apuntado con giroscopio.

```
┌──────────── Android ────────────┐        ┌──────── PC con Windows ────────┐
│ HUD táctil + giroscopio         │  UDP   │ Receptor KhonsuPad             │
│ perfiles, flick stick…          │ ─────▶ │ teclado/ratón (SendInput)      │
│                                 │  TCP   │ mando Xbox virtual (ViGEmBus)  │
│ Modo nube: navegador integrado  │ ◀───── │ vibración, juego activo        │
│ con mando Xbox virtual          │        └────────────────────────────────┘
└─────────────────────────────────┘
```

## Qué mejora frente a productos similares

| | Otros | KhonsuPad |
|---|---|---|
| Android mínimo | 13+ | **8.0+** |
| Conexión | Solo USB con depuración | **WiFi**, **USB sin depuración** (anclaje USB) o USB con ADB |
| Internet al arrancar | Obligatorio | **No hace falta**: empareja una vez con un QR |
| Salida | Teclado y ratón | Teclado y ratón **+ mando Xbox 360 virtual** (sticks analógicos, gatillos) |
| Vibración | — | La vibración del juego llega al móvil |
| Perfiles | Uno | **Varios**, cambio **automático según el juego** abierto en el PC, se comparten por **QR** |
| Giroscopio | Sensibilidad | Modo "player space" (gravedad), anti-temblor, suavizado por niveles, aceleración, embrague, calibración automática, **flick stick**, prueba de 360° |
| Juegos en la nube desde el móvil | — | **GeForce NOW, Xbox Cloud, Boosteroid, Luna…** con mando virtual, sin mando físico ni PC |
| Seguridad | — | Paquetes firmados (HMAC-SHA256) con clave por sesión; seguro anti-teclas-pegadas |
| Teclas | Códigos virtuales | **Códigos de escaneo**: funcionan en más juegos (DirectInput/RawInput) |

## Cómo se usa

### 1. En el PC (Windows 10/11, 64 bits)
1. Ejecuta `KhonsuPad.exe`. Aparece una ventana con un **QR** y una clave.
2. Pulsa **Permitir en el firewall** la primera vez.
3. (Opcional) Instala [ViGEmBus](https://github.com/nefarius/ViGEmBus/releases) para el mando Xbox virtual.

### 2. En el móvil
1. Instala el APK y abre **Jugar en el PC → Escanear QR**.
2. Elige cómo conectar:
   - **WiFi**: misma red que el PC (mejor 5 GHz).
   - **USB sin depuración** (recomendado): cable + *Ajustes → Anclaje USB*. No hace falta activar las opciones de desarrollador.
   - **USB con ADB**: con la depuración USB activada; el receptor ejecuta `adb reverse` solo (copia `platform-tools` junto a `KhonsuPad.exe` si no tienes adb).
3. Juega. Toca la píldora de arriba para cambiar de perfil, calibrar o editar el HUD.

### 3. Juegos en la nube (sin PC)
**Jugar en la nube** → elige el servicio. Se abre su web dentro de la app: inicia sesión con los controles ocultos
y después pulsa **Mostrar controles**. El juego ve un mando Xbox controlado por tu HUD y el giroscopio.

**Shooter móvil (nube)** es el HUD por defecto, al estilo de los shooters de móvil:

| Control | En el mando |
|---|---|
| Joystick flotante: aparece donde toques en la mitad izquierda | Stick izquierdo; a tope hacia delante pulsa L3 (correr) |
| Deslizar en la zona vacía de la derecha (y el giroscopio) | Stick derecho (mirar) |
| Disparar (a la derecha y otro a la izquierda; arrastrar también mira) | RT |
| Mira | LT |
| Saltar · Agacharse · Recargar · Cambiar arma | A · B · X · Y |
| Táctica · Granada · Golpe | LB · RB · R3 |
| Cruceta · Mapa · Menú | Cruceta · View · Menu |

**Usar un perfil de PC en la nube:** en *Jugar en la nube* (o *Perfiles → Nube*) pulsa **Usar perfil de PC**. Se crea una
copia con la misma disposición y las teclas y el ratón se traducen al mando: clic izq. → RT, clic der. → LT,
WASD → stick izquierdo (Shift → L3), ratón y zona de apuntado → stick derecho, Espacio → A, C/Ctrl → B, R/E/F → X,
1/2/rueda → Y, Q → LB, G → RB, V → R3, Esc → Menu, Tab/M → View. Las teclas sin equivalente quedan sin acción y la app
las enumera para asignarlas en el editor. Un código de perfil de PC importado desde la pestaña *Nube* se adapta igual.

> La app nativa de GeForce NOW (y similares) no acepta mandos virtuales sin root; por eso se usa la versión web del servicio.
> Si un servicio no carga en el navegador integrado, prueba a cambiar el «Modo escritorio».

### Perfiles por juego
En **Perfiles → ⋮ → Juegos asociados** añade el ejecutable (por ejemplo `cs2.exe`). Con la partida abierta en el PC, el
botón «Añadir el juego abierto ahora» lo rellena solo. Al cambiar de ventana en el PC, el móvil cambia de perfil.

## Estructura

| Carpeta | Contenido |
|---|---|
| `docs/PROTOCOL.md` | Especificación del protocolo, con vectores de prueba compartidos |
| `receiver/` | .NET 8: núcleo multiplataforma, receptor Windows (WinForms) y receptor de consola para pruebas |
| `android/core` | Kotlin puro: protocolo, red, giroscopio, flick stick, motor táctil, perfiles |
| `android/app` | App Android (Jetpack Compose), modo nube con WebView |

## Compilar

Las compilaciones automáticas de GitHub Actions (`.github/workflows/build.yml`) generan el **APK** y el **EXE**
en cada push: descárgalos desde la pestaña *Actions* → última ejecución → *Artifacts*.

En local:

```bash
# Receptor Windows (desde Windows o Linux)
cd receiver
dotnet test tests/KhonsuPad.Core.Tests
dotnet publish src/KhonsuPad.Receiver -c Release -o out      # out/KhonsuPad.exe (un solo archivo)

# App Android (necesita Android SDK y JDK 17+)
cd android
./gradlew :app:assembleRelease                              # app/build/outputs/apk/release/app-release.apk

# Pruebas: núcleo, interfaz (Robolectric) y extremo a extremo contra el receptor real
dotnet build ../receiver/src/KhonsuPad.Receiver.Cli -c Release
./gradlew :core:test :app:testDebugUnitTest -DcliReceiver=$PWD/../receiver/src/KhonsuPad.Receiver.Cli/bin/Release/net8.0/khonsupad-cli.dll
```

### Firma del APK (actualizaciones)

El APK de release se firma con una clave fija, para que cada versión nueva se instale encima de la anterior sin
desinstalar. La clave **nunca** se sube al repositorio (`*.jks` y `keystore.properties` están en `.gitignore`).

- **GitHub Actions** la toma de estos secretos del repositorio (*Settings → Secrets and variables → Actions*):

  | Secreto | Contenido |
  |---|---|
  | `KHONSU_KEYSTORE_BASE64` | El archivo `.jks` en base64 (`base64 -w0 khonsupad-release.jks`) |
  | `KHONSU_KEYSTORE_PASSWORD` | Contraseña del almacén |
  | `KHONSU_KEY_ALIAS` | Alias de la clave (`khonsupad`) |
  | `KHONSU_KEY_PASSWORD` | Contraseña de la clave (la misma que la del almacén) |

  Cada compilación usa el número de ejecución como `versionCode` (`1.0.<n>`), así Android acepta la actualización.
- **En local**, crea `android/keystore.properties`:

  ```properties
  storeFile=/ruta/a/khonsupad-release.jks
  storePassword=...
  keyAlias=khonsupad
  keyPassword=...
  ```

Sin clave, el APK se firma con la clave de depuración (con un aviso) y no podrá actualizar una versión firmada.
**Guarda una copia de seguridad del `.jks` y su contraseña**: si se pierden, no habrá forma de publicar actualizaciones
de la misma app.

## Limitaciones conocidas
- Algunos juegos competitivos con anti-trampas bloquean la entrada simulada o los mandos virtuales.
- ViGEmBus ya no recibe mantenimiento de su autor, pero sigue funcionando en Windows 10/11.
- El modo nube depende de que cada servicio permita jugar desde su web; pueden cambiarlo sin aviso.
- Todavía no hay sistema de licencias (previsto para más adelante).
