<#
.SYNOPSIS
    Aprovisiona y despliega la API de SgiRetail (`api/`) en Azure. Idempotente.

.DESCRIPTION
    Adaptado de `Lola-Seguimiento-Compras/infra/Provision-Azure.ps1` y
    `Deploy-Api.ps1`, que ya hacen esto mismo para `lc-operaciones`. Mismas
    decisiones, y por los mismos motivos:

      · Flex Consumption, 512 MB, always-ready 0. Flex factura GB*s al tamano
        CONFIGURADO: una instancia encendida 24x7 son ~20 EUR/mes, unas cien
        veces mas que sufrir el arranque en frio.
      · Identidad administrada, no secreto: no hay contrasena que rotar.
      · **Contributor** sobre el area de trabajo, no Viewer. Medido el
        26/11/2026 en el otro proyecto: con Viewer, `executeQueries` y
        `GET /refreshes` devuelven 403. `executeQueries` exige permiso de
        compilacion sobre el modelo, y a un servicio principal no se le puede
        dar suelto.
      · Tope diario de ingesta en Application Insights: convierte un error de
        configuracion en un corte, no en una sorpresa a fin de mes.
      · Despliegue por zip con compilacion remota, no `func azure functionapp
        publish`: `func` compara la version de Python local con la de Azure y
        aqui no coinciden (3.13 en local, 3.12 en la Function).

    QUIEN DA EL PERMISO DE POWER BI
    --------------------------------
    El paso del area de trabajo lo firma la cuenta que ejecute el script, que
    tiene que ser **Admin del area de trabajo** `PowerBI Lola :: Test`. Hoy lo
    son `serviceaccountm365`, Luis Diaz y Angel Aguado. No hace falta esperar a
    un administrador del inquilino salvo para el ajuste de inquilino, que este
    script solo COMPRUEBA.

.PARAMETER CheckOnly
    No crea ni despliega nada: dice que hay y que falta. Ejecutalo primero.

.PARAMETER SoloDesplegar
    Salta el aprovisionamiento y sube el codigo. Es el caso de cada dia.

.EXAMPLE
    pwsh -File infra/Azure-SgiRetail.ps1 -CheckOnly
    pwsh -File infra/Azure-SgiRetail.ps1
    pwsh -File infra/Azure-SgiRetail.ps1 -SoloDesplegar
