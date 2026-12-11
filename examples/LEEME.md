# Salidas sintéticas del piloto P03
Los libros provienen de ejecutar el JavaScript de la compilación P03 contra el mismo caso sintético que se distribuye en 05_Carga.xlsx (se probó la igualdad exacta entre el demo integrado y la importación). Se abrieron después con openpyxl y se cotejaron celdas de control; no son exportación observada desde un navegador real.

- 06: presupuesto base y escenario: +10 % de materia prima unitaria, −5 % de precio, durante 2027.
- 07: DuPont, políticas, histórico y ejercicio de riesgo; usa el mismo escenario y la semilla 314159265.
- 08: supuestos anuales sintéticos +3 % unidades, +2 % precio, +5 % materia prima. Para la revisión trimestral se simula un cierre T1 con ventas reales acumuladas iguales al 90 % de la base T1 y costo real de ventas acumulado al 110 % de la base T1. Son valores inventados de prueba, no resultados observados de 2027.
