# Pantallas de la oficina en una Raspberry Pi

Los rankings animados (TOP 10 semanal, mensual o de temporada por canal, marca, categoría e importe/unidades) se montan en el portal, en **Administración → Pantallas de la oficina** (`/#/admin/pantallas`). Cada pantalla se descarga como **un solo fichero HTML**. Ese fichero:

- lleva dentro el CSS, el JavaScript, la fuente, el logo y **los datos ya consultados**;
- **no llama a la API** ni necesita iniciar sesión (la Raspberry no tiene sesión de Entra y no se abre ningún acceso sin login);
- carga las fotos del servidor de imágenes interno (`bi2go.lolacasademunt.com:9443`), así que la Raspberry tiene que estar en la red de la oficina. Si una foto no carga, sale una tarjeta con el leopardo y el alias;
- se recarga sola cada 4 horas (al acabar un ciclo) y avisa en una esquina («Datos del …, regenerar») si los datos tienen más días de los configurados.

Los datos **no se actualizan solos**: hay que regenerar el fichero desde el portal (lo normal, cada lunes) y sustituirlo en la Raspberry.

## 1. Generar el fichero

1. En el portal, abre **Administración → Pantallas de la oficina**.
2. Elige la pantalla (p. ej. «Cocina»), revisa la vista previa y pulsa **Actualizar datos** si llevas un rato con la página abierta.
3. Pulsa **Descargar HTML**. Se descarga `pantalla-cocina-AAAA-MM-DD.html`.

La configuración se guarda en el navegador. Para no perderla o pasarla a otro equipo usa **Exportar JSON** / **Importar JSON**.

## 2. Preparar la Raspberry (una sola vez)

Pensado para Raspberry Pi 4 con Raspberry Pi OS (Bookworm, escritorio, Wayland/labwc o X11); validado en Chromium de escritorio, pendiente de probar en una Pi real. Usuario de ejemplo: `pi`.

### 2.1 Carpeta del fichero

```bash
mkdir -p /home/pi/pantalla
```

El navegador abrirá siempre **el mismo nombre**: `/home/pi/pantalla/pantalla.html`. Al copiar el fichero descargado, renómbralo a ese nombre.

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
exec chromium-browser \
  --kiosk --noerrdialogs --disable-infobars --no-first-run \
  --disable-session-crashed-bubble --disable-features=Translate \
  --check-for-update-interval=31536000 --autoplay-policy=no-user-gesture-required \
  --allow-file-access-from-files \
  file:///home/pi/pantalla/pantalla.html
```

```bash
chmod +x /home/pi/pantalla/arrancar.sh
```

Y lánzalo al iniciar sesión en el escritorio:

- **Wayland (labwc, por defecto en Bookworm desde 2024):** añade al final de `~/.config/labwc/autostart`:
  ```
  /home/pi/pantalla/arrancar.sh &
  ```
- **X11 (LXDE):** añade al final de `~/.config/lxsession/LXDE-pi/autostart`:
  ```
  @/home/pi/pantalla/arrancar.sh
  ```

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

## 3. Sustituir el fichero cada semana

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