#>
[CmdletBinding()]
param(
    [switch] $CheckOnly,
    [switch] $SoloDesplegar,

    [string] $SubscriptionId  = '5005876c-01ac-46e5-b23d-a7cec5475cd6',
    [string] $ResourceGroup   = 'rg-lch-automation',
    [string] $Location        = 'westeurope',

    [string] $FunctionAppName = 'lc-portalbi-sgiretail',
    [string] $StorageAccount  = 'stlcportalbisgiretail',
    [string] $AppInsightsName = 'lc-portalbi-sgiretail',
    [double] $TopeDiarioGB    = 0.1,

    [string] $GrupoSeguridad  = 'SG-PowerBI-API-Functions',
    [string] $AjusteInquilino = 'ServicePrincipalAccessPermissionAPIs',
    [string] $GrupoPowerBI    = 'ada8506c-8d95-45ab-a86b-962ad287a785',

    #: Origenes que pueden llamar desde un navegador. El resto, 403 del propio Azure.
    [string[]] $Cors = @('http://localhost:5173', 'http://localhost:4321')
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$RecursoPowerBI = 'https://analysis.windows.net/powerbi/api'
$RaizRepo = Split-Path $PSScriptRoot -Parent
$RaizApi  = Join-Path $RaizRepo 'api'

function Paso  { param($t) Write-Host "`n=== $t ===" -ForegroundColor Cyan }
function Ok    { param($t) Write-Host "  OK    $t" -ForegroundColor Green }
function Salto { param($t) Write-Host "  YA    $t" -ForegroundColor DarkGray }
function Aviso { param($t) Write-Host "  !!    $t" -ForegroundColor Yellow }
function Falta { param($t) Write-Host "  FALTA $t" -ForegroundColor Red }

# Ruta al ejecutable, resuelta UNA vez: `& az` dentro de una funcion llamada
# `Az` se llamaria a si misma.
$script:AzExe = $null
foreach ($c in @(
    (Get-Command 'az.cmd' -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty Source),
    "$env:ProgramFiles\Microsoft SDKs\Azure\CLI2\wbin\az.cmd",
    "${env:ProgramFiles(x86)}\Microsoft SDKs\Azure\CLI2\wbin\az.cmd"
)) { if ($c -and (Test-Path $c)) { $script:AzExe = $c; break } }
if (-not $script:AzExe) { throw 'no se encuentra az CLI' }

function Az {
    param([Parameter(ValueFromRemainingArguments)] [string[]] $AzArgs)
    $salida = & $script:AzExe @AzArgs 2>&1
    $codigo = $LASTEXITCODE
    $texto = ($salida | Where-Object { $_ -notmatch '^WARNING' }) -join "`n"
    return [pscustomobject]@{ Ok = ($codigo -eq 0); Texto = $texto }
}

function AzJson {
    # Sin `-o json`: `az` ya devuelve JSON por defecto, y `-o` aqui lo comeria
    # PowerShell como `-OutVariable`/`-OutBuffer`, que son ambiguos entre si.
    param([Parameter(ValueFromRemainingArguments)] [string[]] $AzArgs)
    $r = Az @AzArgs
    if (-not $r.Ok -or -not $r.Texto) { return $null }
    try { return $r.Texto | ConvertFrom-Json } catch { return $null }
}

# Un cuerpo JSON a `az rest` tiene que ir en fichero: pasarlo en linea se come
# las comillas entre PowerShell, cmd y az, y llega partido. Y `$args` no se
# puede usar de variable: es automatica.
function AzRest {
    param([string] $Metodo, [string] $Url, [string] $Recurso, $Cuerpo)
    $argumentos = @('rest', '--method', $Metodo, '--url', $Url)
    if ($Recurso) { $argumentos += @('--resource', $Recurso) }
    $tmp = $null
    if ($null -ne $Cuerpo) {
        $tmp = [IO.Path]::GetTempFileName()
        ($Cuerpo | ConvertTo-Json -Depth 8 -Compress) | Set-Content $tmp -Encoding utf8
        $argumentos += @('--headers', 'Content-Type=application/json', '--body', "@$tmp")
    }
    try { return Az @argumentos } finally { if ($tmp) { Remove-Item $tmp -Force -ErrorAction SilentlyContinue } }
}

# StrictMode: una propiedad ausente no es $null, es un error. Una Function App
# recien creada no trae `identity` en su JSON, asi que se pregunta antes de leer.
function Tiene { param($o, [string] $p) $o -and ($o.PSObject.Properties.Name -contains $p) }

Paso "Suscripcion"
$r = Az account set --subscription $SubscriptionId
if (-not $r.Ok) { throw "no se pudo seleccionar la suscripcion: $($r.Texto)" }
$cuenta = AzJson account show
Ok "$($cuenta.name) · $($cuenta.user.name)"

$principalId = $null

if (-not $SoloDesplegar) {

    # ─────────────────────────────────────────────────────────────────────────
    Paso '1. Cuenta de almacenamiento'
    # ─────────────────────────────────────────────────────────────────────────
    $sa = AzJson storage account show -n $StorageAccount -g $ResourceGroup
    if ($sa) {
        Salto $StorageAccount
    } elseif ($CheckOnly) {
        Falta "$StorageAccount (se crearia)"
    } else {
        $r = Az storage account create -n $StorageAccount -g $ResourceGroup -l $Location `
            --sku Standard_LRS --kind StorageV2 --min-tls-version TLS1_2 `
            --allow-blob-public-access false --only-show-errors
        if (-not $r.Ok) { throw "no se pudo crear $StorageAccount : $($r.Texto)" }
        Ok $StorageAccount
    }

    # ─────────────────────────────────────────────────────────────────────────
    Paso '2. Application Insights, con tope diario'
    # ─────────────────────────────────────────────────────────────────────────
    $ai = AzJson monitor app-insights component show --app $AppInsightsName -g $ResourceGroup
    if ($ai) {
        Salto $AppInsightsName
    } elseif ($CheckOnly) {
        Falta "$AppInsightsName (se crearia)"
    } else {
        $r = Az monitor app-insights component create --app $AppInsightsName -g $ResourceGroup `
            -l $Location --kind web --application-type web --retention-time 30 --only-show-errors
        if (-not $r.Ok) { throw "no se pudo crear Application Insights: $($r.Texto)" }
        Ok $AppInsightsName
    }
    if (-not $CheckOnly) {
        $r = Az monitor app-insights component billing update --app $AppInsightsName -g $ResourceGroup `
            --cap $TopeDiarioGB --only-show-errors
        if ($r.Ok) { Ok "tope de ingesta $TopeDiarioGB GB/dia" } else { Aviso "no se pudo poner el tope: $($r.Texto)" }
    }

    # ─────────────────────────────────────────────────────────────────────────
    Paso '3. Function App en Flex Consumption'
    # ─────────────────────────────────────────────────────────────────────────
    $app = AzJson functionapp show -n $FunctionAppName -g $ResourceGroup
    if ($app) {
        Salto $FunctionAppName
    } elseif ($CheckOnly) {
        Falta "$FunctionAppName (se crearia: Flex, Python 3.12, 512 MB)"
    } else {
        $r = Az functionapp create -n $FunctionAppName -g $ResourceGroup `
            --storage-account $StorageAccount `
            --flexconsumption-location $Location `
            --runtime python --runtime-version 3.12 `
            --instance-memory 512 --maximum-instance-count 40 `
            --app-insights $AppInsightsName `
            --https-only true --only-show-errors
        if (-not $r.Ok) { throw "no se pudo crear la Function App: $($r.Texto)" }
        $app = AzJson functionapp show -n $FunctionAppName -g $ResourceGroup
        Ok "$FunctionAppName (Flex, Python 3.12, 512 MB)"
    }

    # ─────────────────────────────────────────────────────────────────────────
    Paso '4. Identidad administrada'
    # ─────────────────────────────────────────────────────────────────────────
    if ((Tiene $app 'identity') -and (Tiene $app.identity 'principalId') -and $app.identity.principalId) {
        $principalId = $app.identity.principalId
        Salto "identidad de sistema $principalId"
    } elseif ($CheckOnly) {
        Falta 'identidad administrada de sistema (se asignaria)'
    } else {
        $id = AzJson functionapp identity assign -n $FunctionAppName -g $ResourceGroup --only-show-errors
        if (-not $id) { throw 'no se pudo asignar la identidad administrada' }
        $principalId = $id.principalId
        Ok "identidad de sistema $principalId"
    }

    # ─────────────────────────────────────────────────────────────────────────
    Paso '5. Grupo de seguridad de Entra'
    # ─────────────────────────────────────────────────────────────────────────
    # El mismo grupo que usa `lc-operaciones`: si el ajuste de inquilino se acota
    # algun dia a un grupo, las dos identidades entran por la misma puerta.
    $grupo = (AzJson ad group list --display-name $GrupoSeguridad) | Select-Object -First 1
    if (-not $grupo) {
        Aviso "no existe el grupo $GrupoSeguridad; lo crea el script de lc-operaciones"
    } elseif ($principalId -and -not $CheckOnly) {
        $esMiembro = AzJson ad group member check --group $grupo.id --member-id $principalId
        if ($esMiembro -and $esMiembro.value) {
            Salto 'la identidad ya esta en el grupo'
        } else {
            $r = Az ad group member add --group $grupo.id --member-id $principalId
            if ($r.Ok) { Ok 'identidad anadida al grupo' } else { Aviso "no se pudo anadir al grupo: $($r.Texto)" }
        }
    }

    # ─────────────────────────────────────────────────────────────────────────
    Paso '6. Ajuste de inquilino de Power BI (solo comprueba)'
    # ─────────────────────────────────────────────────────────────────────────
    $ajustes = AzRest GET 'https://api.fabric.microsoft.com/v1/admin/tenantsettings' $RecursoPowerBI $null
    if (-not $ajustes.Ok) {
        Aviso 'no se pueden leer los ajustes de inquilino: hace falta ser administrador de Fabric'
        Aviso "si la API devuelve 403, revisa '$AjusteInquilino'"
    } else {
        $actual = ($ajustes.Texto | ConvertFrom-Json).tenantSettings |
            Where-Object { $_.settingName -eq $AjusteInquilino } | Select-Object -First 1
        if (-not $actual) { Aviso "$AjusteInquilino no aparece en los ajustes" }
        elseif ($actual.enabled) { Ok "$AjusteInquilino activo" }
        else { Falta "$AjusteInquilino DESACTIVADO: la identidad recibira 403" }
    }

    # ─────────────────────────────────────────────────────────────────────────
    Paso '7. Contributor sobre el area de trabajo de Power BI'
    # ─────────────────────────────────────────────────────────────────────────
    if ($principalId) {
        $usuarios = AzRest GET "https://api.powerbi.com/v1.0/myorg/groups/$GrupoPowerBI/users" $RecursoPowerBI $null
        $yaEsta = $usuarios.Ok -and ($usuarios.Texto -match [regex]::Escape($principalId))
        $cuerpo = @{ identifier = $principalId; groupUserAccessRight = 'Contributor'; principalType = 'App' }
        if ($CheckOnly) {
            if ($yaEsta) { Salto 'la identidad ya esta en el area de trabajo' }
            else { Falta "Contributor sobre el area de trabajo $GrupoPowerBI" }
        } else {
            # PUT si ya esta: POST sobre alguien que ya esta devuelve error.
            $metodo = if ($yaEsta) { 'PUT' } else { 'POST' }
            $r = AzRest $metodo "https://api.powerbi.com/v1.0/myorg/groups/$GrupoPowerBI/users" $RecursoPowerBI $cuerpo
            if ($r.Ok) { Ok 'identidad con Contributor sobre el area de trabajo' }
            else { Aviso "no se pudo dar acceso (hace falta ser Admin del area): $($r.Texto)" }
        }
    }

    # ─────────────────────────────────────────────────────────────────────────
    Paso '8. CORS'
    # ─────────────────────────────────────────────────────────────────────────
    if (-not $CheckOnly) {
        $actuales = AzJson functionapp cors show -n $FunctionAppName -g $ResourceGroup
        $ya = if ((Tiene $actuales 'allowedOrigins') -and $actuales.allowedOrigins) { @($actuales.allowedOrigins) } else { @() }
        foreach ($o in $Cors) {
            if ($ya -contains $o) { Salto "CORS $o" ; continue }
            $r = Az functionapp cors add -n $FunctionAppName -g $ResourceGroup --allowed-origins $o --only-show-errors
            if ($r.Ok) { Ok "CORS $o" } else { Aviso "no se pudo anadir CORS $o : $($r.Texto)" }
        }
    }
}

if ($CheckOnly) { Paso 'Fin (CheckOnly: no se ha tocado nada)'; return }

# ─────────────────────────────────────────────────────────────────────────────
Paso '9. Empaquetando el codigo'
# ─────────────────────────────────────────────────────────────────────────────
# Lista blanca, no lista negra: asi un fichero nuevo no se cuela por olvido.
$stage = Join-Path ([IO.Path]::GetTempPath()) ("deploy-" + [guid]::NewGuid().ToString('N'))
$zip   = "$stage.zip"
New-Item -ItemType Directory -Force -Path $stage | Out-Null

try {
    foreach ($f in @('function_app.py', 'modelo.py', 'datos.py', 'tablas.json', 'host.json', 'requirements.txt')) {
        $origen = Join-Path $RaizApi $f
        if (-not (Test-Path $origen)) { throw "falta $f en api/" }
        Copy-Item $origen $stage
    }
    $destinoShared = Join-Path $stage 'shared'
    New-Item -ItemType Directory -Force -Path $destinoShared | Out-Null
    Get-ChildItem (Join-Path $RaizApi 'shared') -Filter '*.py' |
        ForEach-Object { Copy-Item $_.FullName $destinoShared }

    # Red de seguridad: que no se haya colado nada con secretos dentro.
    $sospechosos = Get-ChildItem $stage -Recurse -File |
        Where-Object { $_.Name -match 'local\.settings|\.env$|secret' }
    if ($sospechosos) { throw "ABORTADO: fichero sensible en el paquete: $($sospechosos.Name -join ', ')" }

    Compress-Archive -Path (Join-Path $stage '*') -DestinationPath $zip -Force
    Ok "$((Get-ChildItem $stage -Recurse -File).Count) ficheros, $([math]::Round((Get-Item $zip).Length / 1KB, 1)) KB"

    Paso '10. Desplegando (compilacion remota: tarda un par de minutos)'
    $r = Az functionapp deployment source config-zip -g $ResourceGroup -n $FunctionAppName `
        --src $zip --build-remote true --only-show-errors
    if (-not $r.Ok) { throw "el despliegue fallo: $($r.Texto)" }
    Ok 'desplegado'
}
finally {
    Remove-Item $stage -Recurse -Force -ErrorAction SilentlyContinue
    Remove-Item $zip -Force -ErrorAction SilentlyContinue
}

Paso '11. Funciones registradas'
$fns = Az functionapp function list -g $ResourceGroup -n $FunctionAppName --query '[].name' --output tsv
if ($fns.Ok -and $fns.Texto) {
    $fns.Texto -split "`n" | Where-Object { $_ } | ForEach-Object { Ok $_.Trim() }
} else {
    Aviso 'aun no se ven funciones: la compilacion remota puede seguir. Espera un minuto.'
}

Paso 'Hecho'
Write-Host @"
  Function App : https://$FunctionAppName.azurewebsites.net
  Diagnostico  : /api/salud   (dice con que identidad lee y el ultimo refresco)

  La clave de funcion NO se imprime aqui a proposito. Quien la necesite:
    az functionapp keys list -g $ResourceGroup -n $FunctionAppName --query functionKeys.default -o tsv
"@ -ForegroundColor Cyan
