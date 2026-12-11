# Salidas sintéticas del piloto P06
Los libros provienen de ejecutar el JavaScript de la compilación P06 contra el mismo caso sintético que se distribuye en 05_Carga.xlsx (se probó la igualdad exacta entre el demo integrado y la importación). Se abrieron después con openpyxl y se cotejaron celdas de control; no son exportación observada desde un navegador real.

- 06: presupuesto base y escenario: +10 % de materia prima unitaria, −5 % de precio, durante 2027. Hoja CosteoLotes de enero con inductores sintéticos: A registra 120 minutos de corte y 70 de armado; B registra 80 y 130, respectivamente.
- 07: DuPont, políticas, histórico y energía estimada y estrés de residuos de energía; usa el mismo escenario y la semilla 314159265.
- 08: alternativas visibles Pesimista (MP +10 %, precio −5 %), Base (0 %, 0 %) y Optimista (MP −5 %, precio +5 %), más supuestos anuales sintéticos +3 % unidades, +2 % precio, +5 % materia prima. Para la revisión trimestral se simula un cierre T1 con ventas reales acumuladas iguales al 90 % de la base T1 y costo real de ventas acumulado al 110 % de la base T1. Son valores inventados de prueba, no resultados observados de 2027.
