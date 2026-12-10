# Protocolo KhonsuPad v1

Contrato entre la app Android (cliente) y el receptor de PC (servidor).
Ambas implementaciones (`android/core` en Kotlin y `receiver/src/KhonsuPad.Core` en C#)
se prueban contra los mismos vectores de `docs/test-vectors.json`.

## Transportes

| Transporte | Puerto | Uso |
|---|---|---|
| UDP | 47800 | Descubrimiento + juego por WiFi o por **anclaje USB** (sin depuración USB) |
| TCP | 47801 | Juego por **ADB** (`adb reverse tcp:47801 tcp:47801`) o redes que bloquean UDP |

Por TCP cada paquete va precedido de su longitud: `u16` little-endian.
El contenido del paquete es idéntico en ambos transportes.

## Formato de paquete

Todos los enteros son **little-endian**.

```
offset  tamaño  campo
0       2       magic  = 0x4B 0x50 ("KP")
2       1       versión = 1
3       1       tipo
4       4       seq (u32), estrictamente creciente por sesión y dirección
8       n       payload
8+n     8       tag = HMAC-SHA256(clave, bytes[0 .. 8+n))[0..8]   (solo paquetes autenticados)
```

Un `string` es `u8 longitud` + bytes UTF-8 (máx. 255 bytes).

### Claves

* **Clave de emparejamiento** (`K`): 16 bytes aleatorios generados por el PC. Se muestra como
  QR y como texto Base32 (RFC 4648, sin relleno, agrupado de 4 en 4: `ABCD-EFGH-...`).
* **pcId**: `SHA256("KPID" ‖ K)[0..8]`. Permite al móvil reconocer un PC ya emparejado sin revelar la clave.
* **Clave de sesión** (`S`): `HMAC-SHA256(K, "KPSESSION" ‖ nonceCliente(8) ‖ nonceServidor(8))` (32 bytes).

`HELLO` y `WELCOME` se firman con `K`. Todos los demás paquetes autenticados se firman con `S`.
Los paquetes con firma inválida se descartan **en silencio**. Repetir un `HELLO` antiguo no sirve de nada:
sin `K` no se puede derivar `S`.

## Tipos

| Tipo | Nombre | Dirección | Firma | Payload |
|---|---|---|---|---|
| 0x01 | DISCOVER | móvil → difusión | no | (vacío) |
| 0x02 | DISCOVER_REPLY | PC → móvil | no | `pcId[8] udpPort:u16 tcpPort:u16 name:string` |
| 0x10 | HELLO | móvil → PC | K | `nonceCliente[8] flags:u8 deviceName:string` |
| 0x11 | WELCOME | PC → móvil | K | `nonceCliente[8] nonceServidor[8] caps:u8 foreground:string` |
| 0x20 | STATE | móvil → PC | S | ver abajo |
| 0x30 | PING | móvil → PC | S | `timeMs:u32 lastRttMs:u16` |
| 0x31 | PONG | PC → móvil | S | `timeMs:u32` (eco) |
| 0x40 | RUMBLE | PC → móvil | S | `large:u8 small:u8` |
| 0x41 | FOREGROUND | PC → móvil | S | `exe:string` |
| 0x50 | BYE | ambos | S | (vacío) |

`caps` bit 0: el PC puede crear un mando Xbox virtual (ViGEmBus instalado).

### STATE

El móvil envía su **estado completo**, nunca eventos sueltos. Si se pierde un paquete UDP, el siguiente
lo corrige y ninguna tecla se queda pegada.

```
timeMs        u32   reloj del móvil (ms)
buttons       u16   bits XInput: Up 0x0001 Down 0x0002 Left 0x0004 Right 0x0008 Start 0x0010
                    Back 0x0020 LThumb 0x0040 RThumb 0x0080 LB 0x0100 RB 0x0200 Guide 0x0400
                    A 0x1000 B 0x2000 X 0x4000 Y 0x8000
lx ly rx ry   i16×4 sticks (convención XInput: arriba = positivo)
lt rt         u8×2  gatillos
mouseButtons  u8    bit0 izq, bit1 der, bit2 central, bit3 X1, bit4 X2
mouseX mouseY i32×2 contadores ACUMULADOS (con desbordamiento); el PC mueve el ratón la diferencia
wheel         i32   contador acumulado, unidades de 1/120 de muesca
flags         u8    bit0: el perfil usa mando virtual
keyCount      u8
keys          u8×keyCount   códigos virtual-key de Windows pulsados
```

Los contadores acumulados hacen que el movimiento del ratón sea correcto aunque se pierdan paquetes.

## Ritmo y seguridad

* El móvil envía `STATE` cada vez que cambia el estado (máx. 250 Hz), y como latido cada 30 ms si no cambia.
* `PING` cada 500 ms. Si el móvil no recibe nada en 3 s, reconecta automáticamente.
* **Seguro anti-teclas-pegadas**: si el PC no recibe nada en 500 ms, suelta todas las teclas y botones
  y centra el mando. Si pasan 10 s, cierra la sesión.
* Solo hay una sesión activa a la vez; un `HELLO` válido nuevo reemplaza la anterior.
