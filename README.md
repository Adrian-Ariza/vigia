# Vigía

Sistema de evaluación del riesgo de deslizamientos en barrios de ladera de Pamplona, Norte de Santander, Colombia. El análisis se realiza sobre una cuadrícula de 100 metros y se complementa con reportes fotográficos enviados por los ciudadanos a través de Telegram.

**Estado:** etapa 4 de 6 (reportes ciudadanos).  
**Pendiente:** ajustes finales de integración y preparación de la demostración.

## Etapa 1: construcción del conjunto de datos

El comando `vigia-build-dataset` reúne información de fuentes abiertas para preparar los datos que utilizan los modelos.

| Archivo generado (`data/processed/`) | Contenido | Fuente |
|---|---|---|
| `segments.geojson` | División de la vía en tramos de aproximadamente 1 km, con municipio, pendiente, estadísticas de elevación y cantidad de deslizamientos registrados en un radio de 500 m. | OSRM (OpenStreetMap), Copernicus DEM GLO-30, inventario del SGC y límites de DesInventar. |
| `sgc_inventory.geojson` | Puntos de deslizamientos registrados alrededor del corredor. | Servicio Geológico Colombiano. |
| `desinventar_norte_de_santander.csv` | Registros históricos de desastres del departamento, con fechas e identificación de los municipios que pertenecen al corredor. | DesInventar Colombia. |
| `rainfall_daily.csv` | Precipitación diaria por celda de lluvia y municipio del corredor. | API histórica de Open-Meteo. |
| `dataset_report.json` | Resumen de cantidades y cobertura de los datos recopilados. | — |

### Cómo ejecutar

```bash
python -m venv .venv && source .venv/bin/activate
pip install -e ".[dev]"
vigia-build-dataset                  # Ejecución completa, aproximadamente 4 minutos
vigia-build-dataset --skip-rainfall  # Omite el paso más lento
```

### Verificaciones

```bash
pytest
ruff check src tests && ruff format --check src tests
mypy src
```

## Etapa 2: modelos de riesgo

No existe una fuente abierta que reúna tanto la ubicación como la fecha de los deslizamientos históricos de la región. Por eso, el modelo se divide en dos componentes principales:

- **Susceptibilidad (dónde):** se utiliza XGBoost con características del terreno como elevación, pendiente, relieve local, curvatura y orientación. Estos datos se obtienen del modelo digital de elevación Copernicus DEM. Se utilizan como casos positivos los 391 puntos del inventario del SGC ubicados en Norte de Santander y como casos negativos 3910 puntos aleatorios que se encuentran a una distancia mínima de 500 metros de los anteriores. La evaluación se realiza mediante validación cruzada espacial de 5 particiones, utilizando bloques de 0,25°.
- **Activación por lluvia (cuándo):** se utiliza XGBoost con información de precipitación. Se tienen en cuenta los últimos 3 días y los acumulados de los 3, 7, 15 y 30 días anteriores, además del mes. El conjunto contiene registros diarios por municipio para 39 municipios. Se marca como positivo cuando DesInventar registra un deslizamiento durante las siguientes 72 horas. El entrenamiento utiliza los años 1981-2005, la validación 2006-2009 y las pruebas 2010-2017.
- **Riesgo:** los dos resultados se combinan mediante una matriz de reglas fija, implementada en `vigia.models.risk`. Si el pronóstico no registra lluvia, todas las celdas permanecen en nivel "bajo".

### Comandos para entrenar y generar los datos

```bash
vigia-train-susceptibility
vigia-build-trigger-data      # Se puede reanudar; los límites de Open-Meteo pueden requerir varias ejecuciones
vigia-train-trigger
vigia-build-area-grid --name pamplona --bbox -72.668 7.355 -72.628 7.398
```

### Resultados obtenidos

**Modelo de susceptibilidad**, evaluado mediante validación cruzada espacial. La proporción de casos positivos es de 0.0909.

| Modelo | ROC-AUC | PR-AUC |
|---|---|---|
| baseline_slope | 0.567 ± 0.0534 | 0.1066 ± 0.0218 |
| logistic | 0.5943 ± 0.0912 | 0.119 ± 0.0319 |
| xgboost | 0.6643 ± 0.0532 | 0.1541 ± 0.0343 |

**Modelo de activación por lluvia**, evaluado con los años 2010-2017. El conjunto de prueba contiene 392 registros positivos de un total de 113892 filas, distribuidas en 39 municipios.

