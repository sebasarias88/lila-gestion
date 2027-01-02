/*
 * User manual of Lila Gestión, used by the help assistant. It is the ONLY
 * source the assistant may use, so it must match the real screens: update it
 * whenever a screen or a button name changes.
 *
 * Each section lists the roles that can use it. The assistant only receives
 * the sections of the person's role, so a seller never gets instructions for
 * owner screens (and the prompt stays short, which keeps it inside the free tier).
 */

export type Role = 'owner' | 'seller' | 'accountant'

interface Section {
  title: string
  roles: Role[]
  body: string
}

/** Screens every signed-in person sees (Ventas, Caja y cierre, Clientes, Inventario, Gastos). */
const ALL: Role[] = ['owner', 'seller', 'accountant']
/** The counter: selling, quotes, web orders, transfers, counts. */
const STORE: Role[] = ['owner', 'seller']
/** The money side: purchases, suppliers, accounts, banks, taxes, accounting. */
const BOOKS: Role[] = ['owner', 'accountant']
const OWNER: Role[] = ['owner']

const SECTIONS: Section[] = [
  {
    title: 'Generalidades',
    roles: ALL,
    body: `
- Lila Gestión es el sistema de Lila Store (cosméticos) para vender, facturar electrónicamente con la DIAN, manejar el inventario, la caja, los fiados, los proveedores y la contabilidad de las dos sedes: **Armenia** y **Quimbaya**. Reemplaza a Alegra desde el 1 de enero de 2027.
- Roles: la **dueña** ve las dos sedes y todo el negocio (cambia de sede con el selector **Armenia / Quimbaya** de arriba). Las **vendedoras** solo ven su sede y las pantallas de la tienda. La **contadora** ve las pantallas de dinero, impuestos y contabilidad, pero no vende.
- El menú está a la izquierda (en celular se abre con el botón ☰ de arriba a la izquierda). Cada persona solo ve las pantallas de su rol.
- Para cambiar de usuario o salir: botón de la flecha arriba a la derecha.
- Sin internet el sistema SIGUE VENDIENDO: la venta, el inventario y la caja se guardan en el equipo, y la factura se envía sola a la DIAN cuando vuelve la conexión. Arriba se ve **En línea** o **Sin internet**.
- Nada de dinero se borra: las ventas se anulan o se devuelven con nota crédito, y todo queda en **Auditoría** con quién lo hizo.
- Los precios ya incluyen el IVA. El sistema calcula y separa el IVA solo, producto por producto.
- Las acciones delicadas (anular, devolver, descuentos altos, retiros de caja) piden el **PIN de la dueña**.
- Los documentos se ven con el número oficial de la DIAN (por ejemplo SETP990049750 en pruebas; en producción, el prefijo de la resolución de Lila). Debajo aparece **Ref. interna** (LG1, LG2…), que es solo el consecutivo del sistema.
- El botón **Ayuda** (este chat) explica cómo usar el sistema. La campana muestra las alertas que le llegan a la dueña por Telegram.`,
  },
  {
    title: 'Vender: hacer una venta',
    roles: STORE,
    body: `
Pantalla **Vender** (en el menú).
1. Escanea el código de barras con el lector, o escribe el nombre en la barra de búsqueda y presiona Enter. También puedes tocar la variante (tono, aroma, tamaño) en la tarjeta del producto. El número al lado de cada variante es lo que hay en tu sede; si está en amarillo no hay aquí, pero puede haber en la otra sede.
2. Arriba de la venta elige la lista de precios: **Detal** o **Distribuidor**. Puedes cambiarla en cualquier momento: la venta NO se borra, solo se recalculan los precios.
3. Elige el cliente. Por defecto es **Consumidor final**. Para un cliente nuevo usa el botón de la persona con + al lado. Si el cliente da cédula o NIT y correo, la factura sale a su nombre.
4. Ajusta cantidades con + y −, o escribe la cantidad. El botón de la caneca quita el producto.
5. Para cobrar envío: **Agregar fletes / domicilio**, escribe el valor y la observación.
- **Descuento**: debajo de cada producto de la venta está el botón **Descuento**. Elige el porcentaje. Cada vendedora puede dar hasta su límite (normalmente 5%); más que eso pide el **PIN de la dueña** y queda en auditoría.
- **Cambiar precio** (solo la dueña): toca el precio de un producto en la venta (tiene un lápiz), escribe el precio que le dejas al cliente (por ejemplo 2.000 menos) y Enter. Es solo para esa venta; el producto no cambia. En la factura sale "Precio cambiado (lista …)". La flechita **↺** lo devuelve al precio de lista. Reemplaza promociones y descuentos de esa línea.
- Los productos en promoción (por ejemplo, por vencimiento) ya salen con el precio rebajado y la etiqueta −%.
6. Toca **Cobrar**.
- Todas las ventas salen con **Factura electrónica**: a nombre del cliente si da sus datos, o a **Consumidor final** (CC 222222222222) si no. No se usa tiquete POS. Solo si la contadora lo autoriza, la dueña puede activar en Configuración la opción **Sin doc. electrónico** (comprobante interno que no va a la DIAN).`,
  },
  {
    title: 'Vender: cobrar, pagos mixtos y recargos',
    roles: STORE,
    body: `
En la ventana **Cobrar**:
1. Elige el **Medio de pago**: Efectivo, Nequi, Daviplata, Llave (Bre-B), Transferencia Bancolombia, Tarjeta débito, Tarjeta crédito, Addi, Sistecrédito, SumasPay, Fiado (crédito), **Saldo a favor del cliente** o **Consignación directa a proveedor** (el cliente le pagó directo a un proveedor de Lila; eliges cuál). Fiado y saldo a favor solo salen si elegiste un cliente.
2. Pago con varios medios: **Pago mixto: agregar otro medio** y reparte el valor entre ellos.
3. Recargos: SOLO en la lista **Distribuidor** se suma el recargo del medio de pago (Addi, Sistecrédito y tarjeta crédito). En la factura sale como **Recargo medio de pago**. En Detal no hay recargo.
4. Si pagan en efectivo, escribe el **Efectivo recibido** o toca un valor rápido; el sistema muestra el **Cambio**.
5. Toca **Confirmar**. Sale la factura **Aceptada por la DIAN** con su número oficial, el CUFE y el código QR; con efectivo el cajón se abre solo.
6. Después puedes **Imprimir ticket**, **Enviar por WhatsApp** (si el cliente tiene celular) o **Nueva venta**.
- **Saldo a favor del cliente**: es el dinero que le quedó a favor por una devolución (un cambio). Al elegirlo, el sistema pone todo el saldo disponible y lo que falta lo deja en efectivo, que puedes cambiar a otro medio. El saldo a favor NUNCA se descuenta solo de lo que el cliente debe a fiado: son cosas separadas.
- Nequi, Daviplata, Llave y transferencias quedan **por verificar** hasta que la dueña o la contadora confirmen en el banco que el dinero entró. Un pantallazo del cliente no es prueba.
- Ventas con Addi o Sistecrédito: quedan como cuenta por cobrar a la entidad. No entran a la caja ese día. A Addi o Sistecrédito no se les factura: la factura es para el cliente.
- Fiado: queda en la cuenta del cliente en **Clientes y fiados**.
- El correo con la factura lo manda Factus al cliente (solo en producción; en pruebas no se envían correos).`,
  },
  {
    title: 'Cotizaciones',
    roles: STORE,
    body: `
1. En **Vender**, agrega los productos y elige la lista de precios y el cliente.
2. Toca **Cotizar**, escribe el cliente y la vigencia (3, 8 o 15 días) y **Crear cotización**.
3. En la pantalla **Cotizaciones**: **Ver / PDF** muestra la cotización como la ve el cliente (con botón **Descargar PDF**), **WhatsApp** se la envía con el enlace, y **Pasar a venta** la carga en la caja con los mismos precios para cobrarla.
4. **Editar**: abre la cotización en **Vender** con sus productos, cantidades, lista de precios y cliente. Arriba sale el aviso "Editando la cotización COT-…". Agrega, quita o cambia lo que necesites y toca **Guardar cotización** → **Guardar cambios**. Queda con el mismo número (no se crea otra) y la vigencia se cuenta desde hoy; luego puedes volver a enviarla por **WhatsApp**. Para no guardar los cambios toca la **X** del aviso. Una cotización que ya pasó a venta no se puede editar.
- Una cotización vencida o ya convertida se marca como tal.`,
  },
  {
    title: 'Ventas: buscar y ver facturas',
    roles: ALL,
    body: `
Pantalla **Ventas**: todas las ventas con su documento DIAN, fecha, cliente, sede, medio de pago, total y estado.
- Busca por número oficial (ej. SETP990049750), por la referencia interna (LG1) o por el nombre del cliente.
- Con el ojo ves la factura y, debajo, sus notas crédito con su número oficial, el motivo, quién autorizó y cómo se devolvió el dinero.
- **Volver a imprimir una venta** (por ejemplo, el cliente dijo que no necesitaba factura y vuelve por ella): lo más rápido es en **Vender** → botón **Ventas recientes** → el ícono de la impresora de esa venta (imprime de una vez). También puedes buscarla aquí, toca **Imprimir** y luego **Imprimir tirilla**. Sale la misma factura o tiquete con su número, CUFE y QR. También está **PDF de la factura** (la factura electrónica de la DIAN, para enviarla) y **WhatsApp** si el cliente tiene celular.
- Estados: **Aceptada por la DIAN**, **Devolución parcial** (el valor devuelto sale en rojo debajo del total), **Anulada** (se devolvió todo), **Pendiente** (sin internet, se envía sola) o **Rechazada** (avisar a la dueña).`,
  },
  {
    title: 'Devoluciones y anulaciones (nota crédito)',
    roles: STORE,
    body: `
Una factura NUNCA se borra: se hace una nota crédito ante la DIAN. El sistema la hace por ti.
1. En **Ventas** toca **Hacer devolución** y escribe el número de la factura (con el prefijo, ej. SETP990049750) o escanea el QR de la factura con el lector. También puedes tocar **Devolver** en la fila de la venta.
2. Escribe cuántas unidades de cada producto se devuelven. Para anular toda la venta deja todos los productos con su cantidad completa. Al tocar un campo de cantidad se selecciona el número: escribe encima.
3. Escribe el **Motivo** (ej. producto defectuoso, cambio de tono).
4. En **¿Cómo se le devuelve el dinero?** elige:
   - **Efectivo de la caja**: sale de la caja de la sede y aparece en el cierre.
   - **Transferencia**: elige desde qué cuenta se le transfiere.
   - **Saldo a favor (cambio)**: no sale dinero; el valor le queda a favor al cliente para usarlo en otra compra con el medio **Saldo a favor del cliente**. Si la factura tiene cliente, el saldo queda para ese cliente; si fue a Consumidor final, eliges a quién.
   - **Descuenta del crédito**: si la venta fue a fiado, baja lo que el cliente debe.
   - **La entidad lo reversa**: si fue con Addi o Sistecrédito.
5. Toca **Generar nota crédito**. Pide el **PIN de la dueña**.
- Los productos vuelven al inventario, la nota queda **Aceptada por la DIAN** con su número oficial (ej. NC3062) y la dueña recibe la alerta.
- Si la venta fue **Sin documento electrónico**, se hace una **devolución interna** (DEV) que no va a la DIAN.`,
  },
  {
    title: 'Abrir el cajón sin venta',
    roles: STORE,
    body: `
En **Vender**, botón **Abrir cajón**, escribe el motivo (ej. cambio de billete). Queda registrado con la hora y la persona, y a la dueña le llega la alerta.`,
  },
  {
    title: 'Caja y cierre',
    roles: ALL,
    body: `
Pantalla **Caja y cierre**. Muestra el turno abierto de la sede: ventas por medio de pago, **Abonos de fiados** (con el nombre del cliente), **Gastos pagados con la caja**, veces que se abrió el cajón sin venta, **Recaudos de crédito recibidos** y el **Efectivo esperado** con su detalle (base de apertura + ventas en efectivo + abonos en efectivo + recaudos − gastos y fletes pagados con la caja − devoluciones en efectivo − retiros).
- **Recaudo de crédito**: cuando alguien viene a pagar en la tienda su cuota de Sistecrédito o Addi. Escribe la entidad, el nombre, la cédula y el valor. NO es una venta: es dinero que se le entrega a la entidad (se cruza en **Addi y Sistecrédito**).
- **Sacar dinero**: retiros o traslados de efectivo de la caja durante el turno (por ejemplo, llevar dinero al banco). Quedan en **Retiros y traslados** y se descuentan del esperado.
- **Cerrar caja**:
  1. Elige cómo contar: **Por billetes** (cuántos billetes hay de cada denominación y las monedas) o **Valor total** (escribes de una vez cuánto efectivo hay). Se recomienda contar por billetes.
  2. Mientras cuentas ves **Total contado**, **Debería haber** (tócalo para ver el detalle) y una barra: verde **La caja cuadra**, roja **Faltan** o amarilla **Sobran**. Si no cuadra, revisa antes de cerrar: billetes mal contados, un gasto o una devolución en efectivo, un pago que no era en efectivo.
  3. Toca **Siguiente**: la dueña escribe cuánto se lleva (retiro) y qué queda de base para el día siguiente. Retirar pide el PIN de la dueña.
  4. Toca **Cerrar caja**. Queda registrado si cuadró, sobró o faltó; la diferencia queda como ajuste y el resumen le llega a la dueña por Telegram. La caja siguiente abre sola con la base que quedó.
- **Abrir la caja / base del día**: la caja no se abre a mano, siempre está abierta. La base con la que arranca sale del cierre anterior (o de Configuración → Sedes el primer día). Si el efectivo que hay en el cajón al empezar no coincide, toca **Corregir base** en la tarjeta del turno, escribe lo contado y **Guardar base**. La vendedora puede hacerlo en su sede solo antes de la primera venta del turno; después solo la dueña. Queda en la auditoría.
- **Cierres anteriores**: historial con ventas, contado, esperado, retiro, base y diferencia. Toca una fila para ver el detalle.`,
  },
  {
    title: 'Clientes y fiados',
    roles: ALL,
    body: `
Pantalla **Clientes y fiados**.
- **Nuevo cliente**: nombre, tipo de documento (CC, CE, NIT, pasaporte; para NIT el sistema calcula el dígito de verificación), correo para la factura, celular, ciudad, dirección, tipo (Detal o Mayorista) y cada cuánto recordarle por WhatsApp si debe.
- La columna **Saldo fiado** muestra lo que el cliente debe. Si además tiene dinero a favor por una devolución, sale aparte en verde debajo ("$X a favor"). Lo que debe y lo que tiene a favor NUNCA se cruzan solos: la dueña decide.
- **Abonar**: registra un abono a un fiado. Elige el valor (o **Pagar todo**), cómo pagó y, si quieres, qué factura se paga primero (toca la factura). Opción **Le consignó directo a un proveedor**: cuando el cliente le pagó directamente a un proveedor de Lila. Al guardar sale el **Recibo de caja** (RC1, RC2…) con lo que debía, el abono, a qué facturas se aplicó y lo que queda debiendo: **Imprimir recibo** para entregárselo con firma.
- **Recordar**: abre WhatsApp con el mensaje del saldo pendiente para el cliente.
- **Estado de cuenta**: todas las facturas a crédito con lo abonado, lo pendiente y los días de cada una, los abonos y el saldo a favor si tiene. Filtro **Pendientes** / **Todas las facturas**. Botones **WhatsApp** (le manda el resumen) e **Imprimir o PDF** (hoja carta para entregarle).`,
  },
  {
    title: 'Inventario',
    roles: ALL,
    body: `
Pantalla **Inventario**: existencias de cada producto y variante en **Armenia** y **Quimbaya**, precios Detal y Distribuidor y vencimientos.
- Filtros: **Todas las marcas** (elige una marca, por ejemplo Trendy, y salen todos sus productos y variantes; la lista tiene buscador), **Todas las categorías**, stock por sede (**Con stock en Armenia**, **Con stock en Quimbaya**, **Sin stock en ninguna sede**) y **Todos**, **Bajo stock** (por debajo del mínimo), **Por vencer** (60 días o menos). Se combinan entre sí y con el buscador. **Limpiar filtros** los quita.
- **Duplicados**: muestra juntos los productos que comparten un código de barras o que tienen exactamente el mismo nombre, con la razón. Sirve para corregirlos: toca **Editar** y quita el código que sobra o une los productos.
- **Varios códigos de barras**: en **Editar**, cada variante (también la "Única" de un producto sin variaciones) tiene su cuadro de códigos: escanea o escribe un código y Enter para agregarlo, la **×** lo quita. Cualquiera de los códigos sirve para venderlo. Luego **Guardar**.
- **Eliminar producto** (solo la dueña): en **Editar**, abajo a la izquierda. Deja de salir en el inventario y la caja, sus códigos quedan libres y, si tenía unidades, salen del inventario como ajuste en el Kardex. Las ventas y reportes anteriores no cambian. Si es un duplicado con unidades, primero pásalas al producto bueno con Ajuste de inventario.
- **Eliminar varios productos** (solo la dueña): en **Inventario** marca la casilla de cada producto (o la casilla de arriba para elegir todos los de la lista, por ejemplo filtrando por marca) y toca **Eliminar N productos** abajo. Pide un motivo y muestra cuántas unidades salen del inventario.
- **+ código**: agrega otro código de barras a una variante (por ejemplo cuando el proveedor cambia el empaque). Un producto puede tener todos los códigos que necesite.
- **Etiquetas**: imprime etiquetas con el nombre, el precio y el código de barras de los productos de la lista.
- **Kardex**: todos los movimientos de esa variante (inventario inicial, ventas, compras, traslados, devoluciones, ajustes) con fecha, sede, documento, persona y saldo. Sirve para saber "para dónde se fueron" las unidades.`,
  },
  {
    title: 'Inventario: costos y promociones (dueña)',
    roles: OWNER,
    body: `
- La dueña ve el costo promedio, el margen de cada producto y el **Valor del inventario**.
- Promoción para lo que está por vencer: filtro **Por vencer**, botón **Poner en promoción**, elige el porcentaje y los días y **Activar promoción**. El descuento sale en la caja y en lilastore.com.co.`,
  },
  {
    title: 'Traslados entre sedes',
    roles: STORE,
    body: `
Pantalla **Traslados**.
1. Para enviar: **Enviar a (la otra sede)**, escanea cada producto que sale (cada escaneo suma 1) o búscalo por nombre, ajusta cantidades y toca **Enviar**. Queda **En camino** y el inventario ya sale de la sede que envía.
2. Para recibir: en la sede que recibe toca **Recibir** y escribe lo que llegó de cada producto. El conteo es ciego: no se ve cuánto se envió. Solo al recibir entra el inventario a esa sede.
3. Si llega todo queda **Recibido completo**. Si falta algo queda marcado en rojo con las unidades que faltan y a la dueña le llega la alerta.`,
  },
  {
    title: 'Pedidos web (lilastore.com.co)',
    roles: STORE,
    body: `
Pantalla **Pedidos web**: llegan solos los pedidos de la página, con la dirección, el correo y el tipo de entrega.
1. Elige arriba desde qué sede se despacha: **Armenia** o **Quimbaya**.
2. Si un producto del pedido sale en amarillo con **enlazar**, es porque el sistema no supo cuál producto del inventario es. Toca **enlazar**, búscalo y elígelo. El sistema lo recuerda para los próximos pedidos. Mientras haya productos sin enlazar no se puede facturar.
3. Si el pedido fue por transferencia y aún dice **Pago pendiente**, revisa que llegó el dinero y toca **Confirmar que pagó**. Los pagados con Wompi ya llegan como **Pagado**.
4. **Facturar y preparar**: emite la factura y descuenta el inventario de la sede que despacha.
5. Cuando sale el paquete: **Marcar despachado**.`,
  },
  {
    title: 'Ajuste de inventario',
    roles: ['owner'],
    body: `Pantalla **Ajuste de inventario** (menú Inventario, solo la dueña): para dejar el stock bien rápido, por ejemplo al organizar la tienda o cuando llega un pedido.
- Ajusta la sede elegida arriba (Armenia o Quimbaya).
- Busca por nombre, marca, categoría, precio o código de barras, o filtra con **Todas las marcas** y **Todas las categorías** (ej.: marca Trendy).
- **Dejar en (cantidad total)**: escribe cuántas unidades hay en total; lo que se deja vacío no cambia.
- **Sumar llegada**: escribe cuántas unidades llegaron y se suman a lo que hay. Si escaneas un código y das Enter, suma 1 cada vez.
- La columna **Queda** muestra cómo quedará (verde si sube, amarillo si baja). **Cambiados** muestra solo lo que tocaste.
- Abajo escribe el **Motivo** y toca **Guardar ajuste** (máximo 300 productos por vez). Queda en el Kardex como ajuste, en el historial de Conteos con número AJ- y en la auditoría.
- Lo escrito no se pierde si recargas la página. **Borrar** limpia todo.
- Si la mercancía llegó con factura del proveedor, regístrala en **Compras** (así queda el costo y el IVA) en vez de ajustarla aquí.`,
  },
  {
    title: 'Conteos de inventario',
    roles: STORE,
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
Pantalla **Gastos**, botón **Registrar gasto**: categoría, descripción, valor y desde dónde se pagó. Si se paga con la caja de la sede, se descuenta solo del cierre. Las vendedoras solo pueden registrar gastos pagados con la caja de su sede. La dueña y la contadora registran cualquier gasto (nómina, arriendo, servicios) pagado desde cualquier cuenta y ven los gastos por categoría.`,
  },
  {
    title: 'Panel (solo dueña)',
    roles: OWNER,
    body: `
Pantalla **Panel**: lo vendido hoy, ventas de los últimos 14 días por sede, **Ganancia bruta** (ventas sin IVA menos el costo de lo vendido), **Ganancia neta** (después de gastos), gráfica de ventas por día y sede, **IVA del periodo**, lo más vendido, lo que te consignan pronto Addi y Sistecrédito, productos por vencer, las **transferencias por verificar** y alertas recientes.`,
  },
  {
    title: 'Compras a proveedores',
    roles: BOOKS,
    body: `
Pantalla **Compras**. Cada factura del proveedor suma al inventario, recalcula el costo (con el flete incluido) y queda como deuda con el proveedor hasta que se paga.
- **Subir XML**: sube el archivo XML de la factura electrónica que manda el proveedor por correo. El sistema lee el proveedor, el número, los productos (los asocia por código de barras), cantidades, costos e IVA. Los que no reconoce piden **¿Cuál producto es?** para asociarlos o quitarlos.
- **Nueva compra**: para registrarla a mano. Elige el **Proveedor**, escribe el **Número de factura**, la sede (**Entra a la sede**) y agrega los productos (escanea, usa la cámara o busca por nombre) con cantidad, **Costo unit. sin IVA**, IVA y, si quieres, los nuevos precios detal y mayorista. Se ve el costo real y el margen.
- **Flete**: escribe el **Valor del flete** y quién lo cobró:
  - **Se pagó a la transportadora**: escribe la **Transportadora** y **¿De dónde salió el dinero?** (si fue de la caja de una sede, se descuenta en su cierre). Queda **Flete ya pagado**.
  - **Viene cobrado en la factura**: el proveedor lo suma a su factura y se le paga con ella.
  El flete se reparte entre las unidades de la compra y se suma a su costo.
- **Pago al proveedor**: **De contado** (eliges de qué cuenta, caja o tarjeta se pagó) o **A crédito** (queda por pagar con su fecha de vencimiento según los días de crédito del proveedor).
- Arriba se ven **Compras registradas**, **IVA descontable**, **Por pagar a proveedores** y **Fletes de compras**.
- **Ver una factura**: toca cualquier compra de la lista. Muestra cada producto con cantidad, costo sin IVA, IVA (% y valor), flete por unidad y costo real, los totales, los pagos que se le hicieron y las correcciones.
- **Corregir factura** (dueña o contadora): dentro de la factura. Se puede cambiar el número, la fecha de pago, el flete, y en cada producto la cantidad, el costo y el IVA (0%, 5% o 19%), o quitar una línea. Hay que escribir **¿Qué se corrigió?** (queda en la auditoría). El inventario cambia solo por la diferencia, el costo promedio se recalcula y el IVA descontable y la contabilidad se actualizan solos. Lo ya pagado sigue pagado; el total no puede quedar por debajo de lo pagado. La factura queda marcada **Corregida**.
- **Compras vs Proveedores**: en Compras se registran y revisan las facturas (qué entró al inventario y cuánto IVA). En Proveedores se ve la cuenta de cada proveedor: cuánto se le debe en total, qué está vencido y los pagos (comprobantes de egreso).`,
  },
  {
    title: 'Proveedores',
    roles: BOOKS,
    body: `
Pantalla **Proveedores**: cuánto se le debe a cada proveedor, qué facturas están pendientes o vencidas y los pagos hechos. Toca un proveedor para ver sus facturas y toca una factura (**Ver factura**) para abrir su detalle con productos, IVA y pagos, y corregirla si hace falta.
- **Nuevo proveedor**: nombre o razón social, NIT (sin dígito de verificación), días de crédito (0 = de contado), teléfono, correo, ciudad y cuenta para pagarle.
- **Registrar pago**: valor del pago, qué facturas paga (toca una para pagarla primero) y **¿De dónde salió el dinero?**: de una cuenta, caja o tarjeta, o **Un cliente le consignó directo** (el dinero nunca entra a las cuentas de Lila, pero baja lo que se le debe al proveedor). Si el cliente pagó así una venta, en **Cobrar** se usa el medio de pago **Consignación directa a proveedor**. Queda el comprobante de egreso.`,
  },
  {
    title: 'Cuentas y dinero',
    roles: BOOKS,
    body: `
Pantalla **Cuentas y dinero**: el saldo de cada caja, banco y billetera (**Dinero disponible**) y la deuda de las tarjetas de crédito.
- **Agregar cuenta o tarjeta**: crea una cuenta nueva. Después toca **Saldo inicial** para poner con cuánto empieza.
- **Trasladar dinero**: mover dinero entre cuentas (por ejemplo, consignar el efectivo de la caja en Bancolombia).
- **Retiro / aporte**: **Sale del negocio (retiro de la dueña)** o **Entra al negocio (aporte)**. Los retiros de las cajas de las sedes los hace la dueña.
- **Pagar tarjeta**: pagar al banco lo que se compró a proveedores con tarjeta de crédito.
- Cada movimiento queda con su número y en contabilidad.`,
  },
  {
    title: 'Addi y Sistecrédito',
    roles: BOOKS,
    body: `
Pantalla **Addi y Sistecrédito**. Cada venta con Addi, Sistecrédito o SumasPay queda en **Ventas por cobrar** con lo que van a consignar y cuándo; los pagos de cuotas que recibió la tienda quedan en **Recaudos por entregar**.
- Cuando llega la consignación: **Hacer cruce**, marca las ventas y los recaudos que incluye, revisa el **Resultado del cruce** (ventas menos comisión y menos recaudos) y elige a qué cuenta llegó. La comisión se registra sola como gasto. Queda en **Cruces hechos**.`,
  },
  {
    title: 'Bancos y transferencias',
    roles: BOOKS,
    body: `
Pantalla **Bancos y transferencias**.
- **Transferencias por verificar**: cada pago con Nequi, Daviplata, Llave o transferencia (de ventas y de abonos) aparece aquí hasta que alguien revise en el banco que sí entró. Toca **Sí entró** o **No entró** (con una nota). Lo que no entró queda marcado y la dueña recibe la alerta. Pestañas: **Por verificar**, **No recibidas** y **Verificadas**.
- **Conciliación con el extracto**: sube el extracto de Bancolombia. El sistema busca cada movimiento (consignaciones de Addi o Sistecrédito, transferencias de ventas, gastos). Lo que encuentra sale como **Sugerido**: toca **Conciliar** (si era una transferencia por verificar, queda verificada sola). Lo que no encuentra sale como **No encontrado** (por ejemplo una cuota de manejo): **Registrar como gasto**.`,
  },
  {
    title: 'Sugerido de compra (solo dueña)',
    roles: OWNER,
    body: `
Pantalla **Sugerido de compra**: qué pedir de cada marca según lo que se vendió los últimos 14 días en las dos sedes y el stock mínimo. Elige para cuántos días comprar (**15**, **30** o **45 días**); muestra cuántos días le alcanza a cada producto, cuánto pedir y lo que cuesta. Botón **Excel** para mandárselo al proveedor.`,
  },
  {
    title: 'Nómina electrónica',
    roles: BOOKS,
    body: `
Pantalla **Nómina electrónica**: los empleados con contrato (salario, auxilio de transporte, sede). Cada mes toca **Enviar nómina de (mes)**: se envía a la DIAN el documento de cada empleado y queda como gasto de nómina. Los valores de aportes y novedades los define la contadora. El envío a la DIAN se activa cuando se active el paquete de nómina con Factus.`,
  },
  {
    title: 'Reportes',
    roles: BOOKS,
    body: `
Pantalla **Reportes**: toca el botón del periodo (arriba a la derecha) y elige **7 días**, **14 días**, **Este mes**, **Mes anterior**, **Este año**, cualquiera de los últimos 24 meses o un **Rango de fechas** (desde y hasta → **Ver este rango**). Así se compara, por ejemplo, el mes pasado con este. Muestra ventas netas, costo de lo vendido, gastos, utilidad, el IVA del periodo, los fletes de compras, el ranking de **Vendedoras**, los **Mejores clientes** y los que **Dejaron de comprar** (con botón para escribirles por WhatsApp).
- **Cartera de clientes por edades**: lo que debe cada cliente hoy, repartido según los días de cada factura (0 a 30, 31 a 60, 61 a 90 y más de 90 días), con el saldo a favor aparte. **Descargar Excel**.
- Para la contadora: **Ventas con CUFE (Excel)**, **IVA por producto (Excel)** y **Gastos e IVA descontable (Excel)**. **Enviar a la contadora** se los manda por correo.`,
  },
  {
    title: 'Impuestos (IVA)',
    roles: BOOKS,
    body: `
Pantalla **Impuestos (IVA)** (menú Dinero). Toca el botón del periodo y elige **Este mes**, **Mes anterior**, **Bimestre actual/anterior**, **Cuatrimestre actual/anterior**, cualquier mes o un **Rango de fechas**, según cómo declare la contadora.
- **IVA generado**: sale de las ventas (menos las devoluciones con nota crédito). Se ve por tarifa (19%, 5%, 0%) y por tipo de documento.
- **IVA descontable**: sale de las compras de mercancía, los gastos con factura y el IVA de las comisiones de Addi y Sistecrédito. Muestra el proveedor, el NIT y el documento.
- **Saldo estimado a pagar** = generado − descontable (antes de retenciones; el valor final lo define la contadora).
- **Libro de ventas** e **IVA descontable** se descargan con el botón **Excel**.`,
  },
  {
    title: 'Contabilidad',
    roles: BOOKS,
    body: `
Pantalla **Contabilidad** (menú Dinero). Cada venta, nota crédito, compra (con su flete), pago a proveedor, gasto, abono de fiado, consignación de Addi/Sistecrédito, recaudo, traslado entre cuentas y retiro crea solo su asiento contable con cuentas del PUC (partida doble). Periodo (botón arriba): **Este mes**, **Mes anterior**, **Este año**, **Todo**, cualquier mes o un **Rango de fechas**; el balance general se calcula hasta el final del periodo elegido. Pestañas:
- **Libro diario**: todos los asientos con cuenta, tercero, débito y crédito.
- **Balance de prueba**: saldo de cada cuenta; tocar una cuenta abre su auxiliar.
- **Auxiliar por cuenta**: elige la cuenta y ve cada movimiento con saldo acumulado.
- **Estados financieros**: estado de resultados del periodo y balance general a hoy.
- **Plan de cuentas**: la contadora cambia cualquier código para que coincida con su plan; **Guardar cambios** recalcula todo, **Restaurar sugerido** vuelve al PUC inicial.
- **Paquete para la contadora**: elige el mes y **Descargar Excel**: un Excel con todo el mes (ventas, notas crédito, compras con fletes, pagos a proveedores, gastos, movimientos de cada cuenta, cierres de caja, fiados, Addi y Sistecrédito).
Depreciaciones, provisiones, retenciones y cierres los registra la contadora.`,
  },
  {
    title: 'Configuración (solo dueña)',
    roles: OWNER,
    body: `
Pantalla **Configuración**, pestañas:
- **Medios de pago**: con **Editar** cambias el recargo en lista Distribuidor, la comisión que cobra la entidad (y si lleva IVA), los días que tarda en pagar y a qué cuenta entra el dinero.
- **Cuentas**: Bancolombia, Nequi, Daviplata, cajas.
- **Usuarios y PIN**: **Nuevo usuario**, rol (dueña, vendedora o contadora), sede, descuento máximo sin PIN, cambiar PIN y bloquear a alguien que ya no trabaja.
- **Sedes**: dirección, teléfono y base de caja.
- **Facturación DIAN**: datos de la empresa (razón social, NIT, régimen), resolución y prefijo. En el recuadro **Factus** se ve si está conectado; **Traer rangos de numeración de Factus** trae las numeraciones autorizadas: elige el rango de **facturas** y el de **notas crédito** y toca **Guardar rangos**. Cuando la contadora asocie la resolución real de Lila a Factus, se vuelve aquí y se elige el rango nuevo.
- **Notificaciones**: conectar el Telegram de la dueña.`,
  },
  {
    title: 'Alertas por Telegram (solo dueña)',
    roles: OWNER,
    body: `
La campana de arriba muestra las alertas tal como llegan al Telegram de la dueña: cajón abierto sin venta, devoluciones y anulaciones, descuentos con PIN, cierres de caja con diferencia, traslados y conteos con faltantes, transferencias que no entraron, facturas rechazadas por la DIAN y pedidos web nuevos. **Enviar ahora el resumen del día** manda el resumen. Para que llegue al celular: **Configuración** → **Notificaciones** → conectar el bot.`,
  },
  {
    title: 'Traer los datos de Alegra (solo dueña)',
    roles: OWNER,
    body: `
Pantalla **Traer datos de Alegra**. Se usa una sola vez, para empezar con los productos y el stock de Alegra.
1. Productos: en Alegra, **Inventario → Ítems de venta → ⋮ → Exportar listado → Excel**. Sube ese Excel y toca **Revisar antes de importar**: muestra las variantes agrupadas, los precios con IVA y lo que hay que revisar. Luego **Importar todo**.
2. Stock: en **Cantidades de inventario** sube los reportes de inventario por bodega de Alegra y a cada archivo dile a qué sede va (**Va a Armenia** / **Va a Quimbaya**). Deja **Actualizar costo** marcado. Toca **Revisar antes de cargar** y luego **Cargar inventario**.`,
  },
  {
    title: 'Auditoría',
    roles: BOOKS,
    body: `
Pantalla **Auditoría**: todo lo que pasa en el sistema con quién, qué, cuándo y en qué sede. Nadie lo puede borrar. **Solo alertas** muestra lo amarillo y rojo (cajón abierto sin venta, anulaciones, cierres con diferencia, traslados incompletos, facturas rechazadas).`,
  },
  {
    title: 'Facturación electrónica y DIAN',
    roles: ALL,
    body: `
- El proveedor tecnológico es **Factus**. Cada venta se envía a la DIAN por Factus y vuelve con el número oficial, el CUFE y el código QR, que salen en la factura.
- Toda venta sale con **Factura electrónica**: con los datos del cliente o a **Consumidor final** (CC 222222222222). No se usa tiquete POS.
- Las devoluciones y anulaciones son **notas crédito** electrónicas, también por Factus, que referencian la factura.
- Sin internet la factura queda **Pendiente** y se envía sola al volver la conexión. Si una sale **Rechazada**, avisa a la dueña: el motivo queda en la venta.
- Hasta el 31 de diciembre de 2026 el sistema está en **pruebas** (numeración SETP de Factus): esas facturas no son reales. Desde el 1 de enero de 2027 se usa la resolución real de Lila.`,
  },
]

export function manualFor(role: Role): string {
  return SECTIONS.filter(s => s.roles.includes(role))
    .map(s => `## ${s.title}\n${s.body.trim()}`)
    .join('\n\n')
}
