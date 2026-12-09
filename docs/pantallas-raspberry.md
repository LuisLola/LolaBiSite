# Pantallas de la oficina en una Raspberry Pi

Los rankings animados (TOP 10 semanal, mensual o de temporada por canal, marca, categoría e importe/unidades) se montan en el portal, en **Administración → Pantallas de la oficina** (`/#/admin/pantallas`). Cada pantalla se puede llevar a la Raspberry de dos formas:

| | **En vivo (recomendado)** | **Fichero HTML** |
| --- | --- | --- |
| Datos | Los lee del modelo semántico, con la sesión de Microsoft de la cuenta de la pantalla | Van dentro del fichero, consultados al descargarlo |
| Se actualizan | Solos, cada hora (configurable) | Hay que regenerar y copiar el fichero |
| Necesita | Una cuenta de Microsoft 365 con acceso al portal, iniciada una vez en la Pi | Nada: no llama a la API ni pide sesión |
| Carga en la Pi | Mayor (abre SharePoint y el portal) | Mínima |

En los dos casos lo que se ve es lo mismo: el mismo HTML animado, a pantalla completa. Las fotos salen del servidor de imágenes interno (`bi2go.lolacasademunt.com:9443`), así que la Raspberry tiene que estar en la red de la oficina; si una foto no carga, sale una tarjeta con el leopardo y el alias.

## 1. En vivo: el enlace de la pantalla

1. En el portal, abre **Administración → Pantallas de la oficina** y elige la pantalla (p. ej. «Cocina»).
2. Pulsa **Copiar enlace en vivo**. Copia un enlace como `https://<sitio-del-portal>/…aspx#/pantalla?p=eyJ2…`: es la página del portal en SharePoint con la configuración de la pantalla dentro del propio enlace (no se guarda en ningún servidor ni depende del navegador del admin).
3. Si luego cambias la pantalla (diapositivas, segundos, periodo…), **vuelve a copiar el enlace** y sustitúyelo en la Pi: el enlace antiguo sigue mostrando la configuración antigua.

Lo que hace la página en vivo (`#/pantalla`):

- consulta los rankings con la sesión de quien la abre (como cualquier panel del portal) y monta el mismo HTML que la descarga;
- vuelve a consultar **cada 60 minutos**; para otro intervalo añade `&cada=30` al final del enlace (de 15 a 720 minutos). Los datos nuevos entran al empezar la siguiente vuelta, sin cortar una diapositiva;
- si un refresco falla (sin red, sesión caducada), sigue mostrando lo último bueno con un aviso pequeño abajo a la izquierda y reintenta a los 5 minutos. Si no ha podido cargar nunca, lo dice a pantalla completa.

**La cuenta de la pantalla.** Usa una cuenta propia (p. ej. `pantallas@…`), no la de una persona: queda con la sesión abierta en la Pi. Tiene que poder abrir el sitio de SharePoint del portal. Hoy los modelos no tienen RLS, así que verá lo mismo que cualquier usuario. La sesión dura lo que permita la política de Entra del tenant (con «¿Quiere mantener la sesión iniciada? → Sí», normalmente semanas o meses mientras se use a diario); si alguna vez caduca, la pantalla lo avisa y hay que volver a iniciar sesión (2.7).

## 1b. Fichero HTML (sin sesión)

1. En **Administración → Pantallas de la oficina**, elige la pantalla, revisa la vista previa y pulsa **Actualizar datos** si llevas un rato con la página abierta.
2. Pulsa **Descargar HTML**. Se descarga `pantalla-cocina-AAAA-MM-DD.html`.

El fichero lleva dentro el CSS, el JavaScript, la fuente, el logo y los datos; no llama a la API. Se recarga solo cada 4 horas y avisa («Datos del …, regenerar») si los datos tienen más días de los configurados. **Los datos no se actualizan solos**: hay que regenerar el fichero (lo normal, cada lunes) y sustituirlo en la Raspberry (sección 3).

La configuración de las pantallas se guarda en el navegador del admin. Para no perderla o pasarla a otro equipo usa **Exportar JSON** / **Importar JSON**.

## 2. Preparar la Raspberry (una sola vez)