| Modelo | ROC-AUC | PR-AUC | Porcentaje de días marcados como "alto" | Recall en nivel "alto" |
|---|---|---|---|---|
| baseline_rain_window | 0.7368 | 0.0092 | 0.0325 | 0.1327 |
| logistic | 0.7409 | 0.0087 | 0.0391 | 0.1378 |
| xgboost | 0.7392 | 0.0101 | 0.0399 | 0.1735 |

El modelo de susceptibilidad obtiene mejores resultados que utilizar únicamente la pendiente del terreno.

En cambio, el modelo de activación por lluvia apenas mejora la regla basada en la precipitación de los últimos 3 días. Esto indica que gran parte de la información que utiliza el modelo está concentrada en esa variable.

La precisión es baja porque los deslizamientos registrados son eventos poco frecuentes. Por esta razón, el resultado debe interpretarse como un nivel de riesgo relativo y no como la predicción de que ocurrirá un deslizamiento en un lugar y momento específicos.

## Etapa 3: API y mapa

La demostración se concentra en cuatro barrios de ladera de Pamplona: Santa Marta, El Progreso, Brighton y Santa Cruz.

El comando `vigia-build-demo-area` identifica las zonas con mayor susceptibilidad dentro de la cuadrícula y cercanas al centro urbano. Después, asigna cada zona al punto de referencia del barrio más cercano. Estos puntos corresponden a colegios que llevan el nombre del barrio o a nodos de barrios registrados en OpenStreetMap.

Los límites utilizados son aproximados. Santa Marta aparece clasificado con amenaza alta por movimientos en masa en el diagnóstico del PBOT de Pamplona de 2015. Además, una tesis de la UIS registra antecedentes de deslizamientos en Santa Marta y El Progreso.

### Controles del mapa

El mapa cuenta con dos controles deslizantes:

- **Lluvia adicional para los próximos 3 días:** permite agregar una cantidad de lluvia al pronóstico de Open-Meteo y observar cómo cambia el riesgo.
- **Lluvia acumulada durante el último mes:** representa qué tan húmedo podría estar el suelo. Está desactivado inicialmente y, cuando no se modifica, se utiliza el valor observado.

El modelo de activación por lluvia es bastante sensible a las precipitaciones del mes anterior. Por ejemplo, durante la temporada seca, incluso 250 mm de lluvia en 3 días pueden mantener el riesgo en nivel "bajo". Sin embargo, después de un mes lluvioso, 60 mm pueden ser suficientes para alcanzar el nivel "alto".

Al seleccionar una celda del mapa se puede consultar por qué tiene ese nivel de riesgo, utilizando las contribuciones SHAP de ambos modelos.

### Cómo ejecutar la demostración

```bash
vigia-build-demo-area                    # Genera data/demo/*.geojson (ya incluidos)
cd web && npm install && npm run build && cd ..
uvicorn vigia.api.app:create_app --factory --port 8000
# Abrir http://localhost:8000
```

Durante el desarrollo se puede ejecutar `npm run dev` dentro de `web/`. Este comando utiliza un proxy para enviar las solicitudes `/api` al puerto 8000.

### Rutas de la API

| Ruta | Función |
|---|---|
| `GET /api/health` | Consulta el estado del servicio. |
| `GET /api/barrios` | Devuelve los límites de los barrios. |
| `GET /api/risk?extra_rain_mm=&month_rain_mm=` | Devuelve el nivel de riesgo de cada celda, la lluvia utilizada y el conteo de niveles por barrio. |
| `GET /api/cells/{id}/explanation?extra_rain_mm=&month_rain_mm=` | Explica por qué una celda tiene determinado nivel de riesgo. |

Si no hay conexión a internet, la API utiliza el último pronóstico descargado y guardado en `data/demo/forecast_snapshot.json`. Sin embargo, el mapa base sí necesita conexión a internet.

## Etapa 4: reportes ciudadanos

Un ciudadano, o incluso un jurado durante la feria, puede enviar una fotografía al bot de Telegram y seleccionar el barrio donde se encuentra el problema. También puede compartir directamente su ubicación.

La API analiza la fotografía, compara el resultado con el nivel de riesgo que muestra el mapa y almacena el reporte. En aproximadamente 3 segundos, el mapa muestra un nuevo punto, una notificación y la actualización del riesgo.

