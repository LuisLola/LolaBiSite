<#
.SYNOPSIS
    Aprovisiona y despliega la API de SgiRetail (`api/`) en Azure. Idempotente.

.DESCRIPTION
    Adaptado de `Lola-Seguimiento-Compras/infra/Provision-Azure.ps1` y
    `Deploy-Api.ps1`, que ya hacen esto mismo para `lc-operaciones`. Mismas
    decisiones, y por los mismos motivos:

      · Flex Consumption, 512 MB, always-ready 0. Flex factura GB*s al tamano
        CONFIGURADO: una instancia encendida 24x7 son ~20 EUR/mes, unas cien
        veces mas que sufrir el arranque en frio. El arranque en frio lo evita
        gratis el temporizador `precalentar` de `function_app.py`, que cada
        cinco minutos deja la cache lista y la instancia viva.
      · Una sola instancia y concurrencia 16 (paso 3b). La cache de la API vive
        en el proceso: repartir las peticiones entre instancias la deja inutil.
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

    # Rendimiento: ver el paso 3b, que explica por que no valen los defectos.
    [int] $Concurrencia         = 16,
    [int] $MaxInstancias        = 1,
    [int] $HilosPython          = 32,
    [int] $ConsultasSimultaneas = 3,

    [string] $GrupoSeguridad  = 'SG-PowerBI-API-Functions',
    [string] $AjusteInquilino = 'ServicePrincipalAccessPermissionAPIs',
    [string] $GrupoPowerBI    = 'ada8506c-8d95-45ab-a86b-962ad287a785',

    #: Origenes que pueden llamar desde un navegador. El resto, 403 del propio Azure.
    #: El de SharePoint es el del web part del portal: sin él, el navegador
    #: bloquea las vistas de Retail dentro de la intranet.
    [string[]] $Cors = @('http://localhost:5173', 'http://localhost:4321', 'https://lolacasademunt.sharepoint.com'),

    #: App registration que expone este API. Es la audiencia que valida Easy Auth.
    [string] $AppRegistro = 'lc-portalbi-sgiretail-api',

    #: Quien puede llamar. La aplicacion exige asignacion, asi que un usuario del
    #: inquilino que no este en esta lista recibe un token pero no entra.
    [string[]] $Autorizados = @(
        'luisdiaz@lolacasademunt.com',
        'serviceaccountm365@lolacasademunt.com'
    )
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
            --instance-memory 512 --maximum-instance-count $MaxInstancias `
            --app-insights $AppInsightsName `
            --https-only true --only-show-errors
        if (-not $r.Ok) { throw "no se pudo crear la Function App: $($r.Texto)" }
        $app = AzJson functionapp show -n $FunctionAppName -g $ResourceGroup
        Ok "$FunctionAppName (Flex, Python 3.12, 512 MB)"
    }

    # ─────────────────────────────────────────────────────────────────────────
    Paso '3b. Escalado y concurrencia'
    # ─────────────────────────────────────────────────────────────────────────
    # El 10/12/2026 la portada tardaba 136 s y acababa en HTTP 500. La causa de
    # fondo estaba en el codigo (un `maxsize` corto), pero estos cuatro ajustes
    # son la otra mitad, y NO se deducen de los valores por defecto:
    #
    #   · perInstanceConcurrency: en Python el defecto es 1, asi que cada
    #     peticion simultanea levantaba su propia instancia. La cache de la API
    #     vive en el proceso, de modo que cada instancia arrancaba vacia y
    #     volvia a consultar el modelo. Medido: 25 peticiones en 19 instancias.
    #   · maximum-instance-count 1: para que la cache y el semaforo de
    #     `shared/powerbi.py` tengan efecto, hace falta un solo proceso.
    #   · PYTHON_THREADPOOL_THREAD_COUNT: con 512 MB hay 1 vCPU y el host usa
    #     min(32, cpu+4) = 5 hilos. Las peticiones hacian cola dentro de la
    #     instancia aunque solo estuviesen esperando a Power BI.
    #   · PBI_SIMULTANEAS: tope de consultas DAX a la vez. Pasarse devuelve 429
    #     con `Retry-After: 60`.
    #
    # Nada de esto cuesta dinero: al contrario, Flex factura GB*s y una sola
    # instancia con la cache caliente ejecuta mucho menos tiempo.
    # Se lee siempre el estado real: en -CheckOnly hay que poder distinguir lo
    # que ya esta puesto de lo que falta, como en los demas pasos.
    $escala = AzJson functionapp scale config show -n $FunctionAppName -g $ResourceGroup
    $concActual = if ((Tiene $escala 'triggers') -and $escala.triggers -and (Tiene $escala.triggers 'http')) { $escala.triggers.http.perInstanceConcurrency } else { $null }
    $maxActual  = if (Tiene $escala 'maximumInstanceCount') { $escala.maximumInstanceCount } else { $null }
    $puestos    = AzJson functionapp config appsettings list -n $FunctionAppName -g $ResourceGroup
    $ajustes    = [ordered]@{
        PYTHON_THREADPOOL_THREAD_COUNT = $HilosPython
        PBI_SIMULTANEAS                = $ConsultasSimultaneas
    }

    if ($concActual -eq $Concurrencia) {
        Salto "concurrencia por instancia $Concurrencia"
    } elseif ($CheckOnly) {
        Falta "concurrencia por instancia $Concurrencia (ahora: $(if ($null -eq $concActual) { 'el defecto, que en Python es 1' } else { $concActual }))"
    } else {
        $r = Az functionapp scale config set -n $FunctionAppName -g $ResourceGroup `
            --trigger-type http --trigger-settings "perInstanceConcurrency=$Concurrencia" --only-show-errors
        if ($r.Ok) { Ok "concurrencia por instancia $Concurrencia" } else { Aviso "no se pudo poner la concurrencia: $($r.Texto)" }
    }

    if ($maxActual -eq $MaxInstancias) {
        Salto "maximo $MaxInstancias instancias"
    } elseif ($CheckOnly) {
        Falta "maximo $MaxInstancias instancias (ahora: $maxActual)"
    } else {
        $r = Az functionapp scale config set -n $FunctionAppName -g $ResourceGroup `
            --maximum-instance-count $MaxInstancias --only-show-errors
        if ($r.Ok) { Ok "maximo $MaxInstancias instancias" } else { Aviso "no se pudo poner el maximo de instancias: $($r.Texto)" }
    }

    foreach ($clave in $ajustes.Keys) {
        $actual = ($puestos | Where-Object { $_.name -eq $clave }).value
        if ($actual -eq [string]$ajustes[$clave]) { Salto "$clave=$actual" ; continue }
        if ($CheckOnly) { Falta "$clave=$($ajustes[$clave]) (ahora: $(if ($actual) { $actual } else { 'sin poner' }))" ; continue }
        $r = Az functionapp config appsettings set -n $FunctionAppName -g $ResourceGroup `
            --settings "$clave=$($ajustes[$clave])" --only-show-errors
        if ($r.Ok) { Ok "$clave=$($ajustes[$clave])" } else { Aviso "no se pudo poner $clave : $($r.Texto)" }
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
    Paso '8. Easy Auth: app registration, asignacion y autenticacion'
    # ─────────────────────────────────────────────────────────────────────────
    # La puerta NO es una function key: una clave tendria que viajar dentro del
    # bundle del portal, que es JavaScript publico. Easy Auth valida el token de
    # Entra antes de que corra el codigo, e inyecta X-MS-CLIENT-PRINCIPAL-*.
    #
    # UNAUTHENTICATED ACTION = AllowAnonymous, NO Return401. En Return401, Easy
    # Auth responde 401 a todo preflight OPTIONS, y por especificacion un
    # preflight nunca lleva credenciales: el navegador bloquea la llamada antes
    # de intentar el GET. En AllowAnonymous sigue validando el token cuando
    # viene; el que corta es `_autorizar()` en function_app.py.
    $appReg = (AzJson ad app list --display-name $AppRegistro) | Select-Object -First 1
    if ($appReg) {
        Salto "app registration $AppRegistro ($($appReg.appId))"
    } elseif ($CheckOnly) {
        Falta "app registration $AppRegistro (se crearia)"
    } else {
        $appReg = AzJson ad app create --display-name $AppRegistro --sign-in-audience AzureADMyOrg
        if (-not $appReg) { throw "no se pudo crear la app registration $AppRegistro" }
        $r = Az ad app update --id $appReg.appId --identifier-uris "api://$($appReg.appId)"
        if (-not $r.Ok) { Aviso "no se pudo poner el App ID URI: $($r.Texto)" }
        Ok "app registration $AppRegistro ($($appReg.appId))"
    }

    if ($appReg -and -not $CheckOnly) {
        $audiencia = "api://$($appReg.appId)"

        # UN AMBITO EXPUESTO, Y LA CLI PREAUTORIZADA
        # ------------------------------------------
        # Sin esto, `az account get-access-token --resource api://...` falla con
        # AADSTS65001 'the user or administrator has not consented': la CLI de
        # Azure es una aplicacion cliente mas y necesita consentimiento para
        # pedir un token de esta API. Preautorizarla equivale a darlo de una vez,
        # y es lo que permite probar desde la terminal o desde un agente sin
        # montar un flujo de login interactivo.
        $CLI_AZURE = '04b07795-8ddb-461a-bbee-02f9e1bf7b46'
        $appObj = AzJson rest --method GET --url "https://graph.microsoft.com/v1.0/applications/$($appReg.id)"
        $ambito = $null
        if ((Tiene $appObj 'api') -and (Tiene $appObj.api 'oauth2PermissionScopes')) {
            $ambito = @($appObj.api.oauth2PermissionScopes) | Where-Object { $_.value -eq 'user_impersonation' } | Select-Object -First 1
        }
        if ($ambito) {
            Salto 'ambito user_impersonation'
        } else {
            $idAmbito = [guid]::NewGuid().ToString()
            $cuerpo = @{ api = @{ oauth2PermissionScopes = @(@{
                id = $idAmbito; value = 'user_impersonation'; type = 'User'; isEnabled = $true
                adminConsentDisplayName = 'Leer el modelo SgiRetail'
                adminConsentDescription = 'Permite leer el modelo semantico SgiRetail en nombre del usuario conectado.'
                userConsentDisplayName  = 'Leer el modelo SgiRetail'
                userConsentDescription  = 'Permite leer el modelo semantico SgiRetail en tu nombre.'
            }) } }
            $r = AzRest PATCH "https://graph.microsoft.com/v1.0/applications/$($appReg.id)" $null $cuerpo
            if ($r.Ok) { Ok 'ambito user_impersonation'; $ambito = @{ id = $idAmbito } }
            else { Aviso "no se pudo exponer el ambito: $($r.Texto)" }
        }

        if ($ambito) {
            $yaCli = $false
            if ((Tiene $appObj 'api') -and (Tiene $appObj.api 'preAuthorizedApplications')) {
                $yaCli = @($appObj.api.preAuthorizedApplications | Where-Object { $_.appId -eq $CLI_AZURE }).Count -gt 0
            }
            if ($yaCli) {
                Salto 'CLI de Azure preautorizada'
            } else {
                $cuerpo = @{ api = @{ preAuthorizedApplications = @(@{
                    appId = $CLI_AZURE; delegatedPermissionIds = @($ambito.id)
                }) } }
                $r = AzRest PATCH "https://graph.microsoft.com/v1.0/applications/$($appReg.id)" $null $cuerpo
                if ($r.Ok) { Ok 'CLI de Azure preautorizada' } else { Aviso "no se pudo preautorizar la CLI: $($r.Texto)" }
            }
        }

        # Entidad de servicio: es lo que se ve en 'Aplicaciones empresariales' y
        # donde viven las asignaciones de usuario.
        $sp = (AzJson ad sp list --filter "appId eq '$($appReg.appId)'") | Select-Object -First 1
        if (-not $sp) {
            $sp = AzJson ad sp create --id $appReg.appId
            if ($sp) { Ok 'entidad de servicio creada' } else { Aviso 'no se pudo crear la entidad de servicio' }
        } else { Salto 'entidad de servicio' }

        if ($sp) {
            # Sin esto, CUALQUIER usuario del inquilino que pida un token entra.
            $r = Az rest --method PATCH --url "https://graph.microsoft.com/v1.0/servicePrincipals/$($sp.id)" `
                --headers 'Content-Type=application/json' --body '{"appRoleAssignmentRequired": true}'
            if ($r.Ok) { Ok 'la aplicacion exige asignacion' } else { Aviso "no se pudo exigir asignacion: $($r.Texto)" }

            $asignados = AzJson rest --method GET --url "https://graph.microsoft.com/v1.0/servicePrincipals/$($sp.id)/appRoleAssignedTo"
            $yaIds = @()
            if (Tiene $asignados 'value') { $yaIds = @($asignados.value | ForEach-Object { $_.principalId }) }

            foreach ($upn in $Autorizados) {
                $u = AzJson ad user show --id $upn
                if (-not $u) { Aviso "no existe el usuario $upn"; continue }
                if ($yaIds -contains $u.id) { Salto "acceso de $upn"; continue }
                # appRoleId todo ceros = 'acceso por defecto', que es lo que hay
                # cuando la aplicacion no define roles propios.
                $cuerpo = @{ principalId = $u.id; resourceId = $sp.id; appRoleId = '00000000-0000-0000-0000-000000000000' }
                $r = AzRest POST "https://graph.microsoft.com/v1.0/servicePrincipals/$($sp.id)/appRoleAssignedTo" $null $cuerpo
                if ($r.Ok) { Ok "acceso de $upn" } else { Aviso "no se pudo dar acceso a $upn : $($r.Texto)" }
            }
        }

        # Una Function App nueva nace con la configuracion de auth v1, y los
        # comandos `az webapp auth` son v2: mezclarlos da
        # 'Cannot use auth v2 commands when the app is using auth v1'. La
        # migracion no toca nada mas: v1 esta vacio.
        $version = AzJson webapp auth config-version show -g $ResourceGroup -n $FunctionAppName
        if ((Tiene $version 'configVersion') -and $version.configVersion -eq 'v1') {
            $r = Az webapp auth config-version upgrade -g $ResourceGroup -n $FunctionAppName --only-show-errors
            if ($r.Ok) { Ok 'configuracion de auth migrada a v2' } else { Aviso "no se pudo migrar a auth v2: $($r.Texto)" }
        } else {
            Salto 'configuracion de auth ya en v2'
        }

        $r = Az webapp auth microsoft update -g $ResourceGroup -n $FunctionAppName `
            --client-id $appReg.appId `
            --issuer "https://sts.windows.net/$($cuenta.tenantId)/" `
            --allowed-audiences $audiencia `
            --yes --only-show-errors
        if ($r.Ok) { Ok "proveedor de Entra configurado ($audiencia)" } else { Aviso "no se pudo configurar Entra: $($r.Texto)" }

        $r = Az webapp auth update -g $ResourceGroup -n $FunctionAppName `
            --enabled true --action AllowAnonymous `
            --redirect-provider azureactivedirectory --only-show-errors
        if ($r.Ok) { Ok 'Easy Auth activo, en AllowAnonymous' } else { Aviso "no se pudo activar Easy Auth: $($r.Texto)" }

        $r = Az functionapp config appsettings set -n $FunctionAppName -g $ResourceGroup `
            --settings "API_AUDIENCE=$audiencia" --only-show-errors
        if ($r.Ok) { Ok 'API_AUDIENCE' } else { Aviso "no se pudo poner API_AUDIENCE: $($r.Texto)" }
    }

    # ─────────────────────────────────────────────────────────────────────────
    Paso '8b. CORS'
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
    # Los modulos de informes se descubren solos. La lista fija de arriba se
    # quedo en los seis ficheros originales y dejo fuera los once que anadio
    # Luis: la Function se desplego sin ModuleNotFoundError visible aqui y
    # arranco con cero rutas registradas.
    Get-ChildItem $RaizApi -Filter 'informes*.py' | ForEach-Object { Copy-Item $_.FullName $stage }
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