Pensado para Raspberry Pi 4 con Raspberry Pi OS (Bookworm, escritorio, Wayland/labwc o X11); probado en una Pi 4 con X11/LXDE (modo HTML); el modo en vivo, validado en Chromium de escritorio. Usuario de ejemplo: `pi`.

### 2.1 Carpeta de la pantalla

```bash
mkdir -p /home/pi/pantalla
```

El script de arranque (2.3) abre:

- **en vivo**: el enlace guardado en `/home/pi/pantalla/enlace.txt`;
- **si no hay enlace**: el fichero `/home/pi/pantalla/pantalla.html` (al copiarlo, renómbralo a ese nombre).

Para guardar el enlace sin teclear en la Pi: cópialo en el admin («Copiar enlace en vivo») y, en PowerShell del PC,

```powershell
Get-Clipboard | ssh pi@IP-DE-LA-RASPBERRY "cat > /home/pi/pantalla/enlace.txt"
```

### 2.2 Paquetes

```bash
sudo apt update
sudo apt install -y chromium-browser unclutter
```

(En Bookworm recientes el paquete puede llamarse `chromium`; el ejecutable entonces es `chromium`.)

### 2.3 Chromium en modo kiosco al arrancar

Crea el script `/home/pi/pantalla/arrancar.sh`:

```bash
#!/bin/sh
# Espera a que el escritorio esté listo
sleep 8
# Sin salvapantallas ni apagado de pantalla (X11; en Wayland ver 2.4)
xset s off 2>/dev/null
xset -dpms 2>/dev/null
xset s noblank 2>/dev/null
# Que Chromium no muestre «restaurar páginas» tras un apagado brusco
sed -i 's/"exited_cleanly":false/"exited_cleanly":true/; s/"exit_type":"[^"]*"/"exit_type":"Normal"/' \
  /home/pi/.config/chromium/Default/Preferences 2>/dev/null
# En vivo si hay enlace; si no, el fichero HTML
DESTINO=$(head -n 1 /home/pi/pantalla/enlace.txt 2>/dev/null)
[ -n "$DESTINO" ] || DESTINO=file:///home/pi/pantalla/pantalla.html
NAV=$(command -v chromium-browser || command -v chromium)
exec "$NAV" \
  --kiosk --noerrdialogs --disable-infobars --no-first-run \
  --disable-session-crashed-bubble --disable-features=Translate \
  --check-for-update-interval=31536000 --autoplay-policy=no-user-gesture-required \
  --allow-file-access-from-files \
  "$DESTINO"
```

El perfil de Chromium es el normal del usuario (`~/.config/chromium`), así que **la sesión de Microsoft se conserva entre reinicios**. No añadas `--incognito` ni `--user-data-dir` temporales: perderías la sesión.

```bash
chmod +x /home/pi/pantalla/arrancar.sh
```

Y lánzalo al iniciar sesión en el escritorio:

- **Wayland (labwc, por defecto en Bookworm desde 2024):** añade al final de `~/.config/labwc/autostart`:
  ```
  /home/pi/pantalla/arrancar.sh &
  ```
- **X11 (LXDE):** crea `~/.config/autostart/pantalla.desktop` (lo lee `lxsession`; probado en una Pi real):
  ```
  [Desktop Entry]
  Type=Application
  Name=Pantalla oficina
  Exec=/home/pi/pantalla/arrancar.sh
  ```

Para saber cuál usa tu Pi: `ps -e | grep -E 'labwc|wayfire|lxsession'`.

Activa el inicio de sesión automático: `sudo raspi-config` → *System Options* → *Boot / Auto Login* → *Desktop Autologin*.

### 2.4 Que la pantalla no se apague nunca

- `sudo raspi-config` → *Display Options* → *Screen Blanking* → **No**.
- En X11 ya lo hacen las líneas `xset` del script.
- Si la tele tiene modo de ahorro o apagado automático por inactividad, desactívalo en el menú de la propia tele (suele llamarse «Apagado automático» o «Eco»).

### 2.5 Ocultar el cursor

El HTML ya oculta el cursor sobre la página (`cursor: none`). Para que tampoco aparezca al arrancar:

