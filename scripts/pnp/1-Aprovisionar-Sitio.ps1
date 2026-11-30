# Crea el sitio del portal y sus dos listas. Idempotente: se puede re-ejecutar.
#
#   .\1-Aprovisionar-Sitio.ps1
#   .\1-Aprovisionar-Sitio.ps1 -SoloComprobar    # no crea nada, solo valida
#   .\1-Aprovisionar-Sitio.ps1 -Administradores 'luisdiaz@lolacasademunt.com' `
#                              -GrupoEntraAdmin '<objectId del grupo de Entra>'
#
# -Administradores anade esas cuentas al grupo de SharePoint BI-Administradores,
# que es quien VE la pantalla de administracion.
#
# -GrupoEntraAdmin mete ademas el grupo de ENTRA dentro de ese mismo grupo de
# SharePoint. Hacen falta los dos: SharePoint decide quien ve la pantalla, y
# Entra quien puede GUARDAR en el catalogo, porque el servicio no puede ver un
# grupo de SharePoint. Se pasa su objectId, no su nombre.

param(
  [switch]$SoloComprobar,
  [string[]]$Administradores = @(),
  [string]$GrupoEntraAdmin = ''
)

. "$PSScriptRoot\PortalBI.Comun.ps1"

# --- 1. Sitio ----------------------------------------------------------------
if (-not $SoloComprobar) {
  $admin = Conectar $UrlAdmin
  $existente = $null
  try { $existente = Get-PnPTenantSite -Identity $UrlPortal -Connection $admin -ErrorAction Stop } catch {}

  if ($existente) {
    Write-Host "= sitio $UrlPortal ya existe"
  } else {
    Write-Host "+ creando Communication site $UrlPortal"
    New-PnPSite -Type CommunicationSite `
      -Title $TituloSitio `
      -Url $UrlPortal `
      -Lcid $LcidSitio `
      -Owner $PropietarioSitio `
      -Connection $admin | Out-Null
  }
}

$portal = Conectar $UrlPortal

# --- 2. Lista de paneles -----------------------------------------------------
Write-Host "`n[$ListaPaneles]"
if (-not $SoloComprobar) {
  Asegurar-Lista -Conexion $portal -Titulo $ListaPaneles -UrlInterna $UrlListaPaneles | Out-Null
  Renombrar-Title -Conexion $portal -Lista $ListaPaneles -Etiqueta 'Titulo'
  foreach ($interno in $CamposPaneles.Keys) {
    Asegurar-Campo -Conexion $portal -Lista $ListaPaneles -Interno $interno -Xml $CamposPaneles[$interno]
  }

  # Versionado: el unico deshacer que hay cuando alguien edita desde /admin.
  Set-PnPList -Identity $ListaPaneles -EnableVersioning $true -MajorVersions 50 -Connection $portal | Out-Null

  # La vista por defecto se busca por la bandera, nunca por nombre (esta localizado).
  # Las columnas van en -Fields: -Values @{ViewFields=...} no tiene setter y PnP
  # lo ignora con un warning.
  $vista = Get-PnPView -List $ListaPaneles -Connection $portal | Where-Object { $_.DefaultView }
  Set-PnPView -List $ListaPaneles -Identity $vista.Id -Connection $portal -Fields @(
    'Title', 'Departamento', 'Estado', 'Orden', 'Destacado',
    'Responsable', 'HoraActualizacion', 'Url_x0020_Panel', 'Modified'
  ) | Out-Null
  Write-Host "   = vista por defecto ajustada"
}
Comprobar-Campos -Conexion $portal -Lista $ListaPaneles -Esperados $InternosPaneles

# --- 3. Lista de departamentos ----------------------------------------------
Write-Host "`n[$ListaDepartamentos]"
if (-not $SoloComprobar) {
  Asegurar-Lista -Conexion $portal -Titulo $ListaDepartamentos -UrlInterna $UrlListaDepartamentos | Out-Null
  # El Title de esta lista es el nombre del departamento y tiene que coincidir
  # EXACTAMENTE con la columna Departamento de la otra: el emparejamiento va por ahi
  # (SharePointDepartamentoRepository.guardarAjustes filtra por Title).
  Renombrar-Title -Conexion $portal -Lista $ListaDepartamentos -Etiqueta 'Departamento'
  foreach ($interno in $CamposDepartamentos.Keys) {
    Asegurar-Campo -Conexion $portal -Lista $ListaDepartamentos -Interno $interno -Xml $CamposDepartamentos[$interno]
  }

  Set-PnPList -Identity $ListaDepartamentos -EnableVersioning $true -MajorVersions 50 -Connection $portal | Out-Null

  $vistaDep = Get-PnPView -List $ListaDepartamentos -Connection $portal | Where-Object { $_.DefaultView }
  Set-PnPView -List $ListaDepartamentos -Identity $vistaDep.Id -Connection $portal -Fields @(
    'Title', 'Iniciales', 'Color', 'WorkspaceId', 'EquipoNombre', 'Modified'
  ) | Out-Null
  Write-Host "   = vista por defecto ajustada"

  # Semilla: solo el nombre. Una celda vacia significa "usa el valor de
  # src/config/departamentos.config.ts" (derivarDepartamentos usa || ), asi que
  # sembrar colores aqui congelaria el tema en vez de dejarlo seguir a la marca.
  $existentes = (Get-PnPListItem -List $ListaDepartamentos -Fields 'Title' -PageSize 500 -Connection $portal |
    ForEach-Object { $_['Title'] })
  foreach ($nombre in @('Retail-Online', 'Multimarca', 'Logistica')) {
    if ($existentes -contains $nombre) {
      Write-Host "   = departamento '$nombre'"
      continue
    }
    Write-Host "   + departamento '$nombre'"
    Add-PnPListItem -List $ListaDepartamentos -Values @{ Title = $nombre } -Connection $portal | Out-Null
  }
}
Comprobar-Campos -Conexion $portal -Lista $ListaDepartamentos -Esperados $InternosDepartamentos

# --- 4. Permisos -------------------------------------------------------------
# AVISO: los repositorios leen con el contexto del usuario, asi que todo el que
# use el portal necesita Read en la lista completa y puede ver todas las filas
# entrando a /Lists/. El filtrado por grupo es de interfaz, no una frontera de
# seguridad; el permiso real lo aplica Power BI al cargar el iframe.
#
# QUIEN VE QUE lo deciden los grupos DEL SITIO, por su titulo. El portal lee
# sp.web.currentUser.groups() y compara el nombre con lo que guarda cada area en
# la lista "Departamentos BI". Por eso el grupo de administradores se crea aqui
# como grupo del sitio: si solo se metiera el grupo de M365 dentro de
# "Miembros", el titulo que veria el portal seria "Portal BI Miembros".
if (-not $SoloComprobar) {
  Write-Host "`n[Permisos]"
  $visitantes = Get-PnPGroup -AssociatedVisitorGroup -Connection $portal
  Asegurar-Miembro -Conexion $portal -Grupo $visitantes.Title `
    -LoginName "c:0-.f|rolemanager|spo-grid-all-users/$TenantId"   # Todos excepto usuarios externos

  Asegurar-Grupo -Conexion $portal -Titulo $GrupoAdmin -Permiso 'Edit' `
    -Descripcion 'Entra en Administracion del Portal BI y edita el catalogo de informes.' | Out-Null
  # El grupo de ENTRA va DENTRO del grupo del sitio, y se anade por su CLAIM, no
  # por un correo: un grupo de seguridad no tiene buzon, asi que
  # "nombre@dominio" no resuelve y el grupo se queda fuera sin que se note.
  # c:0t.c|tenant|<objectId> es como SharePoint nombra a un grupo de Entra.
  if ($GrupoEntraAdmin) {
    Asegurar-Miembro -Conexion $portal -Grupo $GrupoAdmin -LoginName "c:0t.c|tenant|$GrupoEntraAdmin"
  } else {
    Write-Host "   ! sin -GrupoEntraAdmin el grupo de Entra no queda dentro de '$GrupoAdmin':" -ForegroundColor Yellow
    Write-Host "     veran la pantalla de administracion, pero al guardar recibiran un 403." -ForegroundColor Yellow
  }
  foreach ($cuenta in $Administradores) {
    Asegurar-Miembro -Conexion $portal -Grupo $GrupoAdmin -LoginName $cuenta
  }

  # Un grupo por area, con Read: solo leen las listas. Crearlos aqui evita el
  # paso a mano que hasta ahora dejaba las areas sin grupo, y un area sin grupo
  # ya no la ve nadie (domain/acceso.ts, puedeVerDepartamento).
  foreach ($departamento in $GruposArea.Keys) {
    Asegurar-Grupo -Conexion $portal -Titulo $GruposArea[$departamento] -Permiso 'Read' `
      -Descripcion "Ve los informes del area $departamento en el Portal BI." | Out-Null
  }

  Write-Host "`n   Grupos de area creados y VACIOS. Quedan dos cosas, las dos a mano:"
  Write-Host "   1) meter a la gente en cada grupo: Configuracion del sitio -> Permisos"
  Write-Host "   2) atar area y grupo en el portal: Administracion -> Quien ve que"
}

Write-Host "`nListo. Siguiente: .\2-Migrar-Paneles.ps1 -Simular" -ForegroundColor Green
