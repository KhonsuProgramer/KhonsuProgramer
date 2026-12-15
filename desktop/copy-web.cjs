// Copia la compilación web (../dist) dentro de desktop/web para empaquetarla.
const fs = require('fs');
const path = require('path');
const src = path.join(__dirname, '..', 'dist');
const dst = path.join(__dirname, 'web');
if (!fs.existsSync(path.join(src, 'index.html'))) {
  console.error('No existe ../dist. Ejecuta "npm run build" en la raíz del proyecto.');
  process.exit(1);
}
fs.rmSync(dst, { recursive: true, force: true });
fs.cpSync(src, dst, { recursive: true });
console.log('Web copiada a', dst);