- **X11:** añade al autostart `@unclutter -idle 0.5 -root`.
- **Wayland (labwc):** `unclutter` no funciona; como la página ya lo oculta, basta con **no tener ratón conectado** (sin ratón, labwc no dibuja cursor). Si se necesita el ratón, cambia a X11 en `raspi-config` → *Advanced Options* → *Wayland* → *X11* y usa `unclutter`.

### 2.6 Resolución

El panel está diseñado a 1920×1080 y se escala solo a cualquier 16:9 (1280×720, 4K). En una tele 4K conviene sacar la Raspberry a 1080p para que vaya más fluida: `sudo raspi-config` → *Display Options* → *Resolution*, o en `/boot/firmware/config.txt`:

```
hdmi_group=1
hdmi_mode=16
```

### 2.7 Iniciar sesión con Microsoft (solo modo en vivo, una vez)

La primera vez la pantalla en vivo pide iniciar sesión, y en modo kiosco no hay teclado ni barra de direcciones. Hazlo con Chromium normal y el mismo perfil:

1. Conecta un teclado y un ratón a la Pi.
2. Si la pantalla ya está en marcha, ciérrala: **Alt+F4** (o por SSH: `pkill -f chromium`).
3. Abre un terminal (**Ctrl+Alt+T**) y lanza Chromium sin kiosco con el enlace:
   ```bash
   chromium-browser "$(head -n 1 ~/pantalla/enlace.txt)"
   ```
4. Inicia sesión con la cuenta de la pantalla y, en «¿Quiere mantener la sesión iniciada?», pulsa **Sí**. Espera a que salgan los rankings.
5. Cierra Chromium y reinicia (`sudo reboot`). Desde ahora arranca solo y ya con sesión.

Si un día la pantalla avisa de que no reconoce la sesión, repite estos pasos.

## 3. Sustituir el fichero cada semana (solo modo HTML)

Cualquiera de estas formas vale; el navegador no hace falta tocarlo porque **la página se recarga sola cada 4 horas** (y si quieres verlo al momento, reinicia la Raspberry o pulsa F5 con un teclado).

**Por red (recomendado), desde el PC donde lo has descargado:**

```bash
scp pantalla-cocina-2026-12-14.html pi@IP-DE-LA-RASPBERRY:/home/pi/pantalla/pantalla.html
```

(En Windows, `scp` viene con PowerShell; también sirve WinSCP.)

**Con un USB:** copia el fichero al USB, conéctalo y en la Raspberry:

```bash
cp /media/pi/NOMBRE-USB/pantalla-cocina-*.html /home/pi/pantalla/pantalla.html
```

**Para recargar al momento sin reiniciar:**

```bash
pkill -f chromium && /home/pi/pantalla/arrancar.sh &
```

## 4. Si algo no se ve bien

| Síntoma | Causa probable |
| --- | --- |
| Tarjetas con leopardo y nombre en vez de fotos | La Raspberry no llega al servidor de imágenes interno (está en otra red/wifi de invitados) o la foto no existe. |
| Aviso «Datos del …, regenerar» | El fichero es antiguo: genera uno nuevo en el portal y sustitúyelo. |
| Pantalla «No hay rankings con ventas» | Todas las diapositivas estaban vacías o desactivadas al generar el fichero. |
| Va a saltos | Baja la resolución a 1080p (2.6) y comprueba que la Raspberry tiene buena refrigeración. |
| Sale «Restaurar páginas» | Falta la línea `sed` del script (2.3). |
| En vivo: se ve la página de inicio de sesión de Microsoft | La cuenta no ha iniciado sesión o la sesión caducó: 2.7. |
| En vivo: «No se puede abrir la pantalla» | El enlace está cortado. Vuelve a copiarlo desde el admin (1) y guárdalo en `enlace.txt` (2.1). |
| En vivo: aviso abajo a la izquierda «Sin datos nuevos…» | Falló el último refresco (red o sesión); sigue lo anterior y se reintenta cada 5 minutos. |
| La Pi no responde al SSH (conecta pero no pide contraseña) | Está saturada (Chromium con las animaciones). Desenchúfala y envía lo que haga falta en los primeros segundos tras arrancar; baja a 1080p (2.6). |