### Comparación entre los reportes y el modelo

Los reportes se comparan con el escenario que está activo en el mapa. Para esto, el mapa envía los valores de sus controles deslizantes mediante `PUT /api/scenario`.

Esto permite que la demostración siga teniendo sentido incluso durante la temporada seca.

| Resultado del análisis de la fotografía | Riesgo del modelo en esa ubicación | Resultado |
|---|---|---|
| Se detecta un evento con confianza igual o superior al 60 % | Medio o alto | Confirmado |
| Se detecta un evento con confianza igual o superior al 60 % | Bajo | Alerta no prevista |
| Se detecta un evento con confianza inferior al 60 % | Cualquier nivel | Dudosa (solicita otra fotografía) |
| No se detecta ningún evento | Cualquier nivel | Sin evento |

### Cómo se actualiza el mapa

Se utiliza una regla fija, no un modelo aprendido.

Durante las 72 horas posteriores a un evento confirmado o a una alerta no prevista, la celda donde se reportó el evento queda marcada como afectada. Además, las celdas que se encuentren a menos de 200 metros aumentan un nivel de riesgo.

Las fotografías en las que no se detecta ningún evento, o que tienen una confianza baja, no modifican el mapa.

### Privacidad de los reportes

Las fotografías se vuelven a codificar en formato JPEG y se eliminan sus metadatos. Esto también elimina la información GPS que el teléfono pudiera haber guardado en la imagen.

El bot no envía ni almacena información sobre la identidad de quien realiza el reporte.

### Clasificador de fotografías

El sistema utiliza diferentes métodos para reconocer deslizamientos, incendios e inundaciones.

- **Deslizamientos e incendios:** se utiliza CLIP (`openai/clip-vit-base-patch32`), con una revisión específica del modelo fijada para mantener la misma versión. Funciona mediante clasificación zero-shot, utilizando descripciones en inglés para cada categoría. También se incluyen ejemplos de situaciones normales, como paisajes de montaña sin ningún evento.
- **Inundaciones:** se utiliza un clasificador de regresión logística sobre las representaciones de imágenes generadas por CLIP. Este clasificador fue entrenado con 160 fotografías de una versión reducida de AlleyFloodNet. Su función es diferenciar entre inundación y ausencia de evento cuando CLIP identifica una de esas dos posibilidades.
- **Ejecución:** el sistema funciona con CPU mediante ONNX Runtime. PyTorch solo es necesario cuando se quiere volver a exportar el modelo.

### Resultados de las pruebas del clasificador

| Conjunto de prueba | Resultado |
|---|---|
| División de prueba de AlleyFloodNet (40 fotografías no utilizadas durante el entrenamiento) | El clasificador de inundaciones obtuvo accuracy de 0.95, precision de 1.0 y recall de 0.9. CLIP sin entrenamiento obtuvo accuracy de 0.75 y precision de 0.667. |
| 73 fotografías de Wikimedia Commons, distribuidas en 4 categorías | Accuracy de 0.877. Se detectaron los 39 eventos, pero 8 de las 34 fotografías normales fueron clasificadas incorrectamente como eventos. |

La principal limitación actual son los falsos positivos de deslizamientos en paisajes de montaña con muchas rocas.

AlleyFloodNet solamente aporta fotografías de inundaciones, por lo que todavía no se cuenta con un conjunto de datos de entrenamiento específico para deslizamientos.

### Cómo ejecutar el bot de Telegram

Primero hay que crear el bot desde Telegram:

1. Buscar **@BotFather** en Telegram.
2. Enviar el comando `/newbot` y seguir las instrucciones.
3. Guardar el token generado y mantenerlo privado.
4. Copiar `.env.example` como `.env` y configurar `TELEGRAM_BOT_TOKEN` y `VIGIA_BOT_USERNAME`.
5. Iniciar la API y, en otra terminal, ejecutar el bot.

```bash
uvicorn vigia.api.app:create_app --factory --port 8000
vigia-bot
```

El mapa muestra un código QR que permite acceder al bot.

Si Telegram no está disponible, el mapa también incluye un formulario para subir fotografías directamente desde la página, identificado como "Enviar un reporte desde aquí". Este formulario se oculta cuando está configurada la variable `VIGIA_REPORTS_TOKEN`.

### Archivos del modelo de fotografías

