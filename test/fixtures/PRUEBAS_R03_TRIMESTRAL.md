# Aceptación independiente del candidato R03 | Versiones trimestrales

**Caso sintético 2027.** No modifica el producto ni acepta el EXE. El oráculo calcula sobre `05_Carga.xlsx` de la versión publicada `v0.1.0-piloto.2`, SHA-256 `7c3b30b4976c3a65d568f02548248bdbb2ad6d2f295526d3dda6d866cc33a59a`. La proyección trimestral ajusta ventas y costo de ventas pendientes por sus respectivos factores acumulado real/base; no actualiza utilidad neta, caja o balance.

## Cronología mínima

| Paso | Corte / versión | Ventas y costo acumulados digitados | Proyección anual: ventas / costo / utilidad bruta |
|---|---|---|---|
| 1 | 2027 Q1 v1 | 41 040,00 / 30 548,93924050633 | 198 873,00 / 146 537,71 / 52 335,29 |
| 2 | 2027 Q1 v2 | 43 000,00 / 29 000,00 | 208 370,83 / 139 107,73 / 69 263,11 |
| 3 | 2027 Q2 v1 | 96 000,00 / 60 200,00 | 216 941,89 / 135 008,41 / 81 933,48 |

Importes en S/. Q1 v1 reproduce los **valores sin redondear** de `08_Proyecciones_Alternativas.xlsx!Revision` del release previo dentro de S/ 0,000001. Base anual inalterada: ventas S/ 220 970,00, costo S/ 133 216,10 y utilidad bruta S/ 87 753,90. Los valores sin formatear y los deltas están en `oraculo_trimestral_2027.json`.

## Comprobación propuesta contra la app

1. Cargar el 05 exacto y grabar los tres cortes de la tabla, en orden. Se conservan las tres entradas tras guardar y reabrir. La segunda corrección de Q1 reduce costo frente a Q1 v1 y es válida; no se impone aumento de costos entre **dos versiones del mismo trimestre**.
2. Comparar Q1 v1 con Q1 v2: el incremento de utilidad bruta anual, con precisión del motor, es S/ 16 927,81. Rechazar comparar Q1 con Q2 y evitar presentar una revisión contra sí misma como comparación válida. No confundir `2027-01` (mes) con `2027 Q1` (corte acumulado de enero a marzo).
3. Con Q1 v2 vigente, intentar Q2 con ventas S/ 42 000 aunque estén por encima de Q1 v1 y por debajo de Q1 v2; rechazar. Repetir con costo Q2 S/ 28 999 y con ventas negativas. Una propuesta rechazada no agrega revisión, no borra historia y no cambia la base. Si se permite corregir un trimestre antes de otro ya aprobado, no dejar incoherente la secuencia: rechazar Q1 con ventas S/ 97 000 mientras Q2 vigente sea S/ 96 000, o exigir remediación explícita antes de aplicar.
4. Probar el respaldo legado `exact-rev2/RESPALDO_REV2_Q1_ORIGINAL.json`, generado por el HTML estable exacto. Es una prueba distinta del ejemplo publicado en el 08: su Q1 contiene ventas S/ 42 000 y costo S/ 30 000. Al migrarlo debe aparecer una sola revisión de Q1 con proyección anual de ventas S/ 203 525,00, costo S/ 143 904,55 y utilidad bruta S/ 59 620,45, sin duplicados ni invención de fecha histórica. Luego repetir reapertura con el respaldo nuevo y comparar IDs e importes. El oráculo fija números y comportamiento observable; no prescribe formato interno de IDs.

**Reproducción:** `python oracle_trimestral.py /ruta/al/05_Carga.xlsx` (o pasar el ZIP exacto). Usa `openpyxl` solo para leer el archivo y `Decimal` para todos los cálculos monetarios. Fuera de este control: interfaz, persistencia nativa y funcionamiento del candidato hasta correrlos directamente.