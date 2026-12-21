/*
 * User manual of Lila Gestión, used by the help assistant. It is the ONLY
 * source the assistant may use, so it must match the real screens: update it
 * whenever a screen or a button name changes.
 *
 * Each section lists the roles that can use it. The assistant only receives
 * the sections of the person's role, so a seller never gets instructions for
 * owner screens (and the prompt stays short, which keeps it inside the free tier).
 */

export type Role = 'owner' | 'seller'

interface Section {
  title: string
  roles: Role[]
  body: string
}

const ALL: Role[] = ['owner', 'seller']
const OWNER: Role[] = ['owner']

const SECTIONS: Section[] = [
  {
    title: 'Generalidades',
    roles: ALL,
    body: `
- Lila Gestión es el sistema de Lila Store (cosméticos) para vender, facturar electrónicamente, manejar el inventario, la caja, los fiados y los traslados entre las dos sedes: **Armenia** y **Quimbaya**.
- Roles: la **dueña** ve las dos sedes y todo el negocio (cambia de sede con el selector **Armenia / Quimbaya** de arriba). Las **vendedoras** solo ven su sede.
- El menú está a la izquierda (en celular se abre con el botón ☰ de arriba a la izquierda). Cada persona solo ve las pantallas de su rol.
- Para cambiar de usuario o salir: botón de la flecha arriba a la derecha.
- Sin internet el sistema SIGUE VENDIENDO: la venta, el inventario y la caja se guardan en el equipo, y el tiquete o la factura se envía solo a la DIAN cuando vuelve la conexión. Arriba se ve **En línea** o **Sin internet**. En el demo ese botón simula que se cae el internet.
- Nada de dinero se borra: las ventas se anulan o se devuelven con nota crédito, y todo queda en auditoría con quién lo hizo.
- Los precios ya incluyen el IVA. El sistema calcula y separa el IVA solo, producto por producto.
- Las acciones delicadas (anular, devolver, ajustes grandes) piden el **PIN de la dueña**.
- El botón **Ayuda** (este chat) explica cómo usar el sistema. La campana muestra las alertas que le llegan a la dueña por Telegram.`,
  },
  {
    title: 'Vender: hacer una venta',
    roles: ALL,
    body: `
Pantalla **Vender** (en el menú).
1. Escanea el código de barras con el lector, o escribe el nombre en la barra de búsqueda y presiona Enter. También puedes tocar la variante (tono, aroma, tamaño) en la tarjeta del producto. El número al lado de cada variante es lo que hay en tu sede; si está en amarillo no hay aquí, pero puede haber en la otra sede.
2. Arriba de la venta elige la lista de precios: **Detal** o **Distribuidor**. Puedes cambiarla en cualquier momento: la venta NO se borra, solo se recalculan los precios.
3. Elige el cliente. Por defecto es **Consumidor final**. Para un cliente nuevo usa el botón de la persona con + al lado.
4. Ajusta cantidades con + y −, o escribe la cantidad. El botón de la caneca quita el producto.
5. Para cobrar envío: **Agregar fletes / domicilio**, escribe el valor y la observación.
- **Descuento**: debajo de cada producto de la venta está el botón **Descuento**. Elige el porcentaje. Cada vendedora puede dar hasta su límite (normalmente 5%); más que eso pide el **PIN de la dueña** y queda en auditoría.
- Los productos en promoción (por ejemplo, por vencimiento) ya salen con el precio rebajado y la etiqueta −%.
6. Elige el documento. **Factura electrónica** siempre está (con los datos del cliente o a **Consumidor final** si no los da). Si la dueña lo activó en Configuración también aparecen **Tiquete POS electrónico** y **Sin doc. electrónico** (comprobante interno que no se envía a la DIAN pero cuenta en caja, inventario, contabilidad e IVA).
7. Toca **Cobrar**.`,
  },
  {
    title: 'Vender: cobrar, pagos mixtos y recargos',
    roles: ALL,
    body: `
En la ventana **Cobrar**:
1. Elige el **Medio de pago**: Efectivo, Nequi, Daviplata, Llave (Bre-B), Transferencia Bancolombia, Tarjeta débito, Tarjeta crédito, Addi, Sistecrédito, SumasPay o Fiado (crédito, solo con un cliente elegido).
2. Pago con varios medios: **Pago mixto: agregar otro medio** y reparte el valor entre ellos.
3. Recargos: SOLO en la lista **Distribuidor** se suma el recargo del medio de pago: Addi 6,5%, Sistecrédito 3,5% y Tarjeta crédito 5%. En Detal no hay recargo.
4. Si pagan en efectivo, escribe el **Efectivo recibido** o toca un valor rápido; el sistema muestra el **Cambio**.
5. Toca **Confirmar**. Sale el tiquete o la factura aceptada por la DIAN; con efectivo el cajón se abre solo.
6. Después puedes **Imprimir ticket**, **Enviar por WhatsApp** (si el cliente tiene celular) o **Nueva venta**.
- Ventas con Addi o Sistecrédito: quedan como cuenta por cobrar a la entidad (como antes se hacía con un cliente llamado "Addi" o "Sistecrédito", pero automático). No entran a la caja ese día. A Addi o Sistecrédito no se les factura: la factura o el tiquete es para el cliente.
- Fiado: queda en la cuenta del cliente en **Clientes y fiados**.`,
  },
  {
    title: 'Cotizaciones',
    roles: ALL,
    body: `
1. En **Vender**, agrega los productos y elige la lista de precios y el cliente.
2. Toca **Cotizar**, escribe el cliente y la vigencia (3, 8 o 15 días) y **Crear cotización**.
3. En la pantalla **Cotizaciones**: **Ver / PDF** muestra la cotización como la ve el cliente (con botón **Descargar PDF**), **WhatsApp** se la envía con el enlace, y **Pasar a venta** la carga en la caja con los mismos precios para cobrarla.
- Una cotización vencida o ya convertida se marca como tal.`,
  },
  {
    title: 'Anular o devolver una venta',
    roles: ALL,
    body: `
Una factura o tiquete electrónico NUNCA se borra: se hace una nota crédito ante la DIAN. El sistema la hace por ti.
1. Ve a **Ventas** y busca la venta por número o cliente.
2. Toca **Devolver**.
3. Escribe cuántas unidades de cada producto se devuelven (todo = anulación completa) y el **Motivo**.
4. Toca **Generar nota crédito**. Pide el **PIN de la dueña**.
- El producto vuelve al inventario, la caja se ajusta y queda en auditoría. La dueña recibe la alerta.
- Con el ojo ves el tiquete y las notas crédito de la venta.`,
  },
  {
    title: 'Abrir el cajón sin venta',
    roles: ALL,
    body: `
En **Vender**, botón **Abrir cajón**, escribe el motivo (ej. cambio de billete). Queda registrado con la hora y la persona, y a la dueña le llega la alerta.`,
  },
  {
    title: 'Caja y cierre',
    roles: ALL,
    body: `
Pantalla **Caja y cierre**. Muestra el turno abierto de la sede: ventas por medio de pago, **Abonos de fiados** (con el nombre del cliente), **Gastos pagados con la caja**, veces que se abrió el cajón sin venta y **Recaudos de crédito recibidos**.
- **Registrar recaudo de crédito**: cuando alguien viene a pagar en la tienda su cuota de Sistecrédito o Addi. Escribe la entidad, el nombre, la cédula y el valor. NO es una venta (así nunca queda la venta doble): es dinero que se le entrega a la entidad. En la tarde se cruza con el reporte del sistema de crédito.
- **Cerrar caja**: cuenta los billetes por denominación y las monedas y toca **Cerrar con $...**. Mientras cuentas ves cuánto debería haber y si sobra o falta, para revisar antes de cerrar. Al cerrar queda registrado si cuadró, sobró o faltó, y el resumen le llega a la dueña por Telegram.
- **Cierres anteriores**: historial con las diferencias.`,
  },
  {
    title: 'Caja: lo que solo ve la dueña',
    roles: OWNER,
    body: `
- En **Caja y cierre** se ve la base de apertura y el **Efectivo esperado** del turno.
- **Cruzar y marcar entregados**: después de revisar el reporte del sistema de crédito y entregar el dinero, marca los recaudos como entregados.`,
  },
  {
    title: 'Clientes y fiados',
    roles: ALL,
    body: `
Pantalla **Clientes y fiados**.
- **Nuevo cliente**: nombre, tipo de documento (para NIT el sistema calcula el dígito de verificación), correo para la factura, celular, ciudad, dirección, tipo (Detal o Mayorista) y cada cuánto recordarle por WhatsApp si debe.
- **Abonar**: registra un abono a un fiado, el valor y cómo pagó. Aparece en el cierre de caja.
- **Recordar**: abre WhatsApp con el mensaje del saldo pendiente para el cliente.
- **Estado de cuenta**: todos los fiados y abonos con el saldo.`,
  },
  {
    title: 'Inventario',
    roles: ALL,
    body: `
Pantalla **Inventario**: existencias de cada producto y variante en **Armenia** y **Quimbaya**, precios Detal y Distribuidor y vencimientos.
- Filtros: **Todos**, **Bajo stock** (por debajo del mínimo) y **Por vencer** (60 días o menos).
- **+ código**: agrega otro código de barras a una variante (por ejemplo cuando el proveedor cambia el empaque). Escanéalo o escríbelo y **Agregar**. Un producto puede tener todos los códigos que necesite.
- **Etiquetas**: imprime etiquetas con el nombre, el precio y el código de barras de los productos de la lista.
- **Kardex**: todos los movimientos de esa variante (ventas, compras, traslados, devoluciones, ajustes) con fecha, sede, documento, persona y saldo. Sirve para saber "para dónde se fueron" las unidades.`,
  },
  {
    title: 'Inventario: lo que solo ve la dueña',
    roles: OWNER,
    body: `
- La dueña ve el costo promedio, el margen de cada producto y el **Valor del inventario**.
- Promoción para lo que está por vencer: filtro **Por vencer**, botón **Poner en promoción**, elige el porcentaje y los días y **Activar promoción**. El descuento sale en la caja y en lilastore.com.co.`,
  },
  {
    title: 'Traslados entre sedes',
    roles: ALL,
    body: `
Pantalla **Traslados**.
1. Para enviar: **Enviar a (la otra sede)**, escanea cada producto que sale (cada escaneo suma 1) o búscalo por nombre, ajusta cantidades y toca **Enviar**. Queda **En camino**.
2. Para recibir: en la sede que recibe toca **Recibir** y escribe lo que llegó de cada producto. El conteo es ciego: no se ve cuánto se envió.
3. Si llega todo queda **Recibido completo**. Si falta algo queda **Llegaron X unidades menos**, en rojo, y a la dueña le llega la alerta.`,
  },
  {
    title: 'Pedidos web (lilastore.com.co)',
    roles: ALL,
    body: `
Pantalla **Pedidos web**: llegan solos los pedidos de la página.
1. Elige arriba desde qué sede se despacha: **Armenia** o **Quimbaya**.
2. Si el pedido fue por transferencia y aún dice **Pago pendiente**, revisa que llegó el dinero y toca **Confirmar que pagó**. Los pagados con Wompi ya llegan como **Pagado**.
3. **Facturar y preparar**: emite la factura (si el cliente la pidió) o el tiquete POS, y descuenta el inventario de la sede que despacha.
4. Cuando sale el paquete: **Marcar despachado**.`,
  },
  {
    title: 'Conteos de inventario',
    roles: ALL,
    body: `
Pantalla **Conteos**. La dueña crea conteos sorpresa de una categoría o de todo el inventario de una sede.
1. Cuando aparece un conteo **Por contar** en tu sede, toca **Contar**.
2. Escanea cada unidad (cada escaneo suma 1) o escribe la cantidad de cada producto. No se muestra cuánto debería haber: cuenta lo que ves.
3. Toca **Terminar conteo**. Queda **Por aprobar**.
4. La dueña lo revisa con **Revisar**: ve las diferencias y, con su PIN, **Aprobar y ajustar**. Cada ajuste queda en el Kardex.`,
  },
  {
    title: 'Gastos',
    roles: ALL,
    body: `
Pantalla **Gastos**, botón **Registrar gasto**: categoría, descripción, valor y desde dónde se pagó. Si se paga con la caja de la sede, se descuenta solo del cierre. Las vendedoras solo pueden registrar gastos pagados con la caja de su sede.`,
  },
  {
    title: 'Gastos: lo que solo ve la dueña',
    roles: OWNER,
    body: `
- La dueña registra nómina, arriendo y cualquier gasto, pagado desde cualquier cuenta (Bancolombia, Nequi, Daviplata o las cajas), y ve los gastos por categoría.`,
  },
  {
    title: 'Panel (solo dueña)',
    roles: OWNER,
    body: `
Pantalla **Panel**: lo vendido hoy, ventas de los últimos 14 días por sede, **Ganancia bruta** (ventas sin IVA menos el costo de lo vendido), **Ganancia neta** (después de gastos), gráfica de ventas por día y sede, **IVA del periodo** (IVA de las ventas menos el IVA descontable de compras y comisiones = IVA a pagar estimado), lo más vendido, lo que te consignan pronto Addi y Sistecrédito, productos por vencer y alertas recientes.`,
  },
  {
    title: 'Compras a proveedores (solo dueña)',
    roles: OWNER,
    body: `
Pantalla **Compras**.
1. **Subir XML**: sube el archivo XML de la factura electrónica que manda el proveedor por correo. (En el demo: **Probar con un XML de ejemplo**.)
2. El sistema lee el proveedor, la factura, los productos (los asocia por código de barras), cantidades, costos e IVA. Los que no reconoce salen como **Producto nuevo: asociar**.
3. Elige a qué sede entra y toca **Ingresar al inventario**. Se actualiza el inventario, el costo promedio y el IVA descontable.`,
  },
  {
    title: 'Addi y Sistecrédito (solo dueña)',
    roles: OWNER,
    body: `
Pantalla **Addi y Sistecrédito**. Cada venta con Addi o Sistecrédito queda aquí con lo que te van a consignar y cuándo:
- Addi: comisión 6,5% más IVA, paga exactamente 1 mes después de cada venta.
- Sistecrédito: comisión 3,5%, paga más o menos a los 45 días.
- SumasPay no cobra comisión.
Cuando llega la consignación al banco: en **Por recibir** marca las ventas que te pagaron y toca **Marcar consignación recibida**. La comisión se registra sola como gasto. En **Recibidos** está el historial.`,
  },
  {
    title: 'Sugerido de compra (solo dueña)',
    roles: OWNER,
    body: `
Pantalla **Sugerido de compra**: qué pedir de cada marca según lo que se vendió los últimos 14 días en las dos sedes y el stock mínimo. Elige para cuántos días comprar (**15**, **30** o **45 días**); muestra cuántos días le alcanza a cada producto, cuánto pedir y lo que cuesta. Botón **Excel** para mandárselo al proveedor.`,
  },
  {
    title: 'Bancos y conciliación (solo dueña)',
    roles: OWNER,
    body: `
Pantalla **Bancos**: se sube el extracto de Bancolombia (**Subir extracto**) y el sistema busca cada movimiento: consignaciones de Addi o Sistecrédito, transferencias de ventas y gastos. Lo que encuentra sale como **Sugerido**: toca **Conciliar**. Lo que no encuentra sale como **No encontrado** (por ejemplo una cuota de manejo): **Registrar como gasto**.`,
  },
  {
    title: 'Nómina electrónica (solo dueña)',
    roles: OWNER,
    body: `
Pantalla **Nómina electrónica**: los empleados con contrato (salario, auxilio de transporte, sede). Cada mes toca **Enviar nómina de (mes)**: se envía a la DIAN el documento de cada empleado y queda como gasto de nómina. Los valores de aportes y novedades los define la contadora.`,
  },
  {
    title: 'Reportes (solo dueña)',
    roles: OWNER,
    body: `
Pantalla **Reportes**: elige **7 días**, **14 días** o **Este mes**. Muestra ventas netas, costo, gastos, utilidad, el IVA del periodo, el ranking de **Vendedoras**, los **Mejores clientes** y los que **Dejaron de comprar** (con botón para escribirles por WhatsApp).
Para la contadora: **Ventas con CUFE**, **IVA por producto** y **Gastos e IVA descontable** se descargan en Excel. **Enviar a la contadora** se los manda por correo.`,
  },
  {
    title: 'Impuestos (solo dueña)',
    roles: OWNER,
    body: `
Pantalla **Impuestos (IVA)** (menú Dinero). Elige **Mes**, **Bimestre** o **Cuatrimestre** según cómo declare la contadora.
- **IVA generado**: sale de las ventas (menos las devoluciones con nota crédito). Se ve por tarifa (19%, 5%, 0%) y por tipo de documento. Las ventas sin documento electrónico también suman.
- **IVA descontable**: sale de las compras de mercancía (XML del proveedor), los gastos con factura y el IVA de las comisiones de Addi y Sistecrédito. Muestra el proveedor, el NIT y el documento.
- **Saldo estimado a pagar** = generado − descontable (antes de retenciones; el valor final lo define la contadora).
- **Libro de ventas** e **IVA descontable** se descargan en Excel con el botón **Excel**.`,
  },
  {
    title: 'Contabilidad (solo dueña y contadora)',
    roles: OWNER,
    body: `
Pantalla **Contabilidad** (menú Dinero). Cada venta, compra, gasto, abono de fiado, consignación de Addi/Sistecrédito y recaudo crea solo su asiento contable con cuentas del PUC (partida doble). Periodo: **Mes**, **Año** o **Todo**. Pestañas:
- **Libro diario**: todos los asientos con cuenta, tercero, débito y crédito.
- **Balance de prueba**: saldo de cada cuenta; tocar una cuenta abre su auxiliar.
- **Auxiliar por cuenta**: elige la cuenta y ve cada movimiento con saldo acumulado.
- **Estados financieros**: estado de resultados del periodo y balance general a hoy.
- **Plan de cuentas**: la contadora cambia cualquier código para que coincida con su plan; **Guardar cambios** recalcula todo, **Restaurar sugerido** vuelve al PUC inicial.
Todo se exporta a Excel. Depreciaciones, provisiones, retenciones y cierres los registra la contadora.`,
  },
  {
    title: 'Configuración (solo dueña)',
    roles: OWNER,
    body: `
Pantalla **Configuración**, pestañas:
- **Medios de pago**: con **Editar** cambias el recargo en lista Distribuidor, la comisión que cobra la entidad (y si lleva IVA), los días que tarda en pagar y a qué cuenta entra el dinero.
- **Cuentas**: Bancolombia, Nequi, Daviplata, cajas. **Crear cuenta** para agregar otra.
- **Usuarios y PIN**: **Nuevo usuario**, rol, sede, descuento máximo sin PIN, cambiar PIN y bloquear a alguien que ya no trabaja.
- **Sedes**: dirección, teléfono y base de caja.
- **Facturación DIAN**: proveedor, resolución, rango y prefijos. Interruptores para mostrar u ocultar en Vender el **Tiquete POS electrónico** y la **Venta sin documento electrónico** (esta última se activa solo si la contadora lo autoriza).
- **Notificaciones**: conectar el Telegram de la dueña.`,
  },
  {
    title: 'Alertas por Telegram (solo dueña)',
    roles: OWNER,
    body: `
La campana de arriba muestra las alertas tal como llegan al Telegram de la dueña: cajón abierto sin venta, devoluciones y anulaciones, descuentos con PIN, cierres de caja, traslados y conteos con faltantes, pedidos web nuevos. **Enviar ahora el resumen del día** manda el resumen (ventas por sede y medio de pago, abonos, gastos, devoluciones y lo que consignan Addi y Sistecrédito). Para que llegue al celular: **Configuración** → **Notificaciones** → conectar el bot.`,
  },
  {
    title: 'Traer los datos de Alegra (solo dueña)',
    roles: OWNER,
    body: `
Pantalla **Traer datos de Alegra**: se suben los archivos exportados de Alegra (ítems, contactos, cuentas por cobrar) o se usan los datos de la cuenta. Antes de importar muestra la revisión: variantes agrupadas, precios convertidos a precio con IVA, productos sin IVA o sin código de barras para revisar, y los saldos de fiados y proveedores. Luego **Importar todo**.`,
  },
  {
    title: 'Auditoría (solo dueña)',
    roles: OWNER,
    body: `
Pantalla **Auditoría**: todo lo que pasa en el sistema con quién, qué, cuándo y en qué sede. Nadie lo puede borrar. **Solo alertas** muestra lo amarillo y rojo (cajón abierto sin venta, anulaciones, cierres con diferencia, traslados incompletos), que también llega por Telegram.`,
  },
  {
    title: 'Facturación electrónica y DIAN',
    roles: ALL,
    body: `
- Cada venta sale con documento electrónico: **Tiquete POS electrónico** para quien no pide factura (consumidor final) o **Factura electrónica** con los datos del cliente.
- El documento se envía a la DIAN a través del proveedor tecnológico y vuelve con el CUFE y el código QR, que salen en el tiquete.
- Sin internet queda **Pendiente** y se envía solo al volver la conexión. En **Ventas** se ve el aviso de documentos pendientes.
- Para corregir una venta ya emitida se usa **Devolver** (nota crédito). Nunca se borra.`,
  },
]

export function manualFor(role: Role): string {
  return SECTIONS.filter(s => s.roles.includes(role))
    .map(s => `## ${s.title}\n${s.body.trim()}`)
    .join('\n\n')
}
