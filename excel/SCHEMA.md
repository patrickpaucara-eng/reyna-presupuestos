# Contrato de importación: 05_Carga.xlsx

Datos 100 % sintéticos elaborados para el piloto de REYNA Presupuestos. ENVAPACK DEMO es una empresa inventada y planifica un único producto: CJ-COR-01 (caja de cartón corrugado 40 × 30 × 25 cm). Los importes están en soles (PEN). No son archivos contables, declaraciones tributarias, datos de una empresa real ni adopción de una tasa legal.

El bloque JSON es el contrato de entrada del archivo. La fila 1 contiene encabezados literales en este orden. Las filas siguientes contienen datos, sin filas vacías ni totales dentro del bloque. Los tipos numéricos deben almacenarse como números de Excel, no como texto ni fórmulas. El periodo es texto, no una fecha serial. El contenido de pestañas que no figuran en este contrato no se importa.

```json
{
  "contract": "reyna-presupuestos-pilot-input-v1",
  "file": "05_Carga.xlsx",
  "locale": "es-PE",
  "currency": "PEN",
  "headerRow": 1,
  "firstDataRow": 2,
  "allowFormulaCells": false,
  "allowExternalLinks": false,
  "ignoreOtherSheets": true,
  "types": {
    "text": {"cellType": "string", "nonEmpty": true},
    "period": {"cellType": "string", "pattern": "^[0-9]{4}-(0[1-9]|1[0-2])$"},
    "units": {"cellType": "number", "integer": true, "min": 0, "unit": "caja"},
    "money": {"cellType": "number", "min": 0, "unit": "PEN"},
    "unitMoney": {"cellType": "number", "min": 0, "unit": "PEN/caja"},
    "fraction": {"cellType": "number", "min": 0, "max": 1},
    "signedMoney": {"cellType": "number", "unit": "PEN"}
  },
  "sheets": {
    "Empresa": {
      "range": "A1:B4",
      "headers": ["clave", "valor"],
      "uniqueColumn": "clave",
      "rowTypesByKey": {"nombre": "text", "producto": "text", "moneda": "text"},
      "expectedCurrency": "PEN"
    },
    "Plan": {
      "range": "A1:P13",
      "headers": ["periodo", "unidades_venta", "precio_venta_s", "stock_final_pt", "mp_s_unidad", "mod_s_unidad", "cif_corte_s", "cif_armado_s", "gasto_admin_s", "gasto_ventas_s", "gasto_fin_s", "inversion_s", "depreciacion_s", "tasa_impuesto", "cobro_contado_pct", "pago_contado_pct"],
      "columnTypes": ["period", "units", "unitMoney", "units", "unitMoney", "unitMoney", "money", "money", "money", "money", "money", "money", "money", "fraction", "fraction", "fraction"],
      "uniqueColumn": "periodo",
      "periodCoverage": {"start": "2027-01", "end": "2027-12", "count": 12, "order": "ascending"}
    },
    "Historico": {
      "range": "A1:E13",
      "headers": ["periodo", "unidades_producidas", "energia_s", "costo_real_s", "ventas_reales_s"],
      "columnTypes": ["period", "units", "money", "money", "money"],
      "uniqueColumn": "periodo",
      "periodCoverage": {"start": "2026-01", "end": "2026-12", "count": 12, "order": "ascending"}
    },
    "Apertura": {
      "range": "A1:B9",
      "headers": ["clave", "valor"],
      "uniqueColumn": "clave",
      "rowTypesByKey": {"caja_s": "money", "activo_fijo_neto_s": "money", "cxc_s": "money", "cxp_s": "money", "deuda_s": "money", "patrimonio_s": "signedMoney", "stock_pt_unidades": "units", "stock_pt_s": "money"}
    },
    "Politicas": {
      "range": "A1:B4",
      "headers": ["clave", "valor"],
      "uniqueColumn": "clave",
      "rowTypesByKey": {"margen_minimo": "fraction", "alza_mp_max": "fraction", "cif_max_s": "money"}
    }
  }
}
```

## Cómo editar la base

Conserva los nombres de las cinco pestañas, su fila de encabezados y las claves. Cambia los valores de partida en las celdas amarillas, por ejemplo `Plan!E2` (materia prima por caja de enero). Usa `0` cuando corresponda, no dejes el valor vacío. Una tasa de 70 % se guarda como `0.70`, aunque Excel muestre `70.0%`. Mantén los doce meses en cada tabla y guarda una copia antes de importarla.

## Qué representa cada dato

- **Plan:** `stock_final_pt` es el objetivo de unidades terminadas; `mp_s_unidad` y `mod_s_unidad` son materia prima y mano de obra directa por caja producida. `cif_corte_s` y `cif_armado_s` son CIF mensuales desembolsables; no incluyen depreciación. `depreciacion_s` es la depreciación fabril fija del mes, se incorpora al CIF una vez y no se paga en efectivo. El piloto usa el importe dado de depreciación, no recalcula vidas útiles. `inversion_s` es capex del mes. `gasto_fin_s` no incluye amortización de capital. Los porcentajes de cobro y pago representan el efectivo del mismo mes, quedando el resto a un mes.
- **Historico:** el costo real sintético corresponde a producción e incluye la energía, que también se conserva como variable observable separada; no debe sumarse otra vez. Ventas reales son ingresos sintéticos, no cobros. La observación de energía no justifica por sí sola causalidad, pronóstico validado ni ahorros reales.
- **Apertura:** al 31/12/2026. Las 50 unidades en stock valen S/ 400. Activos S/ 13,900 (5,000 + 7,000 + 1,500 + 400) y pasivos más patrimonio S/ 13,900 (1,000 + 2,500 + 10,400).
- **Politicas:** umbrales editables para el margen mínimo, el alza máxima de MP y el tope de CIF. No representan límites legales.

## Control independiente del mes de enero

Con costo promedio ponderado de PT, se producen 1,050 cajas y se venden 1,000 por S/ 15,000. MP S/ 5,250 + MOD S/ 2,100 + CIF desembolsable S/ 2,000 + depreciación S/ 200 = S/ 9,550 de producción. Hay 1,100 cajas disponibles por S/ 9,950. PT final (100 cajas) S/ 904.55 y costo de ventas S/ 9,045.45. Utilidad antes del impuesto S/ 4,854.55.

Si se conserva precisión hasta el final, los resultados mostrados son impuesto S/ 1,456.36, utilidad neta S/ 3,398.18 y caja final S/ 4,193.64. Para asientos a céntimos, redondear la utilidad imponible antes del impuesto da S/ 1,456.37 e implica una caja de S/ 4,193.63. No mezclar ambas convenciones en una conciliación.

Cobros S/ 12,000 (incluye S/ 1,500 de CxC inicial); pagos de MP S/ 4,150 (incluye S/ 1,000 de CxP inicial). CxC de cierre S/ 4,500, CxP S/ 2,100, activo fijo neto S/ 8,800, deuda S/ 2,500. El total del balance, calculado antes de redondear la presentación o con asientos a céntimos, es S/ 18,398.18 en ambos lados.
