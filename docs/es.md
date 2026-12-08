# Lyngdorf

Controle un procesador o amplificador Lyngdorf desde Gladys, en su red local: encendido,
volumen, silencio, fuente, voicing, posición RoomPerfect y zona B de los procesadores MP. La
integración mantiene una conexión abierta con el amplificador (puerto TCP 84, el protocolo de
control documentado por Lyngdorf): un cambio hecho con el mando aparece al instante en Gladys.

> **Desarrollada sin el hardware: se agradecen sus comentarios.** La integración sigue los
> manuales «External Control» de cada modelo y se probó con un amplificador simulado. Si algo se
> comporta de otra manera en el suyo, indíquelo en el foro de Gladys o en una issue de GitHub.

## Lo que obtiene

| Modelo                                                 | Dispositivos en Gladys |
| ------------------------------------------------------ | ---------------------- |
| MP-40, MP-50, MP-60 (y Steinway Lyngdorf P100/200/300) | Zona principal, zona B |
| TDAI-1120, TDAI-3400                                   | Zona principal         |
| TDAI-2170 (mediante una pasarela serie-IP)             | Zona principal         |

Cada zona tiene:

- **Encendido** (encendido / reposo);
- **Volumen (dB)**, de -80 dB hasta el volumen máximo de la configuración;
- **Silencio**;
- **Fuente**, la lista leída en el amplificador (los nombres dados a las entradas);
- solo zona principal: **Voicing**, **Posición RoomPerfect**, **Modo de audio** (MP) y
  **Formato de audio** (lo que reproduce el amplificador, MP y TDAI-1120/3400).

Las listas se vuelven a leer cada vez que el amplificador se enciende: una fuente añadida o
renombrada aparece sin hacer nada (no hace falta actualizar el dispositivo).

## Configuración

1. En el amplificador, mantenga el **reposo de red** (no el reposo profundo: en reposo profundo
   el amplificador deja la red y ya no puede encenderse a distancia). Anote su dirección IP (botón
   INFO del mando) y fíjela en su router.
2. En Gladys, abra la integración, introduzca la **dirección IP**, elija el **modelo** y el
   **volumen máximo (dB)**: Gladys nunca ajusta un volumen más alto, y el control deslizante del
   volumen termina ahí. Por defecto, -10 dB.
3. El **puerto TCP** se queda en 84, salvo para un TDAI-2170 detrás de una pasarela serie-IP (el
   TDAI-2170 solo tiene un puerto serie; configure la pasarela a 115200 baudios, 8N1, TCP sin
   procesar).
4. Elija el **idioma** de los nombres de las funciones (fijados al añadir un dispositivo).
5. Abra **Descubrimiento** y añada la zona principal (y la zona B si la usa).

## Acciones

**Probar la conexión** comprueba que el amplificador responde y muestra su modelo, su número de
fuentes y si está encendido.

## Escenas

Acciones:

- **Lyngdorf: reproducir una fuente**: enciende la zona si es necesario, espera a que esté
  encendida, elige la fuente **por su nombre** (sin importar mayúsculas) y ajusta el volumen si
  indica uno. Salidas: la fuente y el volumen, para las siguientes acciones de la escena.
- **Lyngdorf: cambiar el volumen**: sube o baja el volumen unos dB (p. ej. -6 cuando suena el
  timbre), dentro del volumen máximo.

Disparador:

- **Lyngdorf: conexión perdida o restablecida**: el amplificador dejó la red hace un minuto
  (`lost`), o ha vuelto (`restored`). El reposo profundo saca el amplificador de la red: también
  lo dispara.

Encendido, volumen, fuente y las demás funciones también se ajustan y se comprueban en las
escenas como en cualquier dispositivo de Gladys.

## Panel de control

El widget **Amplificador Lyngdorf** muestra una zona: el volumen en directo, el encendido, la
fuente, el voicing y la posición RoomPerfect, con cuatro botones: encendido, bajar volumen,
subir volumen (en pasos de 1, 2, 3 o 5 dB) y silencio. Cada bloque puede ocultarse en los
ajustes del widget. El widget de dispositivo habitual de Gladys también funciona.

## Límites

- **En reposo, el amplificador ignora casi todos los comandos** (medido en un P200: volumen,
  silencio, voicing…). Gladys los rechaza con un mensaje y solo envía el encendido y la fuente
  (que despierta un MP). Encienda primero la zona o use la acción de escena «reproducir una
  fuente».
- El ajuste «volumen máximo» del propio amplificador puede limitar el volumen más abajo.
- El amplificador informa de los cambios de volumen como mucho cada 100 ms.
- Un amplificador por integración.
- El TDAI-2170 necesita una pasarela serie-IP y no tiene formato de audio.

## Solución de problemas

- **«Sin respuesta del amplificador»**: compruebe la dirección IP, que el amplificador está en
  reposo de red (no en reposo profundo) y que nada bloquea el puerto TCP 84. Si otra aplicación
  también controla el amplificador por la red, intente cerrarla.
- **Un comando falla «en reposo»**: encienda primero la zona.
- **Falta una fuente**: quizá esté oculta o desactivada en el menú del amplificador; la lista
  se vuelve a leer en el siguiente encendido.
- Para más detalles, configure `LOG_LEVEL=debug` en la integración: cada línea recibida queda
  registrada.
