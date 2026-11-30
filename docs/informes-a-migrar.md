# Los 9 informes que hay que dar de alta en LC-PROD

Sacados de **coDEV** el 2026-11-30. En LC-PROD la tabla `dig_informe` existe
pero está vacía: estos son los que faltan.

Se dan de alta desde el portal, en `#/admin` → **Añadir un informe**. No hay
script a propósito: son nueve, y hacerlo desde el portal es además la primera
prueba real de que la escritura funciona de punta a punta.

Las cuatro áreas que usan **ya existen en LC-PROD** con el departamento
correcto, así que el selector del formulario las va a encontrar tal cual:

| Área | Departamento |
|---|---|
| Comercial | RETAIL GENERAL |
| Comerciales | MULTIMARCA |
| Customer Service | MULTIMARCA |
| Supply Chain | OPERACIONES Y SISTEMAS |

Ninguno llevaba descripción ni hora de actualización en coDEV. **La descripción
merece escribirse ahora**: es lo único que le dice a un empleado qué va a ver
antes de abrir el informe, y sin ella la portada se queda en una lista de
nombres técnicos, que es justo lo que el portal viene a resolver. La pantalla
de calidad los va a marcar hasta que estén.

---

## RETAIL GENERAL · área «Comercial»

### LC - Desempeño de ventas
- **Pregunta**: ¿Cómo van las ventas de tienda y online?
- **Orden**: 10
- **URL**: `https://app.powerbi.com/reportEmbed?reportId=5f662917-4305-4545-bd15-7a9d55c155a5&autoAuth=true&ctid=52dfd00a-ad1b-4688-8b88-c8cb5c7b1a70&pageName=94444b40d96605bad7e4&navContentPaneEnabled=false&filterPaneEnabled=false`

### LC - Ranking por Temporada
- **Pregunta**: ¿Cómo van las ventas de tienda y online?
- **Orden**: 20
- **URL**: `https://app.powerbi.com/reportEmbed?reportId=5f662917-4305-4545-bd15-7a9d55c155a5&autoAuth=true&ctid=52dfd00a-ad1b-4688-8b88-c8cb5c7b1a70&pageName=a4c82d91b06e359cbdd5&navContentPaneEnabled=false&filterPaneEnabled=false`

### LC - Comparación Temporada Seleccionada
- **Pregunta**: ¿Cómo van las ventas de tienda y online?
- **Orden**: 30
- **URL**: `https://app.powerbi.com/reportEmbed?reportId=5f662917-4305-4545-bd15-7a9d55c155a5&autoAuth=true&ctid=52dfd00a-ad1b-4688-8b88-c8cb5c7b1a70&pageName=176ae7a51d90993cae5e&navContentPaneEnabled=false&filterPaneEnabled=false`

> Los tres son **páginas del mismo informe** de Power BI (`5f662917…`). El
> portal los agrupa solo si comparten `reportId`, que es lo que pasa aquí.

---

## MULTIMARCA · área «Comerciales»

### LC - Rankings Producto
- **Pregunta**: ¿Cómo va el negocio de multimarca?
- **Orden**: 10
- **URL**: `https://app.powerbi.com/reportEmbed?reportId=a04a0571-f32d-4e68-93c5-8bd9dfdc8541&autoAuth=true&ctid=52dfd00a-ad1b-4688-8b88-c8cb5c7b1a70&pageName=e2e768671c6e226314f1&navContentPaneEnabled=false&filterPaneEnabled=false`

### LC - Analisis Temporada
- **Pregunta**: ¿Cómo va el negocio de multimarca?
- **Orden**: 20
- **URL**: `https://app.powerbi.com/reportEmbed?reportId=a04a0571-f32d-4e68-93c5-8bd9dfdc8541&autoAuth=true&ctid=52dfd00a-ad1b-4688-8b88-c8cb5c7b1a70&pageName=29e357fa2a7af56d6aeb&navContentPaneEnabled=false&filterPaneEnabled=false`

---

## MULTIMARCA · área «Customer Service»

### LC - Analisis Servicio Temporada
- **Pregunta**: ¿Cómo va el negocio de multimarca?
- **Orden**: 10
- **URL**: `https://app.powerbi.com/reportEmbed?reportId=a04a0571-f32d-4e68-93c5-8bd9dfdc8541&autoAuth=true&ctid=52dfd00a-ad1b-4688-8b88-c8cb5c7b1a70&pageName=ae2d803c570e5bf27f6e&navContentPaneEnabled=false&filterPaneEnabled=false`

### Plan de Servicio B2B
- **Pregunta**: ¿Cumplimos el plan de servicio con los mayoristas?
- **Orden**: 20
- **URL**: `https://app.powerbi.com/reportEmbed?reportId=7bab0370-b1ec-4fb1-a92f-1a32bfcb047b&autoAuth=true&ctid=52dfd00a-ad1b-4688-8b88-c8cb5c7b1a70&pageName=2ceb28fea7f7a86a18f9&navContentPaneEnabled=false&filterPaneEnabled=false`

> Ojo: «LC - Analisis Servicio Temporada» es una página del mismo informe
> (`a04a0571…`) que los dos de Comerciales, pero está en otra área. Eso es
> correcto si de verdad la ve otra gente; si no, mejor que las tres cuelguen
> de la misma área.

---

## OPERACIONES Y SISTEMAS · área «Supply Chain»

### LC - Analisis Transportes
- **Pregunta**: ¿Cómo van los transportes?
- **Orden**: 10
- **URL**: `https://app.powerbi.com/reportEmbed?reportId=570f590b-4ff6-4744-b343-1f26b2ca98a4&autoAuth=true&ctid=52dfd00a-ad1b-4688-8b88-c8cb5c7b1a70&pageName=7cc1f0f314a55003c8ad&navContentPaneEnabled=false&filterPaneEnabled=false`

### LC - Previsión Entradas y Salidas Almacén
- **Pregunta**: ¿Qué entra y sale del almacén?
- **Orden**: 20
- **URL**: `https://app.powerbi.com/reportEmbed?reportId=8eabaadf-5e43-41b4-a97a-4460dfcb90e5&autoAuth=true&ctid=52dfd00a-ad1b-4688-8b88-c8cb5c7b1a70&pageName=6a204ca8d540fad7efa0&navContentPaneEnabled=false&filterPaneEnabled=false`

---

Todos van en estado **Activo**, ninguno destacado, y ninguno con grupo de
acceso propio: heredan el del área.

Cuando estén los nueve, `#/admin` debe enseñar **4 informes** (los distintos
`reportId`) repartidos en **9 pantallas**, y tres departamentos.
