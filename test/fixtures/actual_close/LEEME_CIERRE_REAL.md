# Cierre mensual de demostración | ENVAPACK DEMO

Archivo opcional para cargar ventas y costo de ventas en el borrador de cierre trimestral de R04. Los datos son **ficticios**. No reemplaza `05_Carga.xlsx` ni modifica el presupuesto aprobado. Los resultados del archivo son insumos de prueba, no operaciones de una empresa real.

Para editar una copia conserva la única hoja `CierreReal`, los encabezados exactos y los seis periodos como texto `aaaa-mm`. Las dos columnas monetarias son importes numéricos en soles (PEN), no fórmulas ni textos con «S/». El archivo no contiene un total ni una segunda hoja, para que la aplicación lea solo datos mensuales.

| Corte | Meses acumulados | Ventas realizadas simuladas | Costo de ventas realizado simulado |
|---|---|---:|---:|
| T1 2027 | Ene–Mar | S/ 42 000,00 | S/ 30 000,00 |
| T2 2027 | Ene–Jun | S/ 96 000,00 | S/ 60 200,00 |

Solo abril–junio suma S/ 54 000,00 y S/ 30 200,00, respectivamente. No usar estos valores aislados como acumulado de T2. El ejemplo permite reconciliar el T1 del respaldo REV2 de migración y el T2 del oráculo R03. No certifica por sí mismo que la aplicación importe el archivo.
