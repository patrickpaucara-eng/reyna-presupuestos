# Empaquetado Windows del piloto REYNA

El repositorio piloto debe contener `dist/Presupuestos.html`, un HTML autónomo, en
UTF-8, con CSS/JS/datos de demostración incluidos y sin dependencias externas.
No incorporar bases reales, credenciales, exportaciones históricas ni documentación
privada en un repositorio público. El lanzador no descarga nada.

## Compilar y probar

En Windows 10/11 con .NET Framework 4.x y PowerShell:

```powershell
& .\windows\build.ps1
```

El mismo comando corre en GitHub Actions (`windows-2022`) cuando cambian el HTML,
el lanzador o el workflow. El runner compila con el C# incluido en Windows,
inicia **el binario exacto** y compara SHA-256 de los bytes incrustados, extraídos y
reemplazados contra los bytes del HTML original. Otro lanzamiento debe rechazar
un hash alterado. La carga de artefactos no se ejecuta si la prueba falla.

De un run verde (correspondiente al mismo commit), descargar el artefacto
`REYNA-Presupuestos-Windows-<commit>` en Actions. Contiene exclusivamente:

- `ReynaPresupuestos.exe`
- `Presupuestos.html`
- `SHA256SUMS.txt`
- `WINDOWS_SMOKE.txt`

El workflow **no crea Releases ni publica automáticamente**. Para compartir sin
iniciar sesión de GitHub, crear un Release solo tras confirmar el run exacto
y publicar exclusivamente estos cuatro archivos. Un resumen de entrega debe
citar el commit, run y SHA-256; no basarse en el nombre del artefacto.

## Uso y límites

Con doble clic, el EXE extrae el HTML a
`%LOCALAPPDATA%\REYNA.Presupuestos.Piloto\Presupuestos.html` y lo abre mediante
la asociación de archivos HTML de Windows. No requiere permisos de administrador.
El HTML local se conserva: borrarlo al salir del lanzador rompería una recarga en
el navegador. No se conserva una copia por cada ejecución: el HTML se sustituye
de forma atómica si cambia y cada escritura limpia su temporal en condiciones
normales. El ZIP, el EXE y el HTML pueden mantenerse en Descargas o trasladarse.

- Si se prefiere no ejecutar binarios, abrir directamente **Presupuestos.html**
  en Edge, Chrome o Firefox. El EXE no está firmado; Windows puede mostrar una
  advertencia. No deshabilitar protecciones para abrirlo.
- La autoprueba no prueba la interfaz en un navegador ni la lógica de negocio.
  Antes de entregar, probar doble clic en Windows, desconectar la red, abrir el
  caso sintético, calcular, comprobar saldo, guardar/exportar y reabrir.
  Si el navegador guarda borradores por ruta, no suponer que se comparten entre
  la copia descargada y la que abre el EXE; respaldar con la exportación de la app.
- Para limpiar, cerrar el navegador y borrar manualmente solo la carpeta
  `%LOCALAPPDATA%\REYNA.Presupuestos.Piloto`. Antes, exportar cualquier trabajo
  pendiente. No hay instalaciones, servicios ni tareas programadas del EXE.
