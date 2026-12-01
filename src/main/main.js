const { app, BrowserWindow } = require("electron");
const http = require("http");
const path = require("path");
const isDev = !app.isPackaged;

app.setName("BeYou");

const { initDatabase } = require("./database/initDatabase");
const { getDb } = require("./database/db");
const { procesarVencimientos } = require("./database/repositories/apartadoInventario.repository");
const { clearSessionUser } = require("./shared/authSession");

// ── Importar todos los handlers IPC ───────────────
const { registerAuthIpc } = require("./ipc/auth.ipc");
const { registerCategoriasIpc } = require("./ipc/categorias.ipc");
const { registerProductosIpc } = require("./ipc/productos.ipc");
const { registerInventarioIpc } = require("./ipc/inventario.ipc");
const { registerClientesIpc } = require("./ipc/clientes.ipc");
const { registerProveedoresIpc } = require("./ipc/proveedores.ipc");
const { registerOrdenesIpc } = require("./ipc/ordenes.ipc");
const { registerPagosIpc } = require("./ipc/pagos.ipc");
const { registerApartadosIpc } = require("./ipc/apartados.ipc");
const { registerFacturasIpc } = require("./ipc/facturas.ipc");
const { registerCuentasPorCobrarIpc } = require("./ipc/cuentas_por_cobrar.ipc");
const { registerUsuariosIpc } = require("./ipc/usuarios.ipc");
const { registerVendedoresIpc } = require("./ipc/vendedores.ipc");
const { registerTiendaIpc } = require("./ipc/tienda.ipc");

function getDevUrl() {
  const ports = [4173, 4174, 4175, 5173, 5174];

  return new Promise((resolve) => {
    const tryPort = (index) => {
      if (index >= ports.length) {
        resolve("http://localhost:4173");
        return;
      }

      const port = ports[index];
      const req = http.get(
        { hostname: "localhost", port, path: "/" },
        (res) => {
          res.resume();
          resolve(`http://localhost:${port}`);
        },
      );

      req.on("error", () => tryPort(index + 1));
      req.setTimeout(400, () => {
        req.destroy();
        tryPort(index + 1);
      });
    };

    tryPort(0);
  });
}

async function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    icon: path.join(__dirname, "../../assets/icon.ico"),
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  if (isDev) {
    const devUrl = await getDevUrl();
    win.loadURL(devUrl);
    win.webContents.openDevTools();
  } else {
    win.loadFile(path.join(__dirname, "../../dist/index.html"));
  }
}

app
  .whenReady()
  .then(() => {
    // 1️⃣ Iniciar base de datos
    initDatabase();
    const revisarVencimientos = () => {
      try {
        procesarVencimientos(getDb());
      } catch (error) {
        console.error("Error al liberar reservas de Apartados vencidos:", error);
      }
    };
    revisarVencimientos();
    const timerVencimientos = setInterval(revisarVencimientos, 60_000);
    timerVencimientos.unref();

    // 2️⃣ Registrar todos los handlers IPC
    registerAuthIpc();
    registerCategoriasIpc();
    registerProductosIpc();
    registerInventarioIpc();
    registerClientesIpc();
    registerProveedoresIpc();
    registerOrdenesIpc();
    registerPagosIpc();
    registerApartadosIpc();
    registerFacturasIpc();
    registerCuentasPorCobrarIpc();
    registerUsuariosIpc();
    registerVendedoresIpc();
    registerTiendaIpc();

    // 3️⃣ Crear ventana
    createWindow();
  })
  .catch((error) => {
    console.error("❌ Error en app.whenReady():", error);
    app.quit();
  });

app.on("window-all-closed", () => {
  clearSessionUser();
  if (process.platform !== "darwin") app.quit();
});