La carpeta `data/models/photo/` contiene las representaciones de los textos utilizados por CLIP, el clasificador de inundaciones y los reportes.

El codificador de imágenes ONNX, que ocupa aproximadamente 350 MB, no está incluido en el repositorio. Para generarlo nuevamente se utilizan los siguientes comandos:

```bash
pip install -e ".[photo-export]"
vigia-export-photo-model
vigia-train-flood-head --data path/to/AlleyFloodNet_compacto
vigia-eval-photo --images path/to/photos --labels path/to/labels.csv
```

### Rutas de la API para los reportes

| Ruta | Función |
|---|---|
| `GET/PUT /api/scenario` | Consulta o actualiza el escenario activo en el mapa, utilizado para comparar los reportes. |
| `POST /api/reports` | Recibe una fotografía junto con `barrio_id` o las coordenadas `lat` y `lon`. |
| `GET /api/reports?since_id=` | Consulta los reportes de las últimas 72 horas. |
| `GET /api/reports/{id}/photo` | Devuelve la fotografía almacenada, sin metadatos. |
| `GET /api/config`, `GET /api/bot-qr.svg` | Devuelve la configuración del bot y el código QR para mostrarlo en el mapa. |

## Limitaciones de los datos

Es importante tener en cuenta algunas limitaciones de las fuentes utilizadas y de los resultados obtenidos:

- **El inventario del SGC no contiene fechas.** Permite identificar dónde se han registrado deslizamientos, pero no cuándo ocurrieron.
- **DesInventar tiene fechas, pero no coordenadas.** Los registros solo se pueden ubicar a nivel de municipio y la cobertura histórica del corredor llega hasta 2017.
- **Los datos de lluvia son de reanálisis y no de estaciones meteorológicas.** El archivo histórico de Open-Meteo tiene una resolución aproximada de 0,1°. Por eso, los acumulados locales pueden diferir de los registrados por las estaciones del IDEAM.
- **La ruta depende del servidor público de demostración de OSRM.** Este utiliza el recorrido más rápido y puede cambiar si se actualiza la información de OpenStreetMap.
- **Copernicus DEM es un modelo digital de superficie.** En zonas urbanizadas, los edificios pueden generar pendientes que realmente no corresponden al terreno. Por eso, las celdas urbanas pueden tener más ruido que las ubicadas en las laderas.
- **El inventario del SGC depende de las zonas que han sido estudiadas.** No representa necesariamente todos los lugares donde ocurren deslizamientos. De igual manera, DesInventar depende de los eventos que fueron reportados.
- **El modelo de susceptibilidad se entrenó con información del departamento.** Después se aplica a celdas de 100 metros en Pamplona, pero todavía no ha sido validado con registros locales de deslizamientos del municipio.

## Fuentes de datos y licencias

- **Geometría de las vías:** © OpenStreetMap contributors (ODbL). Rutas calculadas con OSRM.
- **Elevación:** Copernicus DEM GLO-30, © DLR e.V. 2010-2014 y © Airbus Defence and Space GmbH 2014-2018. Datos proporcionados bajo COPERNICUS por la Unión Europea y la Agencia Espacial Europea (ESA).
- **Inventario de deslizamientos:** Servicio Geológico Colombiano.
- **Registros históricos de desastres:** DesInventar Sendai, Colombia.
- **Precipitación:** Open-Meteo (CC BY 4.0).
- **Modelo de fotografías:** CLIP de OpenAI (licencia MIT).
- **Clasificador de inundaciones:** entrenado con una selección de AlleyFloodNet (Lee, O. y Joo, H., *AlleyFloodNet: A Ground-Level Image Dataset for Rapid Flood Detection in Economically and Flood-Vulnerable Areas*, Electronics 2025, 14(10), 2082, doi:10.3390/electronics14102082). En el repositorio solo se incluyen los pesos aprendidos; las fotografías originales no se redistribuyen.
- **Fotografías de evaluación:** Wikimedia Commons (no incluidas en este repositorio).
- **Puntos de referencia de los barrios:** OpenStreetMap Nominatim.
- **Contexto de amenazas:** diagnóstico del PBOT de Pamplona (2015) y una tesis geotécnica de la UIS sobre los barrios de Pamplona.

## Licencia

El código se distribuye bajo la licencia [MIT](LICENSE).

Los datos y modelos de terceros mantienen sus propias licencias, que se encuentran especificadas en el apartado de fuentes de datos.
